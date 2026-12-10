import { useEffect, useState } from "react";
import { api, type Me } from "./api";

type DemoSet = { id: number; name: string; division: string | null; tiers: number; cover: number };

/** Pick one of the AI-generated demo photo sets to play the card game with, instead of uploading your own. */
export default function DemoSets({ me, onChange }: { me: Me; onChange: () => void }) {
  const [sets, setSets] = useState<DemoSet[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ sets: DemoSet[] }>("/api/demo-sets").then((r) => setSets(r.sets.filter((s) => s.id !== me.id))).catch(() => {}); }, [me.id]);
  if (sets.length === 0) return null;
  const pick = (id: number | null) => {
    setErr("");
    api("/api/me/demo-set", { method: "PUT", body: { id } }).then(onChange, (e) => setErr((e as Error).message));
  };
  return (
    <section className="panel demosets">
      <h2>Use a demo photo set</h2>
      <p className="muted small">
        Pick one of these AI-generated sets (not real people) and choose "My photos" at the card table to play with it.
        {me.demoSet ? " While a demo set is picked, it is used instead of your own photos." : ""}
      </p>
      <div className="demogrid">
        <button className={`democard none ${me.demoSet ? "" : "on"}`} onClick={() => pick(null)}>
          <span className="nophoto">✕</span>
          <b>My own photos</b>
          <span className="muted small">no demo set</span>
        </button>
        {sets.map((s) => (
          <button key={s.id} className={`democard ${me.demoSet === s.id ? "on" : ""}`} onClick={() => pick(s.id)}>
            <img src={`/api/photos/${s.cover}/image`} alt={`${s.name}, demo set cover`} loading="lazy" />
            <b>{s.name}</b>
            <span className="muted small">{s.tiers} tiers</span>
          </button>
        ))}
      </div>
      {err && <p className="error">{err}</p>}
    </section>
  );
}
