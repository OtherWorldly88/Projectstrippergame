import { useEffect, useState } from "react";
import { api } from "./api";

type Q = {
  photos: { id: number; performer_id: number; tier: number; threshold: number; username: string; verify_status: string; consent_at: string }[];
  verifications: { id: number; username: string; legal_name: string; dob: string; verify_ref: string }[];
  cards: { id: number; kind: string; text: string; username: string | null }[];
  verifyRequired: boolean;
  reports: { id: number; photo_id: number; reason: string; details: string | null; performer: string; reporter: string | null; photo_status: string }[];
};

export default function Admin() {
  const [q, setQ] = useState<Q | null>(null);
  const [err, setErr] = useState("");
  const load = () => api<Q>("/api/admin/queue").then(setQ).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const act = async (url: string, body: unknown) => {
    setErr("");
    try { await api(url, { body }); } catch (e) { setErr((e as Error).message); }
    load();
  };
  if (!q) return <p>Loading…</p>;

  return (
    <div className="admin">
      {err && <p className="error">{err}</p>}
      <button onClick={load}>Refresh</button>

      <section className="panel">
        <h2>Reports ({q.reports.length})</h2>
        {q.reports.length === 0 && <p className="muted">No open reports.</p>}
        {q.reports.map((r) => (
          <div key={r.id} className={`qrow ${r.reason === "underage" || r.reason === "not_me_or_no_consent" ? "urgent" : ""}`}>
            <img src={`/api/photos/${r.photo_id}/image`} alt="" />
            <div>
              <b>{r.reason.replace(/_/g, " ")}</b> on {r.performer}'s photo #{r.photo_id} (reported by {r.reporter ?? "deleted user"})
              {r.details && <p className="small">{r.details}</p>}
              <div className="row">
                <button className="danger" onClick={() => act(`/api/admin/reports/${r.id}`, { action: "remove" })}>Take down</button>
                <button onClick={() => act(`/api/admin/reports/${r.id}`, { action: "dismiss" })}>Dismiss and restore</button>
              </div>
            </div>
          </div>
        ))}
      </section>

      <section className="panel">
        <h2>Suggested party cards ({q.cards.length})</h2>
        {q.cards.length === 0 && <p className="muted">No cards waiting.</p>}
        <p className="muted small">Approve only jokes about consenting adults: nothing about minors, real private people or hate toward any group.</p>
        {q.cards.map((c) => (
          <div key={c.id} className="qrow">
            <div>
              <span className={`chip ${c.kind === "prompt" ? "voted" : ""}`}>{c.kind}</span> <b>{c.text}</b> <span className="muted small">by {c.username ?? "deleted user"}</span>
              <div className="row">
                <button className="primary" onClick={() => act(`/api/admin/cards/${c.id}`, { approve: true })}>Approve</button>
                <button className="danger" onClick={() => act(`/api/admin/cards/${c.id}`, { approve: false })}>Reject</button>
              </div>
            </div>
          </div>
        ))}
      </section>

      <section className="panel" hidden={!q.verifyRequired}>
        <h2>Performer verification ({q.verifications.length})</h2>
        {q.verifications.length === 0 && <p className="muted">Nobody waiting.</p>}
        {q.verifications.map((v) => (
          <div key={v.id} className="qrow">
            <div>
              <b>{v.username}</b>: {v.legal_name}, born {v.dob} <span className="muted small">({v.verify_ref})</span>
              <p className="small muted">Manual check: confirm a government photo ID matches this name and date of birth.</p>
              <div className="row wrap">
                {q.photos.filter((p) => p.username === v.username).map((p) => <img key={p.id} className="qthumb" src={`/api/photos/${p.id}/image`} alt="" />)}
              </div>
              <div className="row">
                {q.photos.some((p) => p.username === v.username) && (
                  <button className="primary" onClick={() => act(`/api/admin/performers/${v.id}/approve-all`, {})}>
                    Approve {v.username} and their {q.photos.filter((p) => p.username === v.username).length} waiting photos
                  </button>
                )}
                <button className="primary" onClick={() => act(`/api/admin/verify/${v.id}`, { approve: true })}>Approve</button>
                <button className="danger" onClick={() => act(`/api/admin/verify/${v.id}`, { approve: false })}>Reject</button>
              </div>
            </div>
          </div>
        ))}
      </section>

      <section className="panel">
        <h2>Photos waiting for review ({q.photos.length})</h2>
        {q.photos.length === 0 && <p className="muted">Queue is empty.</p>}
        <div className="row wrap">
          {[...new Map(q.photos.filter((p) => p.verify_status === "approved").map((p) => [p.performer_id, p.username])).entries()].map(([id, name]) => (
            <button key={id} className="primary" onClick={() => act(`/api/admin/performers/${id}/approve-all`, {})}>
              Approve all {q.photos.filter((p) => p.performer_id === id).length} from {name}
            </button>
          ))}
        </div>
        {q.photos.map((p) => (
          <div key={p.id} className="qrow">
            <img src={`/api/photos/${p.id}/image`} alt="" />
            <div>
              <b>{p.username}</b> · tier {p.tier} · unlocks at {p.threshold} pts
              <div className="small muted">{q.verifyRequired ? `Performer ID: ${p.verify_status}. ` : ""}Consent confirmed {p.consent_at} UTC.</div>
              <div className="row">
                <button className="primary" disabled={p.verify_status !== "approved"} onClick={() => act(`/api/admin/photos/${p.id}`, { action: "approve" })}>Approve</button>
                <button onClick={() => act(`/api/admin/photos/${p.id}`, { action: "reject" })}>Reject</button>
                <button className="danger" onClick={() => act(`/api/admin/photos/${p.id}`, { action: "remove" })}>Delete</button>
              </div>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
