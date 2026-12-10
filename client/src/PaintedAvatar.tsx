import { useEffect, useState, type CSSProperties } from "react";
import { paintedKey, renderPainted, type Painted, type Rig } from "./painted";

/** A painted avatar assembled from parts. Tail, body and head are separate layers so each can move (see styles.css).
 *  Shows nothing until its layers are loaded. */
export default function PaintedAvatar({ p, className = "", alt = "avatar" }: { p: Painted; className?: string; alt?: string }) {
  const [rig, setRig] = useState<Rig | null>(null);
  const key = paintedKey(p);
  useEffect(() => {
    let live = true;
    renderPainted(p).then((r) => { if (live) setRig(r); }, () => { if (live) setRig(null); });
    return () => { live = false; };
  }, [key]);
  if (!rig) return <div className={`painted-wait ${className}`} />;
  // start each avatar at a different point of its loop, so a room full of them doesn't move in step
  let n = 0;
  for (let i = 0; i < key.length; i++) n = (n * 31 + key.charCodeAt(i)) % 997;
  const pct = (v: [number, number]) => `${(v[0] * 100).toFixed(1)}% ${(v[1] * 100).toFixed(1)}%`;
  const style = { aspectRatio: `${rig.w} / ${rig.h}`, "--delay": `${-(n % 40) / 10}s`, "--head-pivot": pct(rig.headPivot), "--tail-pivot": pct(rig.tailPivot) } as CSSProperties;
  return (
    <div className={`rig ${className}`} style={style} role="img" aria-label={alt}>
      {rig.tail && <img className="rig-tail" src={rig.tail} alt="" draggable={false} />}
      <img className="rig-body" src={rig.body} alt="" draggable={false} />
      <img className="rig-head" src={rig.head} alt="" draggable={false} />
    </div>
  );
}
