import { useEffect, useState } from "react";
import type { Card, ChatMsg, Me, Presence } from "./api";
import AvatarView from "./AvatarView";

export type TipFx = { key: number; from: string; to: number; amount: number };

/** Audience seats on the club floor, as % of the room (x, y = feet position). */
const SEATS: [number, number][] = [
  [12, 80], [28, 84], [44, 82], [60, 85], [76, 81], [90, 84],
  [20, 95], [36, 98], [52, 96], [68, 98], [84, 96],
  [6, 92], [94, 93], [3, 78], [97, 77],
];

export default function Room({ me, cards, presence, chat, fx, selected, onSelect }: {
  me: Me;
  cards: Card[];
  presence: Presence[];
  chat: ChatMsg[];
  fx: TipFx[];
  selected: number | null;
  onSelect: (id: number) => void;
}) {
  // Speech bubbles: each person's latest chat line for 6 seconds.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const bubbles = new Map<number, string>();
  for (const m of chat) if (m.kind === "chat" && m.userId && now - m.at < 6000) bubbles.set(m.userId, m.text);

  const audience = presence.filter((p) => !p.onStage).sort((a, b) => a.id - b.id);
  const n = Math.max(cards.length, 1);
  const slotW = Math.min(18, 76 / n);

  return (
    <div className="room">
      <div className="wall" />
      <div className="curtain left" />
      <div className="curtain right" />
      <div className="neon">✦ THE STAGE ✦</div>
      <div className="lights">
        {[18, 38, 62, 82].map((x, i) => <div key={x} className="spot" style={{ left: `${x}%`, animationDelay: `${i * 0.7}s` }} />)}
      </div>
      <div className="platform" />
      <div className="floor" />

      {cards.map((c, i) => {
        const x = 50 + (i - (cards.length - 1) / 2) * (76 / n);
        const fxHere = fx.filter((f) => f.to === c.performerId);
        return (
          <div key={c.performerId} className={`performer ${selected === c.performerId ? "sel" : ""}`}
            style={{ left: `${x}%`, width: `${slotW}%` }} onClick={() => onSelect(c.performerId)}>
            <div className={`screen ${c.maxed ? "maxed" : ""}`}>
              {c.photoId ? <img key={c.photoId} src={`/api/photos/${c.photoId}/image`} alt={`${c.username} tier ${c.tierIndex}`} /> : <div className="nophoto" />}
              <span className="tierbadge">{c.tierIndex}/{c.tierCount}</span>
            </div>
            <div className="minibar"><div style={{ width: `${progress(c)}%` }} /></div>
            <div className="avatarwrap">
              {bubbles.has(c.performerId) && <div className="bubble">{bubbles.get(c.performerId)}</div>}
              <AvatarView json={c.avatar} seed={c.performerId} dance />
              {fxHere.map((f) => <div key={f.key} className="tipfx">+{f.amount} 💖</div>)}
            </div>
            <div className="nameplate">{c.username}{c.maxed ? " 👑" : ""}</div>
          </div>
        );
      })}

      {audience.slice(0, SEATS.length).map((p, i) => {
        const [x, y] = SEATS[i];
        return (
          <div key={p.id} className={`guest ${p.id === me.id ? "me" : ""}`} style={{ left: `${x}%`, top: `${y}%`, zIndex: Math.round(y) }}>
            {bubbles.has(p.id) && <div className="bubble">{bubbles.get(p.id)}</div>}
            <AvatarView json={p.avatar} seed={p.id} wave={bubbles.has(p.id)} />
            <div className="nameplate small">{p.username}</div>
          </div>
        );
      })}
      {audience.length > SEATS.length && <div className="crowd">+{audience.length - SEATS.length} more in the crowd</div>}
    </div>
  );
}

function progress(c: Card) {
  if (c.maxed) return 100;
  const span = (c.nextThreshold ?? 1) - c.prevThreshold || 1;
  return Math.min(100, Math.max(0, ((c.tips - c.prevThreshold) / span) * 100));
}
