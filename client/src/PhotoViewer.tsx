import { useEffect, useState } from "react";
import ReportButton from "./ReportButton";
import { getSocket, listen } from "./socket";

/**
 * A photo opened full size. While it is open the server tells the performer who is looking,
 * and the viewer is told so up front.
 */
type Seen = { id: number; tier: number; extra: number };

/**
 * `photoId` is the photo being shown right now. `seen` (card game) is everything this player has
 * shown so far this game: the viewer can flip back through those, and the performer is told which one is open.
 */
export default function PhotoViewer({ photoId: current, name, label: givenLabel, own, onClose, seen = [], tierCount }: {
  photoId: number; name: string; label?: string; own: boolean; onClose: () => void; seen?: Seen[]; tierCount?: number;
}) {
  const [picked, setPicked] = useState<number | null>(null); // an earlier photo; null follows the current one
  const all = seen.some((x) => x.id === current) ? seen : [...seen, { id: current, tier: 0, extra: 0 }];
  const photoId = picked !== null && all.some((x) => x.id === picked) ? picked : current;
  const at = all.findIndex((x) => x.id === photoId);
  const labelOf = (x: Seen) => (x.tier ? `tier ${x.tier}${tierCount ? `/${tierCount}` : ""}${x.extra > 0 ? " · extra" : ""}` : givenLabel ?? "");
  const label = givenLabel ?? labelOf(all[at]);
  const step = (d: number) => { const n = all[at + d]; if (n) setPicked(n.id === current ? null : n.id); };
  useEffect(() => {
    if (own) return;
    const s = getSocket();
    s.emit("photo:view", photoId);
    return () => { s.emit("photo:unview"); };
  }, [photoId, own]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className="modal" onClick={onClose}>
      <div className="viewer" onClick={(e) => e.stopPropagation()}>
        <img key={photoId} src={`/api/photos/${photoId}/image`} alt={`${name}, ${label}`} />
        <div className="row spread">
          <span><b>{name}</b> <span className="muted small">{label}</span></span>
          <span className="row">
            {!own && <ReportButton photoId={photoId} />}
            <button onClick={onClose}>Close</button>
          </span>
        </div>
        {all.length > 1 && (
          <div className="seenstrip">
            {all.map((x) => (
              <button key={x.id} className={x.id === photoId ? "on" : ""} onClick={() => setPicked(x.id === current ? null : x.id)} title={labelOf(x)}>
                <img src={`/api/photos/${x.id}/image`} alt={labelOf(x)} />
                {x.id === current && <span>now</span>}
              </button>
            ))}
          </div>
        )}
        <p className="muted small">
          {own
            ? all.length > 1 ? "These are the photos of yours this game has shown. Players can look back at any of them." : "This is what the game is showing of you right now."
            : `${name} can see that you're looking at this photo.`}
        </p>
      </div>
    </div>
  );
}

type Watch = { photoId: number; tier: number; viewers: string[] };

/** Shown to a performer on every tab: who has one of their photos open right now. */
export function Watchers() {
  const [w, setW] = useState<Watch[]>([]);
  useEffect(() => listen({ "photo:watchers": (x: Watch[]) => setW(x) }), []);
  if (w.length === 0) return null;
  return (
    <div className="watchers" role="status">
      {w.map((x) => (
        <div key={x.photoId} className="watch">
          <img src={`/api/photos/${x.photoId}/image`} alt="" />
          <span>👀 <b>{x.viewers.join(", ")}</b> {x.viewers.length === 1 ? "is" : "are"} looking at this tier {x.tier} photo of yours</span>
        </div>
      ))}
    </div>
  );
}
