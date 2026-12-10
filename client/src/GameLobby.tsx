import { useEffect, useState } from "react";
import type { GameInfo, Me, Presence } from "./api";
import AvatarView from "./AvatarView";
import { getSocket, listen } from "./socket";

/** The game's code to share, who's in it, and the host's remove button. */
export default function GameLobby({ me, game, onLeave }: { me: Me; game: GameInfo; onLeave: () => void }) {
  const [people, setPeople] = useState<Presence[]>([]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const off = listen({ presence: (p: Presence[]) => setPeople(p) });
    getSocket().emit("hello");
    return off;
  }, []);
  const isHost = game.hostId === me.id;
  const link = `${location.origin}/?code=${game.code}`;

  return (
    <div className="lobby">
      <section className="panel lobby-code">
        <p className="muted">Game code</p>
        <div className="bigcode">{game.code}</div>
        <p>{game.typeLabel}{game.stake ? ` · staying dressed costs ${game.stake} pts` : ""} · hosted by <b>{game.hostName}</b>{isHost ? " (you)" : ""}</p>
        <div className="row">
          <button onClick={() => navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
            {copied ? "Copied" : "Copy invite link"}
          </button>
          <button className="danger" onClick={onLeave}>Leave game</button>
        </div>
        <p className="muted small">Friends on your Wi-Fi open this server's network address (on the start menu), log in and type the code.</p>
      </section>
      <section className="panel">
        <h2>In this game ({people.length})</h2>
        <div className="lobby-people">
          {people.map((p) => (
            <div key={p.id} className="lobby-person">
              <div className="seatavatar"><AvatarView json={p.avatar} seed={p.id} /></div>
              <div>
                <b>{p.username}</b>
                {p.id === game.hostId && <span className="badge host">host</span>}
                {p.onStage && <span className="badge">on stage</span>}
              </div>
              {isHost && p.id !== me.id && (
                <button className="link small" onClick={() => confirm(`Remove ${p.username} from the game? They can't rejoin it.`) && getSocket().emit("room:kick", p.id)}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
