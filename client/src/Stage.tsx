import { useEffect, useRef, useState } from "react";
import { getSocket, listen } from "./socket";
import { api, type Card, type ChatMsg, type Divisions, type Me, type MyVote, type Presence } from "./api";
import Room, { type TipFx } from "./Room";
import PhotoViewer from "./PhotoViewer";
import ReportButton from "./ReportButton";

export default function Stage({ me, setMe }: { me: Me; setMe: (u: Me) => void }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [fx, setFx] = useState<TipFx[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [divisions, setDivisions] = useState<Divisions>({});
  const [myVotes, setMyVotes] = useState<MyVote[]>([]);
  const loadVotes = () => api<{ votes: MyVote[] }>("/api/votes/mine").then((r) => setMyVotes(r.votes));
  useEffect(() => {
    api<{ divisions: Divisions }>("/api/divisions").then((r) => setDivisions(r.divisions));
    loadVotes();
  }, []);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const off = listen({
      stage: (c: Card[]) => setCards(c),
      chatHistory: (h: ChatMsg[]) => setChat(h),
      chat: (m: ChatMsg) => setChat((c) => [...c.slice(-99), m]),
      leaderboard: () => loadVotes(),
      presence: (p: Presence[]) => setPresence(p),
      tipFx: (t: Omit<TipFx, "key">) => {
        const item = { ...t, key: Math.random() };
        setFx((f) => [...f.slice(-20), item]);
        setTimeout(() => setFx((f) => f.filter((x) => x !== item)), 2200);
      },
    });
    getSocket().emit("hello");
    return off;
  }, []);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: "end" });
  }, [chat]);

  const tip = async (performerId: number, amount: number) => {
    setErr("");
    try {
      const r = await api<{ user: Me }>("/api/tip", { body: { performerId, amount } });
      setMe(r.user);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const vote = async (performerId: number, category: string) => {
    setErr("");
    try {
      await api("/api/vote", { body: { performerId, category } });
      await loadVotes();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim()) getSocket().emit("chat", text);
    setText("");
  };

  const sel = cards.find((c) => c.performerId === selected) ?? cards[0];
  const cardProps = (c: Card) => ({
    c,
    isSelf: c.performerId === me.id,
    onTip: tip,
    labels: c.division ? divisions[c.division]?.categories ?? {} : {},
    votedFor: (cat: string) => myVotes.some((v) => v.division === c.division && v.category === cat && v.performerId === c.performerId),
    onVote: vote,
  });

  return (
    <div className="stage">
      <section className="roomcol">
        <Room me={me} cards={cards} presence={presence} chat={chat} fx={fx} selected={sel?.performerId ?? null} onSelect={setSelected} />
        {err && <p className="error">{err}</p>}
        {sel ? (
          <PerformerCard key={sel.performerId} {...cardProps(sel)} />
        ) : (
          <p className="muted">Nobody is on stage right now.</p>
        )}
      </section>
      <aside className="chat">
        <div className="log">
          {chat.map((m) => (
            <div key={m.id} className={`msg msg-${m.kind}`}>
              {m.kind === "system" ? m.text : <><b>{m.user}</b> {m.text}</>}
            </div>
          ))}
          <div ref={chatEnd} />
        </div>
        <form onSubmit={send} className="row">
          <input value={text} maxLength={300} placeholder="Say something…" onChange={(e) => setText(e.target.value)} />
          <button type="submit">Send</button>
        </form>
      </aside>
    </div>
  );
}

function PerformerCard({ c, isSelf, onTip, labels, votedFor, onVote }: {
  c: Card;
  isSelf: boolean;
  onTip: (id: number, amt: number) => void;
  labels: Record<string, string>;
  votedFor: (cat: string) => boolean;
  onVote: (id: number, cat: string) => void;
}) {
  const [custom, setCustom] = useState("");
  const [open, setOpen] = useState(false);
  const span = c.nextThreshold !== null ? c.nextThreshold - c.prevThreshold : 1;
  const pct = c.maxed ? 100 : Math.min(100, Math.max(0, ((c.tips - c.prevThreshold) / span) * 100));
  return (
    <div className={`card wide ${c.maxed ? "maxed" : ""}`}>
      <div className="photo">
        {c.photoId ? <img key={c.photoId} className="zoomable" title="Open full size" onClick={() => setOpen(true)} src={`/api/photos/${c.photoId}/image`} alt={`${c.username}, tier ${c.tierIndex}`} /> : <div className="nophoto">No photo</div>}
        {open && c.photoId && <PhotoViewer photoId={c.photoId} name={c.username} label={`tier ${c.tierIndex}/${c.tierCount}`} own={isSelf} onClose={() => setOpen(false)} />}
        <span className="tier">Tier {c.tierIndex}/{c.tierCount}</span>
      </div>
      <div className="cardbody">
        <div className="row spread">
          <strong>{c.username}</strong>
          <span className="muted">{c.tips.toLocaleString()} pts</span>
        </div>
        <div className="bar"><div style={{ width: `${pct}%` }} /></div>
        <div className="muted small">
          {c.maxed ? "Max tier reached" : `${(c.nextThreshold! - c.tips).toLocaleString()} pts to tier ${c.tierIndex + 1}`}
        </div>
        {!isSelf && (
          <div className="row tips">
            {[10, 50, 100].map((a) => (
              <button key={a} onClick={() => onTip(c.performerId, a)}>+{a}</button>
            ))}
            <input type="number" min={1} placeholder="pts" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button className="primary" disabled={!Number(custom)} onClick={() => { onTip(c.performerId, Math.floor(Number(custom))); setCustom(""); }}>Tip</button>
          </div>
        )}
        {!isSelf && c.categories.length > 0 && (
          <div className="votes">
            <span className="muted small">Vote:</span>
            {c.categories.map((cat) => (
              <button key={cat} className={`chip ${votedFor(cat) ? "voted" : ""}`} onClick={() => onVote(c.performerId, cat)}>
                {votedFor(cat) ? "★ " : ""}{(labels[cat] ?? cat).replace(/^Best /, "")}
              </button>
            ))}
          </div>
        )}
        {c.photoId && !isSelf && <ReportButton photoId={c.photoId} />}
      </div>
    </div>
  );
}
