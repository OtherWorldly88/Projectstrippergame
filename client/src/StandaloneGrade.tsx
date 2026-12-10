import { useState } from "react";
import { api } from "./api";
import { CONSENT, prepare } from "./PhotoManager";
import { stampUrl } from "./Grade";

type AutoResult = {
  overall: string;
  title: string;
  grades: { key: string; label: string; letter: string }[];
  photoUrl: string;
};

export default function StandaloneGrade() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [division, setDivision] = useState<"women" | "men">("women");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<AutoResult | null>(null);

  const onFile = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setResult(null);
    setErr("");
  };

  const submit = async () => {
    if (!file || !consent) return;
    setBusy(true);
    setErr("");
    try {
      const prepared = await prepare(file);
      const form = new FormData();
      form.append("photo", prepared);
      form.append("division", division);
      form.append("consent", "yes");
      const r = await api<AutoResult>("/api/grade/standalone", { form });
      setResult(r);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <div className="center">
      <div className="panel" style={{ maxWidth: 720, width: "100%" }}>
        <h1>Automatic Report Card</h1>
        <p className="muted">Upload a photo of yourself. The automatic grader scores it and stamps the results. No game required.</p>

        {!result ? (
          <>
            <label className="dropzone" style={{ cursor: "pointer" }}>
              {preview ? <img src={preview} alt="preview" style={{ maxHeight: 280, borderRadius: 8 }} /> : <><div className="dropicon">⬆</div><b>Click to choose a photo</b></>}
              <input type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
            </label>

            <div className="row" style={{ marginTop: 12 }}>
              <button className={division === "women" ? "primary" : ""} onClick={() => setDivision("women")}>Woman</button>
              <button className={division === "men" ? "primary" : ""} onClick={() => setDivision("men")}>Man</button>
            </div>

            <label className="check consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              {CONSENT}
            </label>

            {err && <p className="error">{err}</p>}
            <button className="primary big" disabled={!file || !consent || busy} onClick={submit}>
              {busy ? "Grading…" : "Grade my photo"}
            </button>
          </>
        ) : (
          <div>
            <div className="stamped" style={{ maxWidth: 420, margin: "0 auto" }}>
              <img src={result.photoUrl} alt="graded" />
              <div className="reportnote">
                <div className="reportnote-title">Auto Report Card</div>
                {result.grades.map((g) => (
                  <div key={g.key} className="reportnote-row"><span>{g.label}</span><b>{g.letter}</b></div>
                ))}
              </div>
              <img className="meatstamp" src={stampUrl(result.overall, result.title)} alt={`Overall ${result.overall}`} />
            </div>
            <div className="row" style={{ marginTop: 16, justifyContent: "center" }}>
              <a className="button primary" href={result.photoUrl} download="auto-report-card.jpg">Download</a>
              <button onClick={() => { setResult(null); setFile(null); setPreview(null); }}>Grade another</button>
            </div>
          </div>
        )}
        <p className="muted small" style={{ marginTop: 16 }}>Scores come from the placeholder autoScore function. Replace it with your own logic when ready.</p>
      </div>
    </div>
  );
}
