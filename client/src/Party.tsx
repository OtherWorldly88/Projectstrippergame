import { useEffect, useRef, useState } from "react";
import { api, type ChatMsg, type GameInfo, type Me } from "./api";
import AvatarView from "./AvatarView";
import { CONSENT, prepare } from "./PhotoManager";
import PhotoViewer from "./PhotoViewer";
import ReportButton from "./ReportButton";
import { getSocket, listen } from "./socket";

type Choice = "strip" | "tease" | "pay";
type PartyPlayer = {
  id: number; username: string; avatar: string | null; bot: boolean; score: number; playing: boolean; submitted: boolean; voted: boolean;
  shownCard: string | null; votes: number | null;
  inPlay: boolean; photoId: number | null; tierIndex: number; tierCount: number; extraIndex: number; extraCount: number; teasesLeft: number; seen: { id: number; tier: number; extra: number }[];
  lost: boolean; deciding: boolean; decision: Choice | null; paid: number;
};
type PartyState = {
  phase: "lobby" | "submitting" | "voting" | "deciding" | "results" | "over";
  round: number;
  prompt: string;
  truth: boolean;
  deadline: number;
  pointsToWin: number;
  stake: number;
  teaseCost: number;
  minPlayers: number;
  maxPlayers: number;
  players: PartyPlayer[];
  submissions: { sid: string; text: string; playerId: number | null; votes: number | null }[];
  winners: number[];
  tied: boolean;
  champion: number | null;
  hand: string[];
  mySubmission: string | null;
  mySid: string | null;
  myVote: string | null;
  canRedraw: boolean;
  myChoice: { canStrip: boolean; canTease: boolean; canPay: boolean; canUpload: boolean; uploadTier: number; uploadThreshold: number } | null;
  canPerform: boolean;
};

const votesLabel = (n: number) => `${n} vote${n === 1 ? "" : "s"}`;

/** Cards Against Modesty: the card table for one hosted game. */
export default function Party({ me, game, onPerform }: { me: Me; game: GameInfo; onPerform: () => void }) {
  const [st, setSt] = useState<PartyState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [photos, setPhotos] = useState(false);
  const [truthText, setTruthText] = useState("");
  const [zoom, setZoom] = useState<number | null>(null); // the player whose photo is open full size
  useEffect(() => {
    const off = listen({ party: (s: PartyState) => setSt(s) });
    getSocket().emit("party:hello");
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => { off(); clearInterval(t); };
  }, []);
  if (!st) return <p>Loading the card table…</p>;

  const emit = (ev: string, arg?: unknown) => getSocket().emit(ev, arg);
  const mine = st.players.find((p) => p.id === me.id);
  const seated = !!mine;
  const isHost = game.hostId === me.id;
  const between = st.phase === "lobby" || st.phase === "over";
  const counted = st.phase === "deciding" || st.phase === "results" || st.phase === "over";
  const secs = st.deadline ? Math.max(0, Math.ceil((st.deadline - now) / 1000)) : null;
  const nameOf = (id: number | null) => st.players.find((p) => p.id === id)?.username ?? "someone";
  const namesOf = (ids: number[]) => ids.map(nameOf).join(" and ");
  const won = (id: number) => counted && st.winners.includes(id);
  const winningCard = st.submissions.find((s) => s.playerId !== null && st.winners.includes(s.playerId))?.text;
  const canVote = seated && st.phase === "voting" && !st.myVote;
  const promptHtml = (fill?: string | null) => {
    const parts = st.prompt.split("____");
    return parts.map((t, i) => (
      <span key={i}>{t}{i < parts.length - 1 && <span className={`blank ${fill ? "filled" : ""}`}>{fill ? fill.replace(/\.$/, "") : "______"}</span>}</span>
    ));
  };
  const showPhotos = seated ? mine.inPlay : photos && st.canPerform;
  const pickLook = (on: boolean) => {
    if (on && !st.canPerform) return onPerform(); // nothing uploaded yet: go and add some
    if (seated) emit("party:photos", on);
    else setPhotos(on);
  };
  const zoomed = st.players.find((p) => p.id === zoom && p.photoId);
  const waitingOn = st.players.filter((p) => p.deciding).map((p) => p.username);

  return (
    <div className="stage">
      <section className="party">
        <div className="partybar row spread">
          <div>
            <h2>🃏 Cards Against Modesty <span className="muted small">the fill-the-blank card game · first to {st.pointsToWin} round wins · staying dressed costs {st.stake} pts</span></h2>
            <p className="muted small">{status(st, seated, waitingOn)}{secs !== null && st.phase !== "results" ? ` · ${secs}s` : ""}</p>
          </div>
          <div className="row wrap">
            {/* Appear at the table as your avatar, or as your photos (in play, like the demo performers). */}
            <div className="segmented" role="group" aria-label="Show me as">
              <span className="muted small">Show me as</span>
              <button className={!showPhotos ? "on" : ""} onClick={() => pickLook(false)}>Avatar</button>
              <button className={showPhotos ? "on" : ""} onClick={() => pickLook(true)} disabled={st.canPerform && seated && !mine.inPlay && st.phase === "deciding"}
                title={st.canPerform ? "Your photos show at your seat, and you can strip or tease when you lose" : "Upload photos first"}>My photos</button>
            </div>
            {!seated && (
              <>
                <button className="primary" disabled={st.players.length >= st.maxPlayers} onClick={() => emit("party:join", { photos })}>Sit down</button>
              </>
            )}
            {seated && between && (
              <button className="primary" disabled={st.players.length < st.minPlayers} onClick={() => emit("party:start")}>
                {st.phase === "over" ? "Play again" : `Start game${st.players.length < st.minPlayers ? ` (need ${st.minPlayers})` : ""}`}
              </button>
            )}
            {isHost && between && st.players.length < st.maxPlayers && <button onClick={() => emit("party:bots")}>Add bots</button>}
            <button onClick={onPerform} title="Add, remove or rearrange your photos">{st.canPerform ? "Manage my photos" : "Upload my photos"}</button>
            {seated && <button onClick={() => emit("party:leave")}>Stand up</button>}
            {(isHost || me.isAdmin) && !between && <button className="danger" onClick={() => emit("party:end")}>End game</button>}
          </div>
        </div>

        {st.phase === "lobby" && (
          <p className="howto small">
            <b>How to play.</b> everyone plays the funniest answer card for the prompt, then the whole table votes (not for your own).
            Most votes wins the round. Fewest votes has to choose: strip a tier, tease with another photo at the same tier for {st.teaseCost} pts,
            or pay {st.stake} pts to the winner. Everyone in between is safe.
          </p>
        )}

        <div className="table">
          <div className="seats">
            {st.players.length === 0 && <p className="muted">Nobody's at the table yet. Sit down to play!</p>}
            {st.players.map((p) => (
              <div key={p.id} className={`seat ${p.photoId ? "withphoto" : ""} ${won(p.id) ? "won" : ""} ${p.id === me.id ? "me" : ""}`}>
                {p.shownCard && <div className="heldcard">{p.shownCard}</div>}
                {!p.shownCard && p.submitted && (st.phase === "submitting" || st.phase === "voting") && <div className="heldcard back">🃏</div>}
                {p.photoId ? (
                  <div className="seatphoto" role="button" title="Open full size" onClick={() => setZoom(p.id)}>
                    <img key={p.photoId} src={`/api/photos/${p.photoId}/image`} alt={`${p.username}, tier ${p.tierIndex}`} />
                    <span className="tier">{p.tierIndex}/{p.tierCount}{p.extraIndex > 1 ? ` · extra ${p.extraIndex - 1}` : ""}</span>
                  </div>
                ) : (
                  <div className="seatavatar"><AvatarView json={p.avatar} seed={p.id} dance={won(p.id) || st.champion === p.id} wave={st.phase === "voting" ? p.voted : p.submitted} /></div>
                )}
                <div className="nameplate">
                  {st.champion === p.id ? "👑 " : ""}{p.username}{p.bot ? " 🤖" : ""}
                </div>
                <div className="score">{"★".repeat(p.score)}<span className="muted">{"☆".repeat(Math.max(0, st.pointsToWin - p.score))}</span></div>
                {st.phase === "voting" && <div className={`decision ${p.voted ? "safe" : "thinking"}`}>{p.voted ? "voted" : "voting…"}</div>}
                {counted && p.votes !== null && !st.tied && <div className="decision votes">{votesLabel(p.votes)}</div>}
                {p.deciding && <div className="decision thinking">deciding…</div>}
                {p.decision === "strip" && <div className="decision strip">stripped!</div>}
                {p.decision === "tease" && <div className="decision strip">teased · paid {p.paid}</div>}
                {p.decision === "pay" && <div className="decision pay">paid {p.paid}</div>}
                {won(p.id) && <div className="decision safe">winner</div>}
                {counted && p.playing && !p.lost && !won(p.id) && <div className="decision safe">safe</div>}
                {p.photoId && p.id !== me.id && <ReportButton photoId={p.photoId} />}
              </div>
            ))}
          </div>

          {st.phase !== "lobby" && (
            <div className={`promptcard ${st.truth ? "truth" : ""}`}>
              <div className="cardtag">{st.truth ? "🫣 TRUTH CARD" : "PROMPT"} · round {st.round}</div>
              <div className="prompttext">{promptHtml(counted ? winningCard : st.mySubmission)}</div>
              {st.truth && <div className="cardtag truthrule">Type your own true answer. No answer counts as zero votes.</div>}
            </div>
          )}

          {st.phase === "over" && st.champion && <div className="champion">👑 {nameOf(st.champion)} wins the game!</div>}
          {(st.phase === "deciding" || st.phase === "results") && st.winners.length > 0 && (
            <div className="champion small">🎉 {namesOf(st.winners)} got the most votes!</div>
          )}
          {st.phase === "results" && st.tied && <div className="champion small">🤝 A dead heat. Everybody is safe this round.</div>}
        </div>

        {st.myChoice && (
          <div className="panel choice">
            <h3>Your answer got the fewest votes. Strip, tease or pay?</h3>
            <div className="row wrap">
              <button className="primary big" disabled={!st.myChoice.canStrip} onClick={() => emit("party:decide", "strip")}>
                Strip{mine?.inPlay ? ` (show tier ${Math.min(mine.tierIndex + 1, mine.tierCount)}/${mine.tierCount})` : ""} · free
              </button>
              <button className="big" disabled={!st.myChoice.canTease} onClick={() => emit("party:decide", "tease")}>
                Tease (another tier {mine?.tierIndex || 1} photo) · {st.teaseCost} pts
              </button>
              <button className="big" onClick={() => emit("party:decide", "pay")}>
                Pay {Math.min(st.stake, me.points)} pts to {namesOf(st.winners) || "the winner"}
              </button>
            </div>
            {st.myChoice.canUpload && <TeaseUpload key={st.round} cost={st.teaseCost} tier={st.myChoice.uploadTier} threshold={st.myChoice.uploadThreshold} tierLabel={mine?.tierIndex || 1} />}
            <p className="muted small">
              {!mine?.inPlay
                ? "Your photos aren't in play, so you pay. Pick a demo set or upload photos on the Avatar tab to put them in play next game."
                : `Stripping shows your next approved tier to everyone at this game. ${
                    st.myChoice.canTease
                      ? "Teasing keeps you at the same tier and shows another of your approved photos from it."
                      : mine.teasesLeft > 0
                        ? `You need ${st.teaseCost} pts to tease.`
                        : `You have no unseen photo at this tier to tease with${st.myChoice.canUpload ? ", but you can upload a new one below" : ""}.`
                  }${st.myChoice.canStrip ? "" : " You've shown every tier."}`}{" "}
              If the timer runs out, you pay.
            </p>
          </div>
        )}

        {(st.phase === "voting" || counted) && st.submissions.length > 0 && (
          <>
            {counted && <h3>The votes are in. Here's who played what:</h3>}
            {st.phase === "voting" && <p className="muted small">Answers are anonymous and shuffled. Names only appear once everyone has voted.</p>}
            {st.phase === "voting" && (
              <h3>{!seated ? "The table is voting" : st.myVote ? "Vote in! Waiting for the others…" : `Vote for the ${st.truth ? "best truth" : "funniest answer"} (not your own)`}</h3>
            )}
            <div className="answers">
              {st.submissions.map((s) => {
                const own = st.phase === "voting" && s.sid === st.mySid;
                return (
                  <button key={s.sid}
                    className={`answercard ${s.playerId !== null && st.winners.includes(s.playerId) ? "win" : ""} ${st.myVote === s.sid ? "voted" : ""} ${own ? "own" : ""}`}
                    disabled={!canVote || own} onClick={() => emit("party:vote", s.sid)}>
                    {s.text}
                    {own && <span className="by">your answer</span>}
                    {st.myVote === s.sid && <span className="by">✔ your vote</span>}
                    {s.playerId !== null && <span className="by">{nameOf(s.playerId)}{s.votes !== null ? ` · ${votesLabel(s.votes)}` : ""}</span>}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {seated && st.phase === "submitting" && mine.playing && !st.mySubmission && st.truth && (
          <form className="panel choice" onSubmit={(e) => { e.preventDefault(); if (truthText.trim().length >= 2) { emit("party:truth", truthText); setTruthText(""); } }}>
            <h3>TRUTH card: tell the table the truth</h3>
            <div className="row">
              <input style={{ flex: 1 }} autoFocus maxLength={120} value={truthText} placeholder="Your honest answer…" onChange={(e) => setTruthText(e.target.value)} />
              <button className="primary" type="submit" disabled={truthText.trim().length < 2}>Lock it in</button>
            </div>
            <p className="muted small">Everyone at this game will see it with your name once the votes are counted. Keep it about yourself: no naming private people. If you don't answer, you get zero votes.</p>
          </form>
        )}
        {seated && st.phase === "submitting" && mine.playing && !st.mySubmission && !st.truth && (
          <>
            <h3>Your hand: play the funniest answer {st.canRedraw && <button className="small" onClick={() => emit("party:redraw")} title="Once per round">Nothing fits? Swap my hand</button>}</h3>
            <div className="answers hand">
              {st.hand.map((c) => (
                <button key={c} className="answercard" onClick={() => emit("party:submit", c)}>{c}</button>
              ))}
            </div>
          </>
        )}
        {seated && !between && !mine.playing && <p className="notice">You sat down mid-round. You're dealt in from the next card.</p>}
        {seated && st.phase === "submitting" && st.mySubmission && <p className="notice">{st.truth ? "Truth locked in!" : "Card played!"} Waiting for the others…</p>}

        {zoomed && (
          <PhotoViewer photoId={zoomed.photoId!} name={zoomed.username} own={zoomed.id === me.id} onClose={() => setZoom(null)}
            seen={zoomed.seen} tierCount={zoomed.tierCount} />
        )}
        <SuggestCard />
      </section>
      <GameChat />
    </div>
  );
}

/**
 * Tease with a photo that isn't in your set yet: pick it here and it is added to your current tier
 * as an extra and shown straight away. Opening this asks the server for extra time to choose.
 */
function TeaseUpload({ cost, tier, threshold, tierLabel }: { cost: number; tier: number; threshold: number; tierLabel: number }) {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const send = async (file: File | undefined) => {
    if (!file) return;
    setErr("");
    setBusy(true);
    try {
      const form = new FormData();
      form.append("tier", String(tier));
      form.append("threshold", String(threshold));
      form.append("consent", "yes");
      form.append("photo", await prepare(file));
      const r = await api<{ id: number; status: string }>("/api/me/photos", { form });
      if (r.status !== "approved") throw new Error("That photo needs a moderator's approval before it can be shown, so it can't be used right now.");
      getSocket().emit("party:decide", "tease", r.id);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  if (!open)
    return <button className="teaseup" onClick={() => { setOpen(true); getSocket().emit("party:hold"); }}>📷 Tease with a new photo instead · {cost} pts</button>;
  return (
    <div className="teaseup open">
      <b>Tease with a new photo · {cost} pts</b>
      <label className="check consent small">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        {CONSENT.replace("these photos", "this photo").replace("they were taken", "it was taken").replace("to them being", "to it being").replace("remove them", "remove it")}
      </label>
      <label className={`button filepick ${consent && !busy ? "" : "off"}`}>
        {busy ? "Uploading…" : "Choose the photo and show it"}
        <input type="file" hidden accept="image/*" disabled={!consent || busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; send(f); }} />
      </label>
      {err && <p className="error small">{err}</p>}
      <p className="muted small">It's shown to the table as soon as it uploads, and it joins your set as an extra on tier {tierLabel}. You've been given extra time to pick.</p>
    </div>
  );
}

function status(st: PartyState, seated: boolean, waitingOn: string[]) {
  const dealt = st.players.filter((p) => p.playing);
  switch (st.phase) {
    case "lobby": return `${st.players.length} at the table. Needs ${st.minPlayers} players to start.`;
    case "submitting": return `${st.truth ? "TRUTH card: everyone types a true answer" : "Everyone plays an answer card"} (${dealt.filter((p) => p.submitted).length}/${dealt.length}).`;
    case "voting": return `${seated ? "Vote for the funniest answer" : "The table is voting"} (${st.players.filter((p) => p.voted).length}/${st.players.length}).`;
    case "deciding": return `Strip, tease or pay? Waiting for ${waitingOn.join(", ") || "everyone"}.`;
    case "results": return "Next round starting…";
    case "over": return "Game over!";
  }
}

/** The game's chat, beside the card table. */
export function GameChat() {
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = listen({
      chatHistory: (h: ChatMsg[]) => setChat(h),
      chat: (m: ChatMsg) => setChat((c) => [...c.slice(-99), m]),
    });
    getSocket().emit("hello"); // ask for the chat so far
    return off;
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chat]);
  return (
    <aside className="chat">
      <div className="log">
        {chat.map((m) => (
          <div key={m.id} className={`msg msg-${m.kind}`}>{m.kind === "system" ? m.text : <><b>{m.user}</b> {m.text}</>}</div>
        ))}
        <div ref={end} />
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) getSocket().emit("chat", text); setText(""); }}>
        <input value={text} maxLength={300} placeholder="Say something…" onChange={(e) => setText(e.target.value)} />
        <button type="submit">Send</button>
      </form>
    </aside>
  );
}

function SuggestCard() {
  const [kind, setKind] = useState<"answer" | "prompt" | "truth">("answer");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const send = async () => {
    try {
      const r = await api<{ message: string }>("/api/cards", { body: { kind, text } });
      setMsg(r.message);
      setText("");
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section className="panel suggest">
      <h3>Suggest a card</h3>
      <p className="muted small">Keep it about consenting adults. Nothing about minors, real private people or hate toward any group. A moderator reviews every card first.</p>
      <div className="row wrap">
        <label className="check"><input type="radio" checked={kind === "answer"} onChange={() => setKind("answer")} /> Answer</label>
        <label className="check"><input type="radio" checked={kind === "prompt"} onChange={() => setKind("prompt")} /> Prompt (use ____ for the blank)</label>
        <label className="check"><input type="radio" checked={kind === "truth"} onChange={() => setKind("truth")} /> Truth (a question everyone answers honestly)</label>
      </div>
      <div className="row">
        <input style={{ flex: 1 }} maxLength={140} value={text} placeholder={kind === "prompt" ? "The bouncer's secret talent is ____." : kind === "truth" ? "The worst lie I've told to get out of a date: ____." : "A suspiciously sticky feather boa."} onChange={(e) => { setText(e.target.value); setMsg(""); }} />
        <button className="primary" disabled={text.trim().length < 3} onClick={send}>Submit</button>
      </div>
      {msg && <p className="notice small">{msg}</p>}
    </section>
  );
}
