import { useEffect, useState } from "react";
import { listen } from "./socket";
import { api, type Me } from "./api";

type Standing = { performerId: number; username: string; count: number };
type Results = {
  tips: Standing[];
  categories: { division: string; label: string; categories: { key: string; label: string; standings: Standing[] }[] }[];
};
type Board = {
  current: Results & { id: number; startedAt: string };
  past: (Results & { id: number; startedAt: string; endedAt: string })[];
};

export default function Leaderboard({ me }: { me: Me }) {
  const [b, setB] = useState<Board | null>(null);
  const [err, setErr] = useState("");
  const load = () => api<Board>("/api/leaderboard").then(setB).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
    return listen({ leaderboard: load });
  }, []);

  const endRound = async () => {
    if (!window.confirm("End this round? Winners are locked in and every performer's tier resets.")) return;
    try { await api("/api/admin/round/end", { method: "POST" }); load(); } catch (e) { setErr((e as Error).message); }
  };

  if (!b) return <p>{err || "Loading…"}</p>;
  return (
    <div>
      {err && <p className="error">{err}</p>}
      <div className="row spread">
        <h2>Round {b.current.id} (live)</h2>
        {me.isAdmin && <button className="danger" onClick={endRound}>End round and crown winners</button>}
      </div>
      <Results r={b.current} unit="votes" />
      {b.past.length > 0 && <h2>Past rounds</h2>}
      {b.past.map((p) => (
        <section key={p.id} className="panel">
          <h3>Round {p.id} <span className="muted small">ended {p.endedAt} UTC</span></h3>
          <div className="winners">
            {p.tips[0] && <span>💰 Most tipped: <b>{p.tips[0].username}</b> ({p.tips[0].count.toLocaleString()} pts)</span>}
            {p.categories.flatMap((d) =>
              d.categories.filter((c) => c.standings[0]).map((c) => (
                <span key={d.division + c.key}>🏆 {d.label} · {c.label}: <b>{c.standings[0].username}</b> ({c.standings[0].count})</span>
              )),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function Results({ r, unit }: { r: Results; unit: string }) {
  return (
    <>
      <section className="panel board">
        <h3>💰 Most tips</h3>
        <List rows={r.tips} unit="pts" />
      </section>
      {r.categories.map((d) => (
        <section key={d.division} className="panel">
          <h3>{d.label}</h3>
          <div className="boards">
            {d.categories.map((c) => (
              <div key={c.key} className="board">
                <b>{c.label}</b>
                <List rows={c.standings} unit={unit} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function List({ rows, unit }: { rows: Standing[]; unit: string }) {
  if (rows.length === 0) return <p className="muted small">No {unit === "pts" ? "tips" : "votes"} yet.</p>;
  return (
    <ol>
      {rows.map((s) => <li key={s.performerId}>{s.username} <span className="muted">· {s.count.toLocaleString()} {unit === "votes" && s.count === 1 ? "vote" : unit}</span></li>)}
    </ol>
  );
}
