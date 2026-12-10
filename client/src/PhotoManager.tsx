import { useEffect, useRef, useState } from "react";
import { api, type Me } from "./api";

type MyPhoto = { id: number; tier: number; threshold: number; status: string };
type Lane = { threshold: number; photos: MyPhoto[] };
type DropAt = { lane: number; index: number } | { gap: number } | null;

export const CONSENT =
  "I am the person shown in these photos. I am 18 or older, they were taken when I was 18 or older, " +
  "and I consent to them being displayed to adult members of this site. I can remove them at any time.";
const STATUS: Record<string, string> = { pending: "Waiting for review", approved: "Live", rejected: "Rejected", reported: "Hidden: reported" };
const MAX_TIERS = 20;

function toLanes(photos: MyPhoto[]): Lane[] {
  const lanes: Lane[] = [];
  let tier = -1;
  for (const p of photos) {
    if (p.tier !== tier) { lanes.push({ threshold: p.threshold, photos: [] }); tier = p.tier; }
    lanes[lanes.length - 1].photos.push(p);
  }
  return lanes;
}
const BIG = 4 * 1024 * 1024;
const LONG_SIDE = 2400;
const looksLikeImage = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|jfif|png|webp|gif|avif|bmp|heic|heif)$/i.test(f.name);

/**
 * Get a picked file ready to send: anything the server takes as is goes as is; big photos and other
 * formats the browser can open (AVIF, BMP, huge camera shots) are shrunk and saved as JPEG first.
 */
export async function prepare(f: File): Promise<File> {
  if (/^image\/(jpeg|png|webp|gif)$/.test(f.type) && f.size <= BIG) return f;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(f); } catch {
    throw new Error(`${f.name}: this browser can't open that kind of image${/\.hei[cf]$/i.test(f.name) ? " (iPhone HEIC photos need saving as JPEG first)" : ""}.`);
  }
  const scale = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
  if (!blob) throw new Error(`${f.name}: couldn't convert that image.`);
  return new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}
const hasFiles = (e: React.DragEvent) => [...e.dataTransfer.types].includes("Files");

/**
 * The performer's photo set as a board of tiers. Drop image files anywhere to upload, drag a photo
 * to another tier or between tiers to rearrange, and the order saves itself.
 * The first photo in a tier is the one the tier shows; the others are extras for the card game's tease.
 */
export default function PhotoManager({ me, onChange }: { me: Me; onChange: () => void }) {
  const [lanes, setLanes] = useState<Lane[]>([]);
  const [consent, setConsent] = useState(false);
  const [drag, setDrag] = useState<number | null>(null); // photo id being dragged
  const [at, setAt] = useState<DropAt>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [waiting, setWaiting] = useState<{ files: File[]; lane: number | null } | null>(null); // dropped before the consent tick
  const picker = useRef<HTMLInputElement>(null);
  const pickLane = useRef<number | null>(null);

  const load = async () => setLanes(toLanes((await api<{ photos: MyPhoto[] }>("/api/me/photos")).photos));
  useEffect(() => { load().catch((e) => setErr(e.message)); }, []);

  // A photo dropped just outside a drop target must never make the browser leave the game and open the file.
  useEffect(() => {
    const stop = (e: DragEvent) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop); };
  }, []);

  const fail = (e: unknown) => { setErr((e as Error).message); load().catch(() => {}); };

  /** Save the board as it stands: tiers are renumbered 1..n in the order shown. */
  const save = async (next: Lane[]) => {
    const clean = next.filter((l) => l.photos.length > 0);
    // Tiers must unlock in order, so keep the thresholds climbing.
    clean.forEach((l, i) => { if (i === 0) l.threshold = Math.max(0, l.threshold); else if (l.threshold < clean[i - 1].threshold) l.threshold = clean[i - 1].threshold; });
    setLanes(clean);
    setErr("");
    try {
      await api("/api/me/photos/layout", {
        method: "PUT",
        body: { photos: clean.flatMap((l, i) => l.photos.map((p, pos) => ({ id: p.id, tier: i + 1, threshold: l.threshold, pos }))) },
      });
      onChange();
    } catch (e) { fail(e); }
  };

  /** A threshold for a new tier slotted in before lane `i` (or at the end). */
  const thresholdFor = (ls: Lane[], i: number) => {
    const prev = ls[i - 1]?.threshold, next = ls[i]?.threshold;
    if (prev === undefined) return 0;
    return next === undefined ? prev + 200 : Math.round((prev + next) / 2);
  };

  const movePhoto = (id: number, to: NonNullable<DropAt>) => {
    const next = lanes.map((l) => ({ ...l, photos: [...l.photos] }));
    let moved: MyPhoto | undefined;
    for (const [li, l] of next.entries()) {
      const i = l.photos.findIndex((p) => p.id === id);
      if (i < 0) continue;
      [moved] = l.photos.splice(i, 1);
      if ("lane" in to && to.lane === li && i < to.index) to = { lane: li, index: to.index - 1 };
    }
    if (!moved) return;
    if ("gap" in to) next.splice(to.gap, 0, { threshold: thresholdFor(next, to.gap), photos: [moved] });
    else next[to.lane].photos.splice(Math.min(to.index, next[to.lane].photos.length), 0, moved);
    save(next);
  };

  const upload = async (files: File[], lane: number | null, agreed = consent) => {
    const images = files.filter(looksLikeImage);
    setErr(""); setMsg("");
    if (images.length === 0) return setErr("Those aren't image files. Use JPEG, PNG, WebP or GIF photos.");
    // No need to drop them twice: they wait here until the box is ticked.
    if (!agreed) return setWaiting({ files: images, lane });
    setWaiting(null);
    let tiers = lanes.length, last = lanes[lanes.length - 1]?.threshold ?? -200, done = 0;
    const problems: string[] = [];
    try {
      for (const [n, raw] of images.entries()) {
        setBusy(`Uploading ${n + 1} of ${images.length}…`);
        let f: File;
        try { f = await prepare(raw); } catch (e) { problems.push((e as Error).message); continue; }
        const form = new FormData();
        if (lane !== null) {
          form.append("tier", String(lane + 1));
          form.append("threshold", String(lanes[lane].threshold));
        } else {
          if (tiers >= MAX_TIERS) throw new Error(`You can have up to ${MAX_TIERS} tiers. Drop extra photos onto a tier instead.`);
          tiers++; last += 200;
          form.append("tier", String(tiers));
          form.append("threshold", String(last));
        }
        form.append("consent", "yes");
        form.append("photo", f);
        try { await api("/api/me/photos", { form }); done++; }
        catch (e) { problems.push(`${raw.name}: ${(e as Error).message}`); if (lane === null) { tiers--; last -= 200; } }
      }
      if (done) setMsg(`${done} photo${done === 1 ? "" : "s"} uploaded.${me.verifyRequired && !me.isAdmin ? " They appear in games once a moderator approves them." : " Choose \"My photos\" at the card table to play with them."}`);
      setConsent(false);
    } catch (e) { problems.push((e as Error).message); }
    if (problems.length) setErr(problems.join(" "));
    setBusy("");
    await load().catch(() => {});
    onChange();
  };

  const drop = (e: React.DragEvent, to: NonNullable<DropAt> | "new") => {
    e.preventDefault();
    e.stopPropagation();
    setAt(null);
    const files = [...e.dataTransfer.files];
    if (files.length) return upload(files, to !== "new" && "lane" in to ? to.lane : null);
    if (drag !== null && to !== "new") movePhoto(drag, to);
    setDrag(null);
  };
  const over = (e: React.DragEvent, to: DropAt) => {
    if (drag === null && !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setAt(to);
  };
  const remove = async (p: MyPhoto) => {
    if (!confirm("Delete this photo? The file is removed from the server.")) return;
    try { await api(`/api/me/photos/${p.id}`, { method: "DELETE" }); await load(); onChange(); } catch (e) { fail(e); }
  };
  const total = lanes.reduce((n, l) => n + l.photos.length, 0);
  const isAt = (lane: number, index: number) => !!at && "lane" in at && at.lane === lane && at.index === index;

  return (
    <section className="panel photomgr" onDragEnd={() => { setDrag(null); setAt(null); }}
      onDragOver={(e) => { if (hasFiles(e)) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) drop(e, "new"); }}>
      <div className="row spread wrap">
        <h2>Your photos <span className="muted small">{total} photo{total === 1 ? "" : "s"} in {lanes.length} tier{lanes.length === 1 ? "" : "s"}</span></h2>
        {busy && <span className="notice">{busy}</span>}
      </div>
      {msg && <p className="notice">{msg}</p>}
      {err && <p className="error">{err}</p>}

      <label className="check consent">
        <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setErr(""); if (e.target.checked && waiting) upload(waiting.files, waiting.lane, true); }} />
        {CONSENT}
      </label>
      {waiting && (
        <p className="notice">
          {waiting.files.length} photo{waiting.files.length === 1 ? " is" : "s are"} ready. Tick the box above to upload {waiting.files.length === 1 ? "it" : "them"}.{" "}
          <button className="link" onClick={() => setWaiting(null)}>Cancel</button>
        </p>
      )}
      <div className={`dropzone ${consent ? "ready" : ""}`}
        onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); } }} onDrop={(e) => drop(e, "new")}
        onClick={() => { pickLane.current = null; picker.current?.click(); }} role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { pickLane.current = null; picker.current?.click(); } }}>
        <div className="dropicon">⬆</div>
        <b>Drop photos here, or click to choose</b>
        <span className="muted small">Each photo becomes a new tier, in the order you drop them. Drop onto a tier below to add an extra to it instead.</span>
      </div>
      <input ref={picker} type="file" hidden multiple accept="image/*"
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) upload(f, pickLane.current); }} />

      {lanes.length > 0 && (
        <p className="muted small">
          Drag a photo to move it. Tier 1 is what people see first, and each tier after it goes further. The first photo in a tier is the one it shows.
          Any others are extras for the card game's cheaper "tease". The points number is when the tier unlocks in a Stage show.
          While someone has one of your photos open full size, a 👀 notice tells you who.
        </p>
      )}

      <div className="lanes">
        {lanes.map((l, li) => (
          <div key={l.photos[0].id}>
            <div className={`lanegap ${at && "gap" in at && at.gap === li ? "over" : ""} ${drag !== null ? "armed" : ""}`}
              onDragOver={(e) => drag !== null && over(e, { gap: li })} onDrop={(e) => drop(e, { gap: li })}>
              <span>New tier here</span>
            </div>
            <div className={`lane ${at && "lane" in at && at.lane === li ? "over" : ""}`}
              onDragOver={(e) => over(e, { lane: li, index: l.photos.length })} onDrop={(e) => drop(e, { lane: li, index: l.photos.length })}>
              <div className="lanehead">
                <div className="lanenum">Tier {li + 1}</div>
                <label className="small muted">unlocks at
                  <input type="number" min={0} disabled={li === 0} value={l.threshold} title={li === 0 ? "Tier 1 always shows first" : "Stage show: the room's tips needed to unlock this tier"}
                    onChange={(e) => setLanes(lanes.map((x, i) => (i === li ? { ...x, threshold: Math.max(0, Math.floor(Number(e.target.value) || 0)) } : x)))}
                    onBlur={() => save(lanes.map((x) => ({ ...x })))} /> pts
                </label>
              </div>
              <div className="lanephotos">
                {l.photos.map((p, pi) => (
                  <div key={p.id} className={`pcard ${drag === p.id ? "dragging" : ""} ${isAt(li, pi) ? "before" : ""}`} draggable
                    onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(p.id)); e.dataTransfer.effectAllowed = "move"; setDrag(p.id); }}
                    onDragOver={(e) => over(e, { lane: li, index: pi })} onDrop={(e) => drop(e, { lane: li, index: pi })}>
                    <img src={`/api/photos/${p.id}/image`} alt={`Tier ${li + 1}`} draggable={false} />
                    <span className={`ptag ${pi === 0 ? "main" : ""}`}>{pi === 0 ? "Shown first" : `Extra ${pi}`}</span>
                    {p.status !== "approved" && <span className={`pstatus ${p.status}`}>{STATUS[p.status] ?? p.status}</span>}
                    <button className="pdel" title="Delete this photo" onClick={() => remove(p)}>✕</button>
                  </div>
                ))}
                <button className="padd" title="Add an extra photo to this tier" onClick={() => { pickLane.current = li; picker.current?.click(); }}>＋<span>extra</span></button>
              </div>
            </div>
          </div>
        ))}
        {lanes.length > 0 && lanes.length < MAX_TIERS && (
          <div className={`lanegap ${at && "gap" in at && at.gap === lanes.length ? "over" : ""} ${drag !== null ? "armed" : ""}`}
            onDragOver={(e) => drag !== null && over(e, { gap: lanes.length })} onDrop={(e) => drop(e, { gap: lanes.length })}>
            <span>New tier here</span>
          </div>
        )}
      </div>
    </section>
  );
}
