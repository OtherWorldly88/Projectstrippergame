import { useEffect, useState } from "react";
import { api, type Divisions, type GameInfo, type Me } from "./api";
import PhotoManager from "./PhotoManager";
import DemoSets from "./DemoSets";

type MyPhoto = { id: number; tier: number; threshold: number; status: string };

const CONSENT =
  "I am the person shown in this photo. I am 18 or older, it was taken when I was 18 or older, " +
  "and I consent to it being displayed to adult members of this site. I can remove it at any time.";

export default function Perform({ me, setMe, game, part }: { me: Me; setMe: (u: Me) => void; game: GameInfo; part: "demo" | "own" }) {
  const [photos, setPhotos] = useState<MyPhoto[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const refresh = async () => {
    const [p, m] = await Promise.all([api<{ photos: MyPhoto[] }>("/api/me/photos"), api<{ user: Me }>("/api/me")]);
    setPhotos(p.photos);
    setMe(m.user);
  };
  useEffect(() => { refresh(); }, []);

  const run = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setErr(""); setMsg("");
    try {
      const r: any = await fn();
      setMsg(r?.message ?? okMsg ?? "");
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="perform">
      {msg && <p className="notice">{msg}</p>}
      {err && <p className="error">{err}</p>}
      {part === "demo" && <DemoSets me={me} onChange={() => api<{ user: Me }>("/api/me").then((m) => setMe(m.user)).catch(() => {})} />}
      {part === "own" && <Verification me={me} run={run} />}
      {part === "own" && (me.verifyStatus === "pending" || me.verifyStatus === "approved") && (
        <>
          <PhotoManager me={me} onChange={() => api<{ user: Me }>("/api/me").then((m) => setMe(m.user)).catch(() => {})} />
          {game.type === "stage" && <VotingSettings me={me} run={run} />}
          {game.type === "stage" && <section className="panel">
            <h2>Stage</h2>
            {me.onStage ? (
              <button onClick={() => run(() => api("/api/me/stage", { body: { on: false } }), "You left the stage.")}>Leave stage</button>
            ) : (
              <button className="primary" onClick={() => run(() => api("/api/me/stage", { body: { on: true } }), "You're on stage!")}>Go on stage</button>
            )}
            <p className="muted small">Going on stage in game {game.code} starts a new show: your tip total resets to 0 and your lowest approved tier is shown first. Only people in this game can see it.</p>
          </section>}
        </>
      )}
    </div>
  );
}

function statusLabel(s: string) {
  return { pending: "Waiting for review", approved: "Approved", rejected: "Rejected", reported: "Hidden: reported" }[s] ?? s;
}

function Verification({ me, run }: { me: Me; run: (fn: () => Promise<unknown>) => void }) {
  const [legalName, setLegalName] = useState("");
  const [idConfirm, setIdConfirm] = useState(false);
  if (!me.verifyRequired) return null; // private server: no ID step
  if (me.verifyStatus === "approved") return <section className="panel"><h2>Verification</h2><p>✅ You're a verified performer.</p></section>;
  if (me.verifyStatus === "pending")
    return <section className="panel"><h2>Verification</h2><p>⏳ Your ID is being reviewed. You can upload photos now; they go live after you're verified and each photo is approved.</p></section>;
  return (
    <section className="panel">
      <h2>Become a performer</h2>
      {me.verifyStatus === "rejected" && <p className="error">Your last verification was rejected. Contact a moderator.</p>}
      <p>One quick step before your photos can be used: the server's moderator confirms you're really you and 18 or older. Your legal name is never shown to other members.{me.isAdmin ? " You moderate this server, so this is approved straight away." : ""}</p>
      {me.verifyStatus !== "rejected" && (
        <>
          <label>Full legal name<input value={legalName} onChange={(e) => setLegalName(e.target.value)} /></label>
          <label className="check">
            <input type="checkbox" checked={idConfirm} onChange={(e) => setIdConfirm(e.target.checked)} />
            I'm 18 or older and can show a government photo ID matching this name.
          </label>
          <button className="primary" onClick={() => run(() => api("/api/me/verify", { body: { legalName, idConfirm } }))}>Start verification</button>
        </>
      )}
    </section>
  );
}

function VotingSettings({ me, run }: { me: Me; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const [divisions, setDivisions] = useState<Divisions>({});
  const [division, setDivision] = useState<string | null>(me.division);
  const [optOut, setOptOut] = useState<string[]>(me.voteOptOut);
  useEffect(() => { api<{ divisions: Divisions }>("/api/divisions").then((r) => setDivisions(r.divisions)); }, []);
  const cats = division ? divisions[division]?.categories ?? {} : {};
  const toggle = (c: string) => setOptOut((o) => (o.includes(c) ? o.filter((x) => x !== c) : [...o, c]));

  return (
    <section className="panel">
      <h2>Voting categories</h2>
      <p className="muted small">Viewers can vote you "best" in the categories you leave ticked. Untick any you don't want to be voted on.</p>
      <div className="row wrap">
        <label className="check"><input type="radio" checked={division === null} onChange={() => { setDivision(null); setOptOut([]); }} /> Don't enter voting</label>
        {Object.entries(divisions).map(([k, d]) => (
          <label key={k} className="check"><input type="radio" checked={division === k} onChange={() => { setDivision(k); setOptOut([]); }} /> {d.label}</label>
        ))}
      </div>
      {division && (
        <div className="row wrap">
          {Object.entries(cats).map(([k, label]) => (
            <label key={k} className="check"><input type="checkbox" checked={!optOut.includes(k)} onChange={() => toggle(k)} /> {label}</label>
          ))}
        </div>
      )}
      <button onClick={() => run(() => api("/api/me/voting", { body: { division, optOut } }), "Voting settings saved.")}>Save</button>
    </section>
  );
}
