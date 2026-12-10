/**
 * "Report Card": the photo grading game.
 * A player puts up a photo of themselves, everyone else at the table gives it a letter grade (A to F)
 * in each category, and the game stamps the photo with each category's average and an Overall grade
 * (the average of the categories, with + and -).
 *
 * Every grade comes from a person at the table. Nothing here rates anyone automatically.
 * Only the player's own photos can be put up (checked on the server), they tick a consent line each time,
 * pick which categories to be graded on, and can take a result down again at any time.
 */
import crypto from "node:crypto";
import type { Server } from "socket.io";
import { audit, db, type Photo } from "./db.js";
import { demoPerformers, tierSets } from "./stage.js";

export const GRADE_DIVISIONS = {
  women: { label: "Woman", categories: { face: "Face", body: "Body", boobs: "Boobs", ass: "Ass", pussy: "Pussy" } },
  men: { label: "Man", categories: { face: "Face", body: "Body", chest: "Chest", ass: "Ass", dick: "Dick" } },
} as const;
export type GradeDivision = keyof typeof GRADE_DIVISIONS;
const isDivision = (d: unknown): d is GradeDivision => typeof d === "string" && d in GRADE_DIVISIONS;

export const LETTERS = ["A", "B", "C", "D", "F"] as const;
type Letter = (typeof LETTERS)[number];
/** "Not shown": a grader can pick N/A when the photo doesn't show a category. It never counts towards an average. */
export const NA = "N/A" as const;
type Vote = Letter | typeof NA;
const POINTS: Record<Letter, number> = { A: 4, B: 3, C: 2, D: 1, F: 0 };

/** A category's stamp: the average rounded to the nearest plain letter. */
export function plainLetter(avg: number): Letter {
  if (avg >= 3.5) return "A";
  if (avg >= 2.5) return "B";
  if (avg >= 1.5) return "C";
  if (avg >= 0.5) return "D";
  return "F";
}
/** The name stamped under each Overall grade. Change them here. */
export const GRADE_TITLES: Record<string, string> = {
  "A+": "Prime Meat",
  A: "Choice Cut",
  "A-": "Top Sirloin",
  "B+": "Juicy Rump Steak",
  B: "Solid Burger",
  "B-": "Decent Sausage",
  "C+": "Deli Counter",
  C: "Mystery Meat",
  "C-": "Day-Old Special",
  "D+": "Canned Spam",
  D: "Freezer Burn",
  "D-": "Past the Sell-By",
  F: "Back to the Butcher",
};

/** The Overall stamp: the same scale with + and -, like a school grade point average. */
export function fineLetter(avg: number): string {
  // The usual college scale: straight A's = A+, 3.85+ = A, 3.5+ = A-, 3.15+ = B+, and so on down to F.
  const scale: [number, string][] = [
    [4.0, "A+"], [3.85, "A"], [3.5, "A-"],
    [3.15, "B+"], [2.85, "B"], [2.5, "B-"],
    [2.15, "C+"], [1.85, "C"], [1.5, "C-"],
    [1.15, "D+"], [0.85, "D"], [0.5, "D-"],
  ];
  for (const [min, l] of scale) if (avg >= min - 1e-9) return l;
  return "F";
}

const GRADE_SECONDS = 90;
const MAX_RESULTS = 40;

type Entry = { id: string; uid: number; photoId: number; division: GradeDivision; cats: string[] };
type Result = {
  id: string;
  uid: number;
  name: string;
  photoId: number;
  division: GradeDivision;
  grades: { key: string; label: string; letter: Letter | typeof NA; avg: number | null; votes: number }[];
  overall: { letter: string; avg: number; title: string };
  graders: number;
  /** How many of the graders were test bots (random grades). */
  botGraders: number;
  at: number;
};

const nameOf = (id: number) => (db.prepare("SELECT username FROM users WHERE id = ?").get(id) as { username: string } | undefined)?.username ?? "?";
const photoOf = (id: number) => db.prepare("SELECT * FROM photos WHERE id = ?").get(id) as Photo | undefined;

export class GradeTable {
  queue: Entry[] = [];
  current: { entry: Entry; votes: Map<number, Record<string, Vote>>; endsAt: number } | null = null;
  results: Result[] = [];
  private timer: NodeJS.Timeout | null = null;
  /** Test bots: demo performers (AI placeholder sets from `npm run seed`). They give RANDOM grades, only so the host can try the game alone. */
  bots: number[] = [];
  private botTimers: NodeJS.Timeout[] = [];

  constructor(
    private code: string,
    private io: Server,
    /** Who is in the game right now. */
    private members: () => number[],
    private hostId: () => number,
    private chat: (text: string) => void,
  ) {}

  /** Everyone who can grade the current photo: the people here plus any test bots, never the person in it. */
  private graders(subject: number) {
    return [...new Set([...this.members(), ...this.bots])].filter((m) => m !== subject);
  }

  /** Host: seat test bots. Each one puts a demo photo in line and gives random grades to everyone else's. */
  addBots(byId: number, count = 3): string | null {
    if (byId !== this.hostId()) return "Only the host can add bots.";
    const here = new Set(this.members());
    const demos = demoPerformers().filter((d) => !here.has(d.id) && !this.bots.includes(d.id) && tierSets(d.id).length > 0);
    if (demos.length === 0) return this.bots.length ? "All the test bots are already here." : "No demo performers found. Run `npm run seed` first.";
    demos.sort(() => Math.random() - 0.5);
    for (const d of demos.slice(0, count)) {
      this.bots.push(d.id);
      const photos = tierSets(d.id).flat();
      const photo = photos[Math.floor(Math.random() * photos.length)];
      const division: GradeDivision = d.division === "men" ? "men" : "women";
      this.queue.push({ id: crypto.randomUUID(), uid: d.id, photoId: photo.id, division, cats: Object.keys(GRADE_DIVISIONS[division].categories) });
    }
    this.chat(`Test bots joined: ${demos.slice(0, count).map((d) => d.username).join(", ")}. They grade at random.`);
    this.broadcast();
    return null;
  }

  removeBots(byId: number): string | null {
    if (byId !== this.hostId()) return "Only the host can remove bots.";
    const gone = new Set(this.bots);
    this.bots = [];
    this.queue = this.queue.filter((e) => !gone.has(e.uid));
    if (this.current && gone.has(this.current.entry.uid)) this.cancelCurrent();
    else for (const b of gone) this.current?.votes.delete(b);
    this.broadcast();
    return null;
  }

  private cancelCurrent() {
    if (this.timer) clearTimeout(this.timer), (this.timer = null);
    this.botTimers.forEach(clearTimeout);
    this.botTimers = [];
    this.current = null;
  }

  /** Put up one of your own photos to be graded (replaces anything you already have waiting). */
  enqueue(uid: number, photoId: unknown, division: unknown, cats: unknown, consent: unknown): string | null {
    if (consent !== true) return "Tick the box to confirm it's you and that the table may grade it.";
    const p = photoOf(Number(photoId));
    if (!p || p.performer_id !== uid) return "You can only put up a photo of yourself that you uploaded.";
    if (p.status === "pending") return "That photo is still waiting for a moderator.";
    if (p.status !== "approved") return "That photo can't be used.";
    if (!isDivision(division)) return "Pick which categories to be graded in.";
    const allowed = Object.keys(GRADE_DIVISIONS[division].categories);
    const picked = Array.isArray(cats) ? allowed.filter((c) => cats.includes(c)) : [];
    if (picked.length === 0) return "Pick at least one category to be graded on.";
    if (this.current?.entry.uid === uid) return "You're being graded right now.";
    this.queue = this.queue.filter((e) => e.uid !== uid);
    this.queue.push({ id: crypto.randomUUID(), uid, photoId: p.id, division, cats: picked });
    audit(uid, "grade.queue", `photo:${p.id}`, { game: this.code, division, cats: picked });
    this.chat(`${nameOf(uid)} is waiting to be graded.`);
    this.broadcast();
    return null;
  }

  unqueue(uid: number) {
    this.queue = this.queue.filter((e) => e.uid !== uid);
    this.broadcast();
  }

  /** Host: start grading the next photo, or reveal the one being graded now. */
  next(byId: number): string | null {
    if (byId !== this.hostId()) return "Only the host runs the grading.";
    if (this.current) return this.reveal();
    const here = new Set([...this.members(), ...this.bots]);
    while (this.queue.length) {
      const entry = this.queue.shift()!;
      const p = photoOf(entry.photoId);
      if (!here.has(entry.uid) || !p || p.status !== "approved") continue;
      if (this.graders(entry.uid).length === 0) {
        this.queue.unshift(entry);
        return "Nobody else is here to grade yet. Share the game code first.";
      }
      this.current = { entry, votes: new Map(), endsAt: Date.now() + GRADE_SECONDS * 1000 };
      this.timer = setTimeout(() => this.reveal(), GRADE_SECONDS * 1000);
      // Test bots hand in random grades after a few seconds.
      for (const b of this.bots.filter((b) => b !== entry.uid)) {
        this.botTimers.push(setTimeout(() => {
          if (this.current?.entry.id !== entry.id) return;
          const pick = () => LETTERS[Math.min(4, Math.floor(Math.random() * Math.random() * 6))];
          this.vote(b, Object.fromEntries(entry.cats.map((c) => [c, pick()])));
        }, 2000 + Math.random() * 5000));
      }
      this.chat(`Grading ${nameOf(entry.uid)} now. Hand in your grades!`);
      this.broadcast();
      return null;
    }
    this.broadcast();
    return "Nobody is waiting to be graded. Put a photo up first.";
  }

  vote(uid: number, grades: unknown): string | null {
    const c = this.current;
    if (!c) return "Nothing is being graded right now.";
    if (uid === c.entry.uid) return "You can't grade yourself.";
    if (!this.graders(c.entry.uid).includes(uid)) return "You're not in this game.";
    if (!grades || typeof grades !== "object") return "Give a grade in every category.";
    const clean: Record<string, Vote> = {};
    for (const cat of c.entry.cats) {
      const g = (grades as Record<string, unknown>)[cat];
      if (typeof g !== "string" || !(g === NA || (LETTERS as readonly string[]).includes(g))) return "Give a grade (or N/A) in every category.";
      clean[cat] = g as Vote;
    }
    c.votes.set(uid, clean);
    // Everyone who can grade has graded: reveal straight away.
    const graders = this.graders(c.entry.uid);
    if (graders.every((g) => c.votes.has(g))) this.reveal();
    else this.broadcast();
    return null;
  }

  private reveal(): string | null {
    const c = this.current;
    if (!c) return null;
    this.cancelCurrent();
    const name = nameOf(c.entry.uid);
    if (c.votes.size === 0) {
      this.chat(`Nobody graded ${name}, so there's no stamp this time.`);
      this.broadcast();
      return null;
    }
    const labels = GRADE_DIVISIONS[c.entry.division].categories as Record<string, string>;
    const grades = c.entry.cats.map((key) => {
      const all = [...c.votes.values()].map((v) => v[key]);
      const pts = all.filter((v): v is Letter => v !== NA).map((v) => POINTS[v]);
      // N/A when at least half the table said it isn't shown; otherwise the N/A votes are just left out.
      if (pts.length === 0 || pts.length * 2 <= all.length) return { key, label: labels[key], letter: NA, avg: null, votes: 0 };
      const avg = pts.reduce((a, b) => a + b, 0) / pts.length;
      return { key, label: labels[key], letter: plainLetter(avg), avg: Math.round(avg * 100) / 100, votes: pts.length };
    });
    const graded = grades.filter((g) => g.avg !== null) as { avg: number }[];
    if (graded.length === 0) {
      this.chat(`The table marked everything N/A for ${name}, so there's no stamp this time.`);
      this.broadcast();
      return null;
    }
    // Overall is the average of the graded categories (N/A ones left out), so every category counts the same.
    const overallAvg = graded.reduce((a, g) => a + g.avg, 0) / graded.length;
    const result: Result = {
      id: crypto.randomUUID(),
      uid: c.entry.uid,
      name,
      photoId: c.entry.photoId,
      division: c.entry.division,
      grades,
      overall: { letter: fineLetter(overallAvg), avg: Math.round(overallAvg * 100) / 100, title: GRADE_TITLES[fineLetter(overallAvg)] },
      graders: c.votes.size,
      botGraders: [...c.votes.keys()].filter((v) => this.bots.includes(v)).length,
      at: Date.now(),
    };
    this.results.unshift(result);
    if (this.results.length > MAX_RESULTS) this.results.pop();
    audit(c.entry.uid, "grade.result", `photo:${c.entry.photoId}`, { game: this.code, overall: result.overall.letter, graders: result.graders });
    this.chat(`${name}'s report card: ${grades.map((g) => `${g.label} ${g.letter}`).join(", ")}. Overall ${result.overall.letter}: ${result.overall.title}!`);
    this.broadcast();
    return null;
  }

  /** The person graded (or the host) takes a result down; the photo stops being shown with it. */
  removeResult(uid: number, id: unknown): string | null {
    const r = this.results.find((x) => x.id === id);
    if (!r) return null;
    if (r.uid !== uid && uid !== this.hostId()) return "Only the person in the photo or the host can take it down.";
    this.results = this.results.filter((x) => x.id !== id);
    this.broadcast();
    return null;
  }

  /** Someone left the game: they come out of the queue, and if they were being graded that round is dropped. */
  leave(uid: number) {
    this.queue = this.queue.filter((e) => e.uid !== uid);
    if (this.current?.entry.uid === uid) {
      this.cancelCurrent();
      this.chat(`${nameOf(uid)} left, so their grading was cancelled.`);
    } else this.current?.votes.delete(uid);
    this.broadcast();
  }

  /** Is this photo on show in the game (being graded now, or on a report card)? */
  showsPhoto(photoId: number) {
    return this.current?.entry.photoId === photoId || this.results.some((r) => r.photoId === photoId);
  }
  /** Who to tell that someone opened this photo: the person in it. */
  showers(photoId: number, except?: number) {
    const owner = photoOf(photoId)?.performer_id;
    return owner && owner !== except && this.showsPhoto(photoId) ? [owner] : [];
  }
  has(_uid: number) {
    return false;
  }

  /** Each player gets the table, with only their own grades in it until the reveal. */
  broadcast() {
    // Results whose photo was reported or taken down disappear from the table.
    this.results = this.results.filter((r) => photoOf(r.photoId)?.status === "approved");
    const c = this.current;
    if (c && photoOf(c.entry.photoId)?.status !== "approved") {
      this.cancelCurrent();
    }
    const members = this.members();
    const base = {
      hostId: this.hostId(),
      divisions: GRADE_DIVISIONS,
      letters: [...LETTERS, NA],
      seconds: GRADE_SECONDS,
      queue: this.queue.map((e) => ({ uid: e.uid, name: nameOf(e.uid) })),
      results: this.results,
      bots: this.bots.map(nameOf),
    };
    for (const s of this.io.sockets.sockets.values()) {
      if (s.data.room !== this.code) continue;
      const uid = s.data.userId as number;
      const mine = this.queue.find((e) => e.uid === uid);
      s.emit("grade:state", {
        ...base,
        myQueued: mine ? { photoId: mine.photoId, division: mine.division, cats: mine.cats } : null,
        current: this.current
          ? {
              uid: this.current.entry.uid,
              name: nameOf(this.current.entry.uid),
              photoId: this.current.entry.photoId,
              division: this.current.entry.division,
              cats: this.current.entry.cats,
              endsAt: this.current.endsAt,
              graded: this.current.votes.size,
              graders: this.graders(this.current.entry.uid).length,
              myGrades: this.current.votes.get(uid) ?? null,
            }
          : null,
      });
    }
  }

  destroy() {
    this.cancelCurrent();
  }
}
