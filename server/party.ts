/**
 * Cards Against Modesty: an original fill-in-the-blank card game, one table per hosted game.
 * Everyone plays an answer card from a hand of 7 to the round's prompt card, then the whole
 * table votes for the funniest answer (never their own). The most-voted answer wins the round.
 * Now and then the prompt is a TRUTH card: instead of playing a card, everyone types their own
 * true answer, and the table votes on those. Whoever got the fewest votes chooses: strip (their next approved photo tier shows to the
 * table), tease (pay half the stake to show another photo at the same tier) or pay the stake
 * in points to the round's winner. Everyone in between is safe. Points have no cash value.
 *
 * Safeguards: only ID-verified performers with moderator-approved photos can put photos in
 * play, and only if they tick it themselves. Showing a photo is always an explicit choice: when
 * the timer runs out, the player pays. A performer can take their photos out of play at any time.
 */
import crypto from "node:crypto";
import type { Server } from "socket.io";
import { db, audit, type User } from "./db.js";
import { ANSWERS, BOT_TRUTHS, PARTY_POINTS_TO_WIN, PROMPTS, TRUTHS } from "./deck.js";
import { canGoOnStage, tableSetOwner, tierSets } from "./stage.js";
import { busy, pushChat } from "./rooms.js";
import { REQUIRE_VERIFICATION } from "./config.js";
import { syncDemoSets } from "./demoSets.js";

const HAND = 7;
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 10;
const SUBMIT_SECS = 60;
const VOTE_SECS = 45;
const DECIDE_SECS = 25;
const UPLOAD_SECS = 75; // extra time for a loser who is picking a new photo to tease with
const RESULT_SECS = 8;
const BOT_NAMES = ["Bot Bianca", "Bot Benny", "Bot Bree", "Bot Barney", "Bot Bella", "Bot Boris"];

type Phase = "lobby" | "submitting" | "voting" | "deciding" | "results" | "over";
type Choice = "strip" | "tease" | "pay";
type Player = {
  id: number; // negative ids are house bots with no account
  bot: boolean;
  botName?: string;
  hand: string[];
  score: number;
  playing: boolean; // dealt into the current round (someone who sits down mid-round waits for the next)
  inPlay: boolean; // photos in play (verified performers only, by their own choice)
  level: number; // how many of their approved tiers are showing (1 = first tier)
  shown: number[]; // extra photos shown at the current tier, oldest first (the last one is showing; empty = the tier's first photo)
  seen: number[]; // every photo of theirs this game has shown so far, oldest first: the table may look back at these
  held: number; // the round they last asked for extra time in
  decision: Choice | null;
  paid: number;
  redrawn: number; // the round they last swapped their hand in (one swap per round)
};
type Submission = { sid: string; playerId: number; text: string };

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
function approvedCustom(kind: "prompt" | "answer" | "truth"): string[] {
  return (db.prepare("SELECT text FROM custom_cards WHERE kind = ? AND status = 'approved'").all(kind) as { text: string }[]).map((r) => r.text);
}
const userRow = (id: number) =>
  db.prepare("SELECT * FROM users WHERE id = ?").get(id) as User | undefined;

export class StripTable {
  phase: Phase = "lobby";
  players: Player[] = [];
  round = 0;
  prompt = "";
  /** This round's prompt is a TRUTH card: players type their own true answer. */
  truth = false;
  private sinceTruth = 0;
  private truthDeck: string[] = [];
  submissions: Submission[] = [];
  /** voter id -> the answer they voted for */
  private votes = new Map<number, string>();
  /** Set when the votes are counted: the most-voted and the least-voted players of the round. */
  winners: number[] = [];
  private loserIds: number[] = [];
  tied = false;
  champion: number | null = null;
  deadline = 0;
  private timer: NodeJS.Timeout | null = null;
  private botTimers = new Set<NodeJS.Timeout>();
  private promptDeck: string[] = [];
  private answerDeck: string[] = [];

  constructor(public code: string, public stake: number, private io: Server) {}

  /** The cheaper option: another photo at the same tier costs half the stake. */
  get teaseCost() {
    return Math.ceil(this.stake / 2);
  }

  // ---------- helpers ----------
  private sockets() {
    return [...this.io.sockets.sockets.values()].filter((s) => s.data.room === this.code);
  }
  private chat(text: string) {
    pushChat(this.code, { user: "", text, kind: "system" });
  }
  private name(p: Player) {
    return p.bot && p.id < 0 ? p.botName! : userRow(p.id)?.username ?? "?";
  }
  private names(ids: number[]) {
    const n = ids.map((id) => this.players.find((p) => p.id === id)).filter((p): p is Player => !!p).map((p) => this.name(p));
    return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n[0] ?? "";
  }
  has(uid: number) {
    return this.players.some((p) => p.id === uid);
  }
  private newPlayer(id: number, bot: boolean, inPlay: boolean, botName?: string): Player {
    return { id, bot, botName, hand: [], score: 0, playing: false, inPlay, level: inPlay ? 1 : 0, shown: [], seen: [], held: 0, decision: null, paid: 0, redrawn: 0 };
  }
  /** The photo set a player uses at this table: their own, or the demo set they picked. */
  private setsOf(p: Player) {
    const u = p.id > 0 ? userRow(p.id) : undefined;
    return u ? tierSets(tableSetOwner(u)) : [];
  }
  /** Why this member can't play with photos, or null if they can (own approved photos, or a demo set). */
  private noPhotos(u: User): string | null {
    return tableSetOwner(u) !== u.id ? null : canGoOnStage(u);
  }
  /** The players (other than `except`) who have shown this photo at this table. */
  showers(photoId: number, except?: number) {
    return this.players.filter((p) => p.id !== except && this.seenOf(p).some((x) => x.id === photoId)).map((p) => p.id);
  }
  /** The photo a player is showing at this table, if their photos are in play. */
  photoOf(p: Player) {
    if (!p.inPlay || p.level < 1) return null;
    const sets = this.setsOf(p);
    if (sets.length === 0) return null;
    const idx = Math.min(p.level, sets.length) - 1;
    const set = sets[idx];
    const at = Math.max(0, set.findIndex((x) => x.id === p.shown[p.shown.length - 1]));
    // Extras of this tier the table hasn't seen yet: what a tease can still show.
    const unseen = set.filter((x, i) => i > 0 && i !== at && !p.shown.includes(x.id));
    if (!p.seen.includes(set[at].id)) p.seen.push(set[at].id);
    return { photo: set[at], tierIndex: idx + 1, tierCount: sets.length, extraIndex: at + 1, extraCount: set.length, unseen };
  }
  /** Everything this player has shown so far this game, oldest first, with where each sits in their set. */
  private seenOf(p: Player) {
    if (!this.photoOf(p)) return [];
    const sets = this.setsOf(p);
    return p.seen.flatMap((id) => {
      const t = sets.findIndex((s) => s.some((x) => x.id === id));
      return t < 0 ? [] : [{ id, tier: t + 1, extra: sets[t].findIndex((x) => x.id === id) }];
    });
  }
  /** May this table show this photo? The one the performer is showing now, or one they showed earlier this game. (Used by the image route.) */
  showsPhoto(photoId: number) {
    return this.showers(photoId).length > 0;
  }
  private canStrip(p: Player) {
    return p.inPlay && p.level >= 1 && p.level < this.setsOf(p).length;
  }
  private canTease(p: Player) {
    const ph = this.photoOf(p);
    if (!ph || ph.unseen.length === 0) return false;
    // A tease is bought, so it needs the points. (Plain paying takes whatever the player has left.)
    return p.id > 0 && (userRow(p.id)?.points ?? 0) >= this.teaseCost;
  }
  private losers() {
    return this.players.filter((p) => this.loserIds.includes(p.id));
  }
  private votesFor(playerId: number) {
    const sub = this.submissions.find((s) => s.playerId === playerId);
    if (!sub) return 0;
    let n = 0;
    for (const sid of this.votes.values()) if (sid === sub.sid) n++;
    return n;
  }

  private drawPrompt() {
    if (this.promptDeck.length === 0) this.promptDeck = shuffle([...PROMPTS, ...approvedCustom("prompt")]);
    return this.promptDeck.pop()!;
  }
  private drawTruth() {
    if (this.truthDeck.length === 0) this.truthDeck = shuffle([...TRUTHS, ...approvedCustom("truth")]);
    return this.truthDeck.pop()!;
  }
  private drawAnswer() {
    if (this.answerDeck.length === 0) {
      const inHands = new Set(this.players.flatMap((p) => p.hand));
      this.answerDeck = shuffle([...ANSWERS, ...approvedCustom("answer")].filter((a) => !inHands.has(a)));
    }
    return this.answerDeck.pop()!;
  }
  private fillHands() {
    for (const p of this.players) while (p.hand.length < HAND) p.hand.push(this.drawAnswer());
  }

  private publicState() {
    const counted = this.phase === "deciding" || this.phase === "results" || this.phase === "over";
    return {
      phase: this.phase,
      round: this.round,
      prompt: this.phase === "lobby" ? "" : this.prompt,
      truth: this.phase !== "lobby" && this.truth,
      deadline: this.deadline,
      pointsToWin: PARTY_POINTS_TO_WIN,
      stake: this.stake,
      teaseCost: this.teaseCost,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      players: this.players.map((p) => {
        const u = p.id > 0 ? userRow(p.id) : undefined;
        const sub = this.submissions.find((s) => s.playerId === p.id);
        const ph = this.photoOf(p);
        const lost = counted && this.loserIds.includes(p.id);
        return {
          id: p.id,
          username: this.name(p),
          avatar: u?.avatar ?? null,
          bot: p.bot,
          score: p.score,
          playing: p.playing,
          submitted: !!sub,
          voted: this.votes.has(p.id),
          shownCard: counted ? sub?.text ?? null : null,
          votes: counted && p.playing ? this.votesFor(p.id) : null,
          inPlay: p.inPlay,
          photoId: ph?.photo.id ?? null,
          tierIndex: ph?.tierIndex ?? 0,
          tierCount: ph?.tierCount ?? 0,
          extraIndex: ph?.extraIndex ?? 0,
          extraCount: ph?.extraCount ?? 0,
          teasesLeft: ph?.unseen.length ?? 0,
          seen: this.seenOf(p),
          lost,
          deciding: this.phase === "deciding" && lost && !p.decision,
          decision: lost ? p.decision : null,
          paid: p.paid,
        };
      }),
      // While the table votes, nobody can tell whose answer is whose.
      submissions:
        this.phase === "voting" || counted
          ? this.submissions.map((s) => ({ sid: s.sid, text: s.text, playerId: counted ? s.playerId : null, votes: counted ? this.votesFor(s.playerId) : null }))
          : [],
      winners: counted ? this.winners : [],
      tied: counted && this.tied,
      champion: this.champion,
    };
  }

  broadcast() {
    const pub = this.publicState();
    for (const s of this.sockets()) {
      const uid = s.data.userId as number;
      const me = this.players.find((p) => p.id === uid);
      const u = userRow(uid);
      const mySub = this.submissions.find((x) => x.playerId === uid);
      s.emit("party", {
        ...pub,
        hand: me ? me.hand : [],
        mySubmission: mySub?.text ?? null,
        mySid: mySub?.sid ?? null,
        myVote: this.votes.get(uid) ?? null,
        canRedraw: !!me && this.phase === "submitting" && !this.truth && me.playing && !mySub && me.redrawn !== this.round,
        // What this player may choose right now.
        myChoice: me && this.phase === "deciding" && !me.decision && this.loserIds.includes(uid)
          ? { canStrip: this.canStrip(me), canTease: this.canTease(me), canPay: true, ...this.uploadTease(me, u) }
          : null,
        canPerform: !!u && !this.noPhotos(u),
      });
    }
  }

  private setTimer(secs: number, fn: () => void) {
    if (this.timer) clearTimeout(this.timer);
    this.deadline = Date.now() + secs * 1000;
    this.timer = setTimeout(fn, secs * 1000);
  }
  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = 0;
  }
  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.botTimers.delete(t);
      fn();
    }, ms);
    this.botTimers.add(t);
  }
  private clearBots() {
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
  }

  // ---------- the round ----------
  private startRound() {
    if (this.players.length < MIN_PLAYERS) return this.toLobby();
    this.clearBots();
    this.round++;
    // A TRUTH card turns up about every third or fourth round: never first, never twice running.
    this.sinceTruth++;
    this.truth = this.round > 1 && this.sinceTruth > 2 && (this.sinceTruth > 4 || crypto.randomInt(2) === 0);
    if (this.truth) this.sinceTruth = 0;
    this.prompt = this.truth ? this.drawTruth() : this.drawPrompt();
    this.submissions = [];
    this.votes.clear();
    this.winners = [];
    this.loserIds = [];
    this.tied = false;
    for (const p of this.players) { p.decision = null; p.paid = 0; p.playing = true; }
    this.fillHands();
    this.phase = "submitting";
    this.setTimer(SUBMIT_SECS, () => this.toVoting());
    if (this.truth) this.chat("TRUTH card! Everyone types their own true answer. No answer counts as zero votes.");
    for (const p of this.players)
      if (p.bot)
        this.later(1500 + crypto.randomInt(3500), () =>
          this.truth ? this.tell(p.id, BOT_TRUTHS[crypto.randomInt(BOT_TRUTHS.length)]) : this.submit(p.id, p.hand[crypto.randomInt(p.hand.length)]));
    this.broadcast();
  }

  submit(uid: number, text: unknown) {
    if (this.phase !== "submitting" || this.truth || typeof text !== "string") return;
    const p = this.players.find((x) => x.id === uid);
    if (!p || !p.playing || this.submissions.some((s) => s.playerId === uid)) return;
    const i = p.hand.indexOf(text);
    if (i < 0) return;
    p.hand.splice(i, 1);
    this.submissions.push({ sid: crypto.randomUUID(), playerId: uid, text });
    if (this.allSubmitted()) this.toVoting();
    else this.broadcast();
  }

  /** Nothing in your hand fits? Swap all 7 cards for new ones, once per round, before you play. */
  redraw(uid: number) {
    if (this.phase !== "submitting" || this.truth) return;
    const p = this.players.find((x) => x.id === uid);
    if (!p || !p.playing || p.redrawn === this.round || this.submissions.some((s) => s.playerId === uid)) return;
    p.redrawn = this.round;
    p.hand = [];
    this.fillHands();
    this.broadcast();
  }

  /** On a TRUTH card a player types their own answer instead of playing a card from their hand. */
  tell(uid: number, text: unknown): string | null {
    if (this.phase !== "submitting" || !this.truth || typeof text !== "string") return null;
    const p = this.players.find((x) => x.id === uid);
    if (!p || !p.playing || this.submissions.some((s) => s.playerId === uid)) return null;
    const clean = text.replace(/\s+/g, " ").trim();
    if (clean.length < 2 || clean.length > 120) return "Your truth needs 2 to 120 characters.";
    this.submissions.push({ sid: crypto.randomUUID(), playerId: uid, text: clean });
    if (this.allSubmitted()) this.toVoting();
    else this.broadcast();
    return null;
  }

  private allSubmitted() {
    return this.players.filter((p) => p.playing).every((p) => this.submissions.some((s) => s.playerId === p.id));
  }

  private toVoting() {
    if (this.phase !== "submitting") return;
    // A vote needs at least two answers to choose between.
    if (this.submissions.length < 2) {
      this.chat("Not enough answers were played. Dealing a new card.");
      return this.startRound();
    }
    this.clearBots();
    this.submissions = shuffle(this.submissions);
    this.phase = "voting";
    this.setTimer(VOTE_SECS, () => this.tally());
    for (const p of this.players)
      if (p.bot)
        this.later(2000 + crypto.randomInt(4000), () => {
          const others = this.submissions.filter((s) => s.playerId !== p.id);
          if (others.length) this.vote(p.id, others[crypto.randomInt(others.length)].sid);
        });
    this.broadcast();
  }

  /** Everyone at the table gets one vote for the funniest answer, and never for their own. */
  vote(uid: number, sid: unknown) {
    if (this.phase !== "voting" || typeof sid !== "string") return;
    if (!this.has(uid) || this.votes.has(uid)) return;
    const sub = this.submissions.find((s) => s.sid === sid);
    if (!sub || sub.playerId === uid) return;
    this.votes.set(uid, sid);
    if (this.players.every((p) => this.votes.has(p.id))) this.tally();
    else this.broadcast();
  }

  /** Count the votes: the most-voted answer wins, the least-voted player(s) must strip, tease or pay. */
  private tally() {
    if (this.phase !== "voting") return;
    this.clearBots();
    // Someone dealt in who played no card counts as zero votes.
    const round = this.players.filter((p) => p.playing).map((p) => ({ p, n: this.votesFor(p.id) }));
    const top = Math.max(...round.map((r) => r.n));
    const low = Math.min(...round.map((r) => r.n));
    this.phase = "deciding";
    if (round.length === 0 || top === low) {
      this.tied = true;
      this.chat(this.votes.size === 0 ? "Nobody voted, so nobody wins or loses this round." : "A dead heat! Everybody is safe this round.");
      return this.toResults();
    }
    this.winners = round.filter((r) => r.n === top).map((r) => r.p.id);
    this.loserIds = round.filter((r) => r.n === low).map((r) => r.p.id);
    for (const r of round) if (r.n === top) r.p.score++;
    this.chat(`${this.names(this.winners)} got the most votes (${top}). ${this.names(this.loserIds)} got the fewest (${low}): strip, tease or pay?`);
    // Bots make up their minds after a moment. People must choose themselves: no choice means paying.
    for (const p of this.losers())
      if (p.bot)
        this.later(1500 + crypto.randomInt(3000), () => {
          const options: Choice[] = ["pay"];
          if (this.canStrip(p)) options.push("strip");
          if (this.canTease(p)) options.push("tease");
          this.decide(p.id, options[crypto.randomInt(options.length)]);
        });
    this.setTimer(DECIDE_SECS, this.decideTimeout);
    this.broadcast();
  }

  private decideTimeout = () => {
    for (const p of this.losers()) if (!p.decision) this.applyDecision(p, "pay", true);
    this.toResults();
  };

  /** May this loser upload a brand-new photo to tease with, and where would it go? */
  private uploadTease(p: Player, u: User | undefined) {
    const ph = this.photoOf(p);
    // In public mode an upload waits for review, so it can't be shown on the spot (a moderator's own can).
    const ok = !!ph && !!u && p.id > 0 && tableSetOwner(u) === u.id && u.points >= this.teaseCost && (!REQUIRE_VERIFICATION || !!u.is_admin);
    return { canUpload: ok, uploadTier: ph?.photo.tier ?? 0, uploadThreshold: ph?.photo.threshold ?? 0 };
  }

  /** A loser who is picking a photo to upload gets more time, once per round. */
  hold(uid: number) {
    if (this.phase !== "deciding") return;
    const p = this.losers().find((x) => x.id === uid);
    if (!p || p.decision || p.held === this.round || !this.uploadTease(p, userRow(uid)).canUpload) return;
    p.held = this.round;
    this.setTimer(UPLOAD_SECS, this.decideTimeout);
    this.chat(`${this.name(p)} is picking a new photo to tease with…`);
    this.broadcast();
  }

  decide(uid: number, choice: unknown, photoId?: unknown) {
    if (this.phase !== "deciding" || (choice !== "strip" && choice !== "tease" && choice !== "pay")) return;
    const p = this.losers().find((x) => x.id === uid);
    if (!p || p.decision) return;
    if (choice === "strip" && !this.canStrip(p)) return;
    if (choice === "tease") {
      if (!this.canTease(p)) return;
      // Tease with one particular extra (the one just uploaded), or else the next unseen one.
      const unseen = this.photoOf(p)!.unseen;
      const pick = typeof photoId === "number" ? unseen.find((x) => x.id === photoId) : unseen[0];
      if (!pick) return;
      p.shown.push(pick.id);
    }
    this.applyDecision(p, choice, false);
    if (this.losers().every((l) => l.decision)) this.toResults();
    else this.broadcast();
  }

  /** Take up to `amount` points from a player and share them between the round's winners. */
  private charge(p: Player, amount: number): number {
    let paid = amount; // house bots pay from thin air
    if (p.id > 0) {
      paid = Math.min(amount, Math.max(0, userRow(p.id)?.points ?? 0));
      if (paid > 0) db.prepare("UPDATE users SET points = points - ? WHERE id = ?").run(paid, p.id);
    }
    const winners = this.players.filter((x) => this.winners.includes(x.id));
    winners.forEach((w, i) => {
      const share = Math.floor(paid / winners.length) + (i < paid % winners.length ? 1 : 0);
      if (w.id > 0 && share > 0) db.prepare("UPDATE users SET points = points + ? WHERE id = ?").run(share, w.id);
    });
    p.paid = paid;
    for (const id of [p.id, ...winners.map((w) => w.id)]) if (id > 0) this.io.to(`game:${this.code}`).emit("partyBonus", { userId: id });
    return paid;
  }

  private applyDecision(p: Player, choice: Choice, timedOut: boolean) {
    p.decision = choice;
    const to = this.winners.length ? ` to ${this.names(this.winners)}` : "";
    if (choice === "strip") {
      p.level++;
      p.shown = [];
      const ph = this.photoOf(p);
      audit(p.id > 0 ? p.id : null, "strip.strip", `user:${p.id}`, { game: this.code, tier: ph?.tierIndex });
      this.chat(`${this.name(p)} chose to strip: tier ${ph?.tierIndex}/${ph?.tierCount}.`);
      return;
    }
    if (choice === "tease") {
      const paid = this.charge(p, this.teaseCost);
      const ph = this.photoOf(p);
      audit(p.id > 0 ? p.id : null, "strip.tease", `user:${p.id}`, { game: this.code, tier: ph?.tierIndex, photo: ph?.photo.id, paid });
      this.chat(`${this.name(p)} chose to tease: another tier ${ph?.tierIndex} photo, and paid ${paid} pts${to}.`);
      return;
    }
    const paid = this.charge(p, this.stake);
    if (p.id > 0) audit(p.id, "strip.pay", `user:${this.winners.join(",")}`, { game: this.code, paid, timedOut });
    this.chat(`${this.name(p)} ${timedOut ? "ran out of time and " : ""}paid ${paid} pts${to}.`);
  }

  private toResults() {
    if (this.phase !== "deciding") return;
    this.clearBots();
    // The game ends when one player alone is in front with enough round wins (a tie at the top plays on).
    const best = Math.max(0, ...this.players.map((p) => p.score));
    const leaders = this.players.filter((p) => p.score === best);
    if (best >= PARTY_POINTS_TO_WIN && leaders.length === 1) {
      this.phase = "over";
      this.champion = leaders[0].id;
      this.clearTimer();
      this.chat(`${this.name(leaders[0])} wins the game!`);
    } else {
      this.phase = "results";
      this.setTimer(RESULT_SECS, () => this.startRound());
    }
    this.broadcast();
  }

  private toLobby() {
    this.clearTimer();
    this.clearBots();
    this.phase = "lobby";
    this.round = 0;
    this.submissions = [];
    this.votes.clear();
    this.winners = [];
    this.loserIds = [];
    this.tied = false;
    this.truth = false;
    this.sinceTruth = 0;
    this.prompt = "";
    for (const p of this.players) p.playing = false;
    this.broadcast();
  }

  // ---------- seats ----------
  join(uid: number, photos: boolean): string | null {
    const u = userRow(uid);
    if (!u || u.banned) return "You can't join this table.";
    if (this.has(uid)) return null;
    if (this.players.length >= MAX_PLAYERS) return `The table is full (${MAX_PLAYERS} players).`;
    this.players.push(this.newPlayer(uid, false, photos && !this.noPhotos(u)));
    if (this.phase !== "lobby" && this.phase !== "over") this.fillHands();
    this.broadcast();
    return null;
  }

  /** A player chooses how they appear at the table: their photos (in play, like the demo performers) or their avatar. */
  setPhotos(uid: number, on: boolean): string | null {
    const p = this.players.find((x) => x.id === uid);
    if (!p) return null;
    if (on) {
      if (this.phase === "deciding") return "Wait for the round to finish, then switch.";
      const u = userRow(uid);
      const why = u ? this.noPhotos(u) : "Not found.";
      if (why) return why;
      p.inPlay = true;
      p.level = Math.max(p.level, 1);
    } else {
      p.inPlay = false;
      p.level = 0;
      p.shown = [];
      p.seen = [];
    }
    audit(uid, on ? "strip.photos_on" : "strip.photos_off", `user:${uid}`, { game: this.code });
    this.broadcast();
    return null;
  }

  addBots(count: number) {
    if (this.phase !== "lobby" && this.phase !== "over") return "Add bots before the game starts.";
    syncDemoSets();
    // Demo performers (placeholder pictures from `npm run seed`) can strip; house bots only ever pay.
    const demos = db
      .prepare("SELECT * FROM users WHERE verify_status = 'approved' AND banned = 0 AND legal_name LIKE '% (demo)' ORDER BY id")
      .all() as User[];
    demos.sort(() => Math.random() - 0.5); // a different mix of demo performers each time
    let added = 0;
    for (const d of demos) {
      if (added >= count || this.players.length >= MAX_PLAYERS) break;
      // Skip demo accounts someone is actually logged in and playing as, or that are on a stage.
      if (this.has(d.id) || canGoOnStage(d) || busy(d.id) || d.on_stage) continue;
      this.players.push(this.newPlayer(d.id, true, true));
      added++;
    }
    let n = 1;
    while (added < count && this.players.length < MAX_PLAYERS) {
      while (this.has(-n)) n++;
      this.players.push(this.newPlayer(-n, true, false, BOT_NAMES[(n - 1) % BOT_NAMES.length]));
      added++;
    }
    this.broadcast();
    return null;
  }

  start(): string | null {
    if (this.phase !== "lobby" && this.phase !== "over") return null;
    if (this.players.length < MIN_PLAYERS) return `You need ${MIN_PLAYERS} players.`;
    for (const p of this.players) {
      p.score = 0;
      p.hand = [];
      p.level = p.inPlay ? 1 : 0;
      p.shown = [];
      p.seen = [];
      p.redrawn = 0;
    }
    this.champion = null;
    this.round = 0;
    this.sinceTruth = 0;
    this.startRound();
    return null;
  }

  leave(uid: number) {
    const idx = this.players.findIndex((p) => p.id === uid);
    if (idx < 0) return;
    this.players.splice(idx, 1);
    // Their answer goes with them, and anyone who voted for it gets their vote back.
    const gone = this.submissions.find((s) => s.playerId === uid);
    this.submissions = this.submissions.filter((s) => s.playerId !== uid);
    this.votes.delete(uid);
    if (gone) for (const [voter, sid] of this.votes) if (sid === gone.sid) this.votes.delete(voter);
    this.winners = this.winners.filter((id) => id !== uid);
    this.loserIds = this.loserIds.filter((id) => id !== uid);
    // Only bots left: nobody to play for.
    if (!this.players.some((p) => !p.bot)) {
      this.players = [];
      return this.toLobby();
    }
    if (this.phase === "lobby" || this.phase === "over" || this.phase === "results") return this.broadcast();
    if (this.players.length < MIN_PLAYERS) return this.toLobby();
    if (this.phase === "deciding") {
      if (this.losers().every((l) => l.decision)) return this.toResults();
      return this.broadcast();
    }
    if (this.phase === "submitting" && this.allSubmitted()) return this.toVoting();
    if (this.phase === "voting") {
      if (this.submissions.length < 2) {
        this.chat("Not enough answers left to vote on. Dealing a new card.");
        return this.startRound();
      }
      if (this.players.every((p) => this.votes.has(p.id))) return this.tally();
    }
    this.broadcast();
  }

  end() {
    this.toLobby();
  }

  destroy() {
    this.clearTimer();
    this.clearBots();
    this.players = [];
  }
}
