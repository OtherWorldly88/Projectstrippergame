import { useState } from "react";
import { api } from "./api";

const REASONS: [string, string][] = [
  ["not_me_or_no_consent", "This is me / posted without consent"],
  ["underage", "May show someone under 18"],
  ["not_allowed", "Breaks the rules"],
  ["other", "Something else"],
];

export default function ReportButton({ photoId }: { photoId: number }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [msg, setMsg] = useState("");

  const send = async () => {
    try {
      const r = await api<{ message: string }>(`/api/photos/${photoId}/report`, { body: { reason, details } });
      setMsg(r.message);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <>
      <button className="link small" onClick={() => setOpen(true)}>⚑ Report</button>
      {open && (
        <div className="modal" onClick={() => setOpen(false)}>
          <div className="panel narrow" onClick={(e) => e.stopPropagation()}>
            <h2>Report this image</h2>
            {msg ? (
              <p>{msg}</p>
            ) : (
              <>
                {REASONS.map(([k, label]) => (
                  <label key={k} className="check">
                    <input type="radio" name="reason" checked={reason === k} onChange={() => setReason(k)} /> {label}
                  </label>
                ))}
                <textarea placeholder="Details (optional)" value={details} onChange={(e) => setDetails(e.target.value)} />
                <p className="muted small">Reported images are hidden right away until a moderator reviews them.</p>
                <button className="primary" disabled={!reason} onClick={send}>Send report</button>
              </>
            )}
            <button className="link" onClick={() => setOpen(false)}>Close</button>
          </div>
        </div>
      )}
    </>
  );
}
