import { useEffect, useState } from "react";
import { api, type GameInfo, type Me } from "./api";
import { CONSENT, prepare } from "./PhotoManager";
import PhotoViewer from "./PhotoViewer";
import { GameChat } from "./Party";
import { getSocket, listen } from "./socket";

type Div = "women" | "men";
type GradeMode = "group" | "auto" | "both";
type Grade = { key: string; label: string; letter: string; avg: number | null; votes: number };
export type GradeResult = {
  id: string; uid: number; name: string; photoId: number; division: Div; mode: GradeMode;
  playerGrades?: Grade[]; autoGrades?: Grade[];
  overallPlayer?: { letter: string; avg: number; title?: string };
  overallAuto?: { letter: string; avg: number; title?: string };
  graders: number; botGraders?: number; at: number;
};
type GradeState = {
  hostId: number;
  divisions: Record<Div, { label: string; categories: Record<string, string> }>;
  letters: string[];
  seconds: number;
  mode: GradeMode;
  queue: { uid: number; name: string }[];
  results: GradeResult[];
  bots: string[];
  myQueued: { photoId: number; division: Div; cats: string[] } | null;
  current: {
    uid: number; name: string; photoId: number; division: Div; cats: string[];
    endsAt: number; graded: number; graders: number; myGrades: Record<string, string> | null;
  } | null;
};
type MyPhoto = { id: number; kind: "set" | "grade"; status: string };

/** Report Card: put a photo of yourself up, the table (and/or the auto grader) grades it, and the game stamps the averages on it. */
export default function GradeGame({ me, game }: { me: Me; game: GameInfo }) {
  const [st, setSt] = useState<GradeState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [zoom, setZoom] = useState<GradeResult | null>(null);
  useEffect(() => {
    const off = listen({ "grade:state": (s: GradeState) => setSt(s) });
    getSocket().emit("hello");
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => { off(); clearInterval(t); };
  }, []);
  if (!st) return <p>Loading the grading table…</p>;
  const emit = (ev: string, arg?: unknown) => getSocket().emit(ev, arg);
  const isHost = st.hostId === me.id;
  const cur = st.current;
  const left = cur ? Math.max(0, Math.ceil((cur.endsAt - now) / 1000)) : 0;
  const myPlace = st.queue.findIndex((q) => q.uid === me.id);

  return (
    <div className="stage">
      <section className="party gradegame">
        <div className="partybar row spread">
          <div>
            <h2>📝 Report Card <span className="muted small">put up a photo of yourself · grade it A to F · the game stamps the averages on it</span></h2>
          </div>
          {isHost && (
            <div className="row wrap">
              <div className="segmented" role="group" aria-label="Grading mode">
                <span className="muted small">Mode</span>
                {(["group", "auto", "both"] as GradeMode[]).map((m) => (
                  <button key={m} className={st.mode === m ? "on" : ""} onClick={() => emit("grade:mode", m)}>
                    {m === "group" ? "Group" : m === "auto" ? "Auto" : "Both"}
                  </button>
                ))}
              </div>
              {st.bots.length
                ? <button className="small" onClick={() => emit("grade:bots", false)}>Remove test bots ({st.bots.length})</button>
                : <button className="small" onClick={() => emit("grade:bots", true)}>Add test bots</button>}
              <button className="primary" onClick={() => emit("grade:next")} disabled={!cur && st.queue.length === 0}>
                {cur ? "Reveal grades now" : st.queue.length ? `Grade the next photo (${st.queue.length} waiting)` : "Nobody waiting yet"}
              </button>
            </div>
          )}
        </div>

        {cur ? (
          <div className="grading">
            <div className="grading-photo zoomable" onClick={() => setZoom({ id: "", uid: cur.uid, name: cur.name, photoId: cur.photoId, division: cur.division, mode: st.mode, grades: [], overall: { letter: "", avg: 0 }, graders: 0, at: 0 } as any)}>
              <img src={`/api/photos/${cur.photoId}/image`} alt={`${cur.name}'s photo`} />
            </div>
            <div className="grading-side">
              <h3>Grading {cur.uid === me.id ? "you" : cur.name}</h3>
              <p className="muted small">
                {st.mode === "auto" ? "Auto grader only" : `${cur.graded} of ${cur.graders} graded`}
                {st.mode !== "auto" && ` · ${left}s left`}
              </p>
              {cur.uid === me.id ? (
                <p className="notice">The table is grading your photo. Your stamp appears when everyone has handed in their grades.</p>
              ) : st.mode !== "auto" ? (
                <GradeSheet key={cur.photoId + ":" + cur.endsAt} cats={cur.cats} labels={st.divisions[cur.division].categories} letters={st.letters}
                  mine={cur.myGrades} onSend={(g) => emit("grade:vote", g)} />
              ) : (
                <p className="notice">Auto grader is scoring this photo.</p>
              )}
            </div>
          </div>
        ) : (
          <p className="muted">
            {st.queue.length
              ? <>Up next: <b>{st.queue.map((q) => q.name).join(", ")}</b>. {isHost ? "Press the button above to start grading." : "Waiting for the host to start."}</>
              : "Nobody is waiting to be graded. Put your photo up below."}
          </p>
        )}

        {st.myQueued ? (
          <section className="panel">
            <h3>You're in line {myPlace >= 0 ? `(#${myPlace + 1})` : ""}</h3>
            <div className="row">
              <img className="thumb" src={`/api/photos/${st.myQueued.photoId}/image`} alt="Your photo" />
              <p className="muted small">Graded as a {st.divisions[st.myQueued.division].label.toLowerCase()} on {st.myQueued.cats.map((c) => (st.divisions[st.myQueued!.division].categories as Record<string, string>)[c]).join(", ")}.</p>
              <button onClick={() => emit("grade:unqueue")}>Take me out of line</button>
            </div>
          </section>
        ) : cur?.uid !== me.id && <PutMeUp st={st} />}

        {st.results.length > 0 && (
          <>
            <h3>Report cards</h3>
            <div className="reportcards">
              {st.results.map((r) => (
                <div key={r.id} className="reportcard">
                  <div className="zoomable" onClick={() => setZoom(r)}><Stamped r={r} /></div>
                  <div className="row spread small">
                    <b>{r.name}</b>
                    <span className="muted">{r.mode} · {r.graders} grader{r.graders === 1 ? "" : "s"}</span>
                  </div>
                  <div className="row wrap small">
                    {r.uid === me.id && <button className="small" onClick={() => downloadStamped(r)}>Download stamped photo</button>}
                    {(r.uid === me.id || isHost) && <button className="link small" onClick={() => emit("grade:remove", r.id)}>Take down</button>}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {st.bots.length > 0 && <p className="muted small">Test bots here: {st.bots.join(", ")}. Their photos are demo placeholders and their grades are random.</p>}
        {zoom && <PhotoViewer photoId={zoom.photoId} name={zoom.name} label={zoom.overallPlayer?.letter || zoom.overallAuto?.letter ? `Overall` : "being graded"} own={zoom.uid === me.id} onClose={() => setZoom(null)} />}
        <p className="muted small">Every grade comes from a player at this table and/or the automatic grader. Only put up photos of yourself. Anyone can report a photo, and you can take yours down at any time.</p>
      </section>
      <GameChat />
    </div>
  );
}

function GradeSheet({ cats, labels, letters, mine, onSend }: {
  cats: string[]; labels: Record<string, string>; letters: string[]; mine: Record<string, string> | null; onSend: (g: Record<string, string>) => void;
}) {
  const [g, setG] = useState<Record<string, string>>(mine ?? {});
  const done = cats.every((c) => g[c]);
  return (
    <div className="gradesheet">
      {cats.map((c) => (
        <div key={c} className="graderow">
          <span>{labels[c]}</span>
          <div className="letters">
            {letters.map((l) => (
              <button key={l} className={`letter l-${l === "N/A" ? "NA" : l} ${g[c] === l ? "on" : ""}`} title={l === "N/A" ? "Not shown in this photo" : undefined} onClick={() => setG({ ...g, [c]: l })}>{l}</button>
            ))}
          </div>
        </div>
      ))}
      <button className="primary" disabled={!done} onClick={() => onSend(g)}>{mine ? "Change my grades" : "Hand in grades"}</button>
      {mine && <p className="notice small">Handed in. You can change them until the reveal.</p>}
    </div>
  );
}

function PutMeUp({ st }: { st: GradeState }) {
  const [photos, setPhotos] = useState<MyPhoto[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const [div, setDiv] = useState<Div | null>(null);
  const [cats, setCats] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [uploadOk, setUploadOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = () => api<{ photos: MyPhoto[] }>("/api/grade/photos").then((r) => setPhotos(r.photos)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const chooseDiv = (d: Div) => { setDiv(d); setCats(Object.keys(st.divisions[d].categories)); };

  const upload = async (raw: File | undefined) => {
    if (!raw) return;
    setErr(""); setBusy(true);
    try {
      const f = await prepare(raw);
      const form = new FormData();
      form.append("consent", "yes");
      form.append("photo", f);
      const r = await api<{ id: number; status: string }>("/api/grade/photo", { form });
      await load();
      if (r.status === "approved") setPick(r.id);
      else setErr("Uploaded. A moderator has to approve it before it can be graded.");
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  return (
    <section className="panel">
      <h3>Get graded</h3>
      <p className="muted small">1. Pick a photo of yourself</p>
      <div className="row wrap gradepicks">
        {photos.map((p) => (
          <button key={p.id} className={`gradepick ${pick === p.id ? "on" : ""}`} disabled={p.status !== "approved"} onClick={() => setPick(p.id)} title={p.status === "approved" ? "" : "Waiting for a moderator"}>
            <img src={`/api/photos/${p.id}/image`} alt="" />
            {p.status !== "approved" && <span>waiting</span>}
          </button>
        ))}
        <label className={`padd gradeupload ${uploadOk ? "" : "off"}`} title={uploadOk ? "Upload a new photo" : "Tick the consent box first"}>
          +<span className="small">{busy ? "Uploading…" : "new photo"}</span>
          <input type="file" accept="image/*" hidden disabled={!uploadOk || busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      <label className="check consent small">
        <input type="checkbox" checked={uploadOk} onChange={(e) => setUploadOk(e.target.checked)} />
        {CONSENT}
      </label>

      <p className="muted small">2. Grade me as</p>
      <div className="row">
        {(Object.keys(st.divisions) as Div[]).map((d) => (
          <button key={d} className={div === d ? "primary" : ""} onClick={() => chooseDiv(d)}>{st.divisions[d].label}</button>
        ))}
      </div>
      {div && (
        <>
          <p className="muted small">3. Categories to be graded on (untick anything your photo doesn't show)</p>
          <div className="row wrap">
            {Object.entries(st.divisions[div].categories).map(([k, label]) => (
              <label key={k} className="check">
                <input type="checkbox" checked={cats.includes(k)} onChange={(e) => setCats(e.target.checked ? [...cats, k] : cats.filter((c) => c !== k))} /> {label}
              </label>
            ))}
          </div>
        </>
      )}
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        This photo is of me, I'm 18 or older, and I'm happy for the players in this game to see and grade it.
      </label>
      {err && <p className="error">{err}</p>}
      <button className="primary" disabled={!pick || !div || cats.length === 0 || !consent}
        onClick={() => getSocket().emit("grade:queue", { photoId: pick, division: div, cats, consent })}>
        Put me up for grading
      </button>
    </section>
  );
}

/** The photo with the report card(s). In "both" mode shows Players and Auto side by side. */
export function Stamped({ r }: { r: GradeResult }) {
  const showBoth = r.mode === "both" && r.playerGrades && r.autoGrades;
  return (
    <div className="stamped">
      <img src={`/api/photos/${r.photoId}/image`} alt={`${r.name}`} />
      {showBoth ? (
        <>
          <div className="reportnote" style={{ left: 8, top: 8 }}>
            <div className="reportnote-title">Players</div>
            {r.playerGrades!.map((g) => <div key={g.key} className="reportnote-row"><span>{g.label}</span><b className={g.letter === "N/A" ? "na" : ""}>{g.letter}</b></div>)}
          </div>
          <div className="reportnote" style={{ right: 8, top: 8, left: "auto" }}>
            <div className="reportnote-title">Auto</div>
            {r.autoGrades!.map((g) => <div key={g.key} className="reportnote-row"><span>{g.label}</span><b className={g.letter === "N/A" ? "na" : ""}>{g.letter}</b></div>)}
          </div>
          {r.overallPlayer && <img className="meatstamp" style={{ left: 8, bottom: 4, right: "auto" }} src={stampUrl(r.overallPlayer.letter, r.overallPlayer.title)} alt={`Players ${r.overallPlayer.letter}`} />}
          {r.overallAuto && <img className="meatstamp" src={stampUrl(r.overallAuto.letter, r.overallAuto.title)} alt={`Auto ${r.overallAuto.letter}`} />}
        </>
      ) : (
        <>
          <div className="reportnote">
            <div className="reportnote-title">Report Card</div>
            {(r.playerGrades || r.autoGrades || []).map((g) => <div key={g.key} className="reportnote-row"><span>{g.label}</span><b className={g.letter === "N/A" ? "na" : ""}>{g.letter}</b></div>)}
          </div>
          {(r.overallPlayer || r.overallAuto) && (
            <img className="meatstamp" src={stampUrl((r.overallPlayer || r.overallAuto)!.letter, (r.overallPlayer || r.overallAuto)!.title)} alt={`Overall`} />
          )}
        </>
      )}
    </div>
  );
}

async function downloadStamped(r: GradeResult) {
  const blob = await fetch(`/api/photos/${r.photoId}/image`, { credentials: "same-origin" }).then((x) => x.blob());
  const img = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const u = Math.max(12, Math.round(Math.min(c.width, c.height) * 0.04));

  const drawNote = (grades: Grade[], title: string, x: number, y: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.03);
    const rowH = u * 1.35;
    ctx.font = `700 ${u}px Georgia, serif`;
    const labelW = Math.max(...grades.map((g) => ctx.measureText(g.label).width));
    ctx.font = `900 ${Math.round(u * 1.05)}px Georgia, serif`;
    const titleW = ctx.measureText(title).width;
    const w = Math.max(labelW + u * 3.2, titleW + u * 1.6);
    const h = u * 2.4 + grades.length * rowH + u * 0.6;
    ctx.shadowColor = "#0004"; ctx.shadowBlur = u * 0.6; ctx.shadowOffsetY = u * 0.2;
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = "#fbf7ea"; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#1d3a8a"; ctx.textBaseline = "top";
    ctx.font = `900 ${Math.round(u * 1.05)}px Georgia, serif`;
    ctx.fillText(title, u * 0.7, u * 0.6);
    ctx.fillRect(u * 0.7, u * 1.9, w - u * 1.4, Math.max(1, u * 0.08));
    grades.forEach((g, i) => {
      const yy = u * 2.4 + i * rowH;
      ctx.fillStyle = "#333"; ctx.font = `600 ${u}px Georgia, serif`;
      ctx.fillText(g.label, u * 0.7, yy);
      ctx.fillStyle = g.letter === "N/A" ? "#777" : "#c8102e"; ctx.font = `900 ${Math.round(u * (g.letter === "N/A" ? 0.85 : 1.1))}px Georgia, serif`;
      ctx.textAlign = "right"; ctx.fillText(g.letter, w - u * 0.7, yy - u * 0.05); ctx.textAlign = "left";
    });
    ctx.restore();
  };

  if (r.mode === "both" && r.playerGrades && r.autoGrades) {
    drawNote(r.playerGrades, "PLAYERS", u, u);
    drawNote(r.autoGrades, "AUTO", c.width - 220, u);
    if (r.overallPlayer) {
      const stamp = new Image();
      stamp.src = stampUrl(r.overallPlayer.letter, r.overallPlayer.title);
      await stamp.decode();
      const sw = Math.round(Math.min(c.width, c.height) * 0.28);
      const sh = Math.round(sw * STAMP_H / STAMP_W);
      ctx.drawImage(stamp, u, c.height - sh - u, sw, sh);
    }
    if (r.overallAuto) {
      const stamp = new Image();
      stamp.src = stampUrl(r.overallAuto.letter, r.overallAuto.title);
      await stamp.decode();
      const sw = Math.round(Math.min(c.width, c.height) * 0.28);
      const sh = Math.round(sw * STAMP_H / STAMP_W);
      ctx.drawImage(stamp, c.width - sw - u, c.height - sh - u, sw, sh);
    }
  } else {
    const grades = r.playerGrades || r.autoGrades || [];
    const overall = r.overallPlayer || r.overallAuto;
    if (grades.length) drawNote(grades, "REPORT CARD", u, u);
    if (overall) {
      const stamp = new Image();
      stamp.src = stampUrl(overall.letter, overall.title);
      await stamp.decode();
      const sw = Math.round(Math.min(c.width, c.height) * 0.36);
      const sh = Math.round(sw * STAMP_H / STAMP_W);
      ctx.drawImage(stamp, c.width - sw - u * 0.8, c.height - sh - u * 0.8, sw, sh);
    }
  }

  const out = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.92));
  if (!out) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(out);
  a.download = `report-card.jpg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const STAMP_W = 200, STAMP_H = 224;
const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ "&": "&", "<": "<", ">": ">", '"': """ })[ch]!);
export function stampUrl(letter: string, title?: string) {
  const ink = "#c8102e";
  const font = `'Arial Black', 'Arial Bold', Arial, sans-serif`;
  const t = (title ?? "").toUpperCase();
  const fit = (txt: string, max: number) => (txt.length * 10 > max ? ` textLength="${max}" lengthAdjust="spacingAndGlyphs"` : "");
  const seed = [...letter + t].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 50;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAMP_W} ${STAMP_H}" width="${STAMP_W * 2}" height="${STAMP_H * 2}">
  <defs>
    <filter id="ink" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="${seed}" result="warp"/>
      <feDisplacementMap in="SourceGraphic" in2="warp" scale="3.5" xChannelSelector="R" yChannelSelector="G" result="rough"/>
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${seed + 7}" result="grain"/>
      <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3 2.75" result="holes"/>
      <feComposite in="rough" in2="holes" operator="in"/>
    </filter>
    <filter id="soft" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="1" seed="${seed + 3}" result="warp"/>
      <feDisplacementMap in="SourceGraphic" in2="warp" scale="1.2" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
  </defs>
  <g transform="rotate(-9 100 112)" opacity="0.95">
    <path d="M100 10 L186 32 L186 112 C186 164 146 194 100 214 C54 194 14 164 14 112 L14 32 Z" fill="#fff" fill-opacity="0.62"/>
    <g filter="url(#ink)" fill="none" stroke="${ink}">
      <path d="M100 10 L186 32 L186 112 C186 164 146 194 100 214 C54 194 14 164 14 112 L14 32 Z" stroke-width="9"/>
      <path d="M100 24 L174 42 L174 112 C174 156 140 182 100 199 C60 182 26 156 26 112 L26 42 Z" stroke-width="2.5"/>
      <line x1="44" y1="76" x2="156" y2="76" stroke-width="3"/>
      <line x1="40" y1="152" x2="160" y2="152" stroke-width="3"/>
    </g>
    <g filter="url(#soft)" fill="${ink}" font-family="${font}" font-weight="900" text-anchor="middle">
      <text x="100" y="66" font-size="21" letter-spacing="2">OVERALL</text>
      <text x="100" y="140" font-size="${letter.length > 1 ? 64 : 74}">${esc(letter)}</text>
      <text x="100" y="174" font-size="15"${fit(t, 94)}>${esc(t)}</text>
    </g>
  </g>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
