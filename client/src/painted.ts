// Painted avatars built from parts (head, outfit, hair, hat, face accessory, collar, tail).
// The layers and their placement come from /art/parts/manifest.json, written by art-source/tools/export_parts.py.
// Coordinates in the manifest are on the full avatar canvas; the layer images are stored at half that size.

export type Painted = {
  pHead: string; pOutfit: string;
  pHair?: string | null; pHairColor?: string | null;
  pHat?: string | null; pFace?: string | null; pCollar?: string | null; pTail?: string | null;
};
type Box = [number, number, number, number];
type HatEntry = { label: string; kind: "hat" | "phones" | "eyes" | "fit"; W?: number; H?: number; bbox?: Box; p?: number[];
  cx?: number; spread?: [number, number]; crop?: Box; sw?: number; ccx?: number; cr?: number; eye?: number; crown?: boolean; drop?: number };
export type Manifest = {
  canvas: [number, number]; sw: number; ccx: number; chinY: number; neckY: [number, number];
  heads: Record<string, { label: string; box: Box; skin: string; cr: number; eye: number; hh: number; human: boolean }>;
  outfits: Record<string, { label: string; box: Box; skin: boolean; neck: [number, number, number]; build: string }>;
  hair: Record<string, { label: string; x: number; dy: number; w: number; h: number }>;
  hats: Record<string, HatEntry>; face: Record<string, HatEntry>;
  collars: Record<string, { label: string; box: Box }>;
  tails: Record<string, { label: string; box: Box }>;
};

export const partUrl = (name: string) => `/art/parts/${name}.webp`;
const SCALE = 0.5;

let manifestP: Promise<Manifest> | null = null;
export function loadManifest(): Promise<Manifest> {
  manifestP ??= fetch("/art/parts/manifest.json").then((r) => {
    if (!r.ok) throw new Error("Painted avatar parts are missing.");
    return r.json();
  });
  manifestP.catch(() => { manifestP = null; });
  return manifestP;
}

const images = new Map<string, Promise<HTMLImageElement>>();
function img(name: string): Promise<HTMLImageElement> {
  let p = images.get(name);
  if (!p) {
    p = new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => { images.delete(name); rej(new Error(`Missing avatar part ${name}`)); };
      i.src = partUrl(name);
    });
    images.set(name, p);
  }
  return p;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** A brightness layer (grey + alpha) turned into a coloured one: out = grey/255 * gain * colour. */
function tinted(src: HTMLImageElement, hex: string, gain: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.naturalWidth; c.height = src.naturalHeight;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(src, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const [r, g, b] = rgb(hex);
  const px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const k = (px[i] / 255) * gain;
    px[i] = Math.min(255, k * r); px[i + 1] = Math.min(255, k * g); px[i + 2] = Math.min(255, k * b);
  }
  x.putImageData(d, 0, 0);
  return c;
}

/** Where a hat or face accessory goes on this head: [x, y, w, h] on the avatar canvas (mirrors compose_avatar.py). */
function placeHat(m: Manifest, e: HatEntry, head: Manifest["heads"][string], hasHair: boolean): Box {
  const sw = m.sw, ccx = m.ccx, cr = head.cr, eye = head.eye;
  if (e.kind === "fit") {
    const kx = sw / e.sw!;
    let ky = (eye - cr) / (e.eye! - e.cr!);
    ky = Math.min(Math.max(ky, 0.55 * kx), 1.3 * kx);
    if (e.crown) ky = kx;
    const [cx, cy, cw, ch] = e.crop!;
    return [ccx - e.ccx! * kx + cx * kx, cr - e.cr! * ky + (e.drop ?? 0) * sw + cy * ky, cw * kx, ch * ky];
  }
  const [tx0, ty0, tx1, ty1] = e.bbox!;
  const bw = tx1 - tx0 + 1, bh = ty1 - ty0 + 1, mid = (tx0 + tx1) / 2;
  if (e.kind === "eyes") {
    const s = (sw * 0.95) / (tx1 - tx0);
    return [ccx - mid * s + tx0 * s, eye - ((ty0 + ty1) / 2) * s + ty0 * s, bw * s, bh * s];
  }
  if (e.kind === "phones") {
    const top = cr - (hasHair ? 0.1 : 0.04) * sw;
    const ear = eye + 0.03 * head.hh; // a little under the eye line
    const sx = (sw * (e.spread ?? [1.12, 1.22])[hasHair ? 1 : 0]) / (0.42 * e.W!);
    let sy = (ear - top) / ((0.73 - 0.2) * e.H!);
    sy = Math.min(Math.max(sy, 0.48 * sx), 0.95 * sx);
    return [ccx - mid * sx + tx0 * sx, ear - 0.73 * e.H! * sy + ty0 * sy, bw * sx, bh * sy];
  }
  const [ay, wf, tw0, dp] = e.p!;
  const tw = hasHair ? tw0 * 1.1 : tw0;
  const s = (sw * tw) / (wf * e.W!);
  const line = Math.min(cr + dp * sw, eye - 0.16 * sw);
  let hy = line - ay * e.H! * s;
  const lowest = eye - 0.08 * sw; // a brim never covers the eyes
  if (hy + ty1 * s > lowest) hy = lowest - ty1 * s;
  return [ccx - (e.cx ?? mid) * s + tx0 * s, hy + ty0 * s, bw * s, bh * s];
}

export function paintedKey(p: Painted) {
  return [p.pHead, p.pOutfit, p.pHair, p.pHairColor, p.pHat, p.pFace, p.pCollar, p.pTail].join("|");
}

/** A drawn avatar: three stacked layers of one size, so the tail, body and head can move on their own. */
export type Rig = { tail: string | null; body: string; head: string; w: number; h: number;
  /** pivots as fractions of the image: where the head turns (the chin) and where the tail joins the body */
  headPivot: [number, number]; tailPivot: [number, number] };

const rendered = new Map<string, Promise<Rig>>();
/** Draws the avatar once; the same look is only ever drawn once. */
export function renderPainted(p: Painted): Promise<Rig> {
  const key = paintedKey(p);
  let r = rendered.get(key);
  if (!r) {
    r = draw(p);
    rendered.set(key, r);
    r.catch(() => rendered.delete(key));
    if (rendered.size > 300) rendered.delete(rendered.keys().next().value!);
  }
  return r;
}

async function draw(p: Painted): Promise<Rig> {
  const m = await loadManifest();
  const head = m.heads[p.pHead] ?? Object.values(m.heads)[0];
  const headName = m.heads[p.pHead] ? p.pHead : Object.keys(m.heads)[0];
  const outfitName = m.outfits[p.pOutfit] ? p.pOutfit : Object.keys(m.outfits)[0];
  const outfit = m.outfits[outfitName];
  const hair = p.pHair ? m.hair[p.pHair] : undefined;
  const hat = p.pHat ? m.hats[p.pHat] : undefined;
  const face = p.pFace ? m.face[p.pFace] : undefined;
  const collar = p.pCollar ? m.collars[p.pCollar] : undefined;
  const tail = p.pTail ? m.tails[p.pTail] : undefined;

  const [hi, oi, si, ri, ti, fi, ci, li] = await Promise.all([
    img(`head_${headName}`), img(`outfit_${outfitName}`),
    outfit.skin ? img(`outfit_${outfitName}_skin`) : null,
    hair ? img(`hair_${p.pHair}`) : null,
    hat ? img(`hat_${p.pHat}`) : null,
    face ? img(`acc_${p.pFace}`) : null,
    collar ? img(`acc_${p.pCollar}`) : null,
    tail ? img(`tail_${p.pTail}`) : null,
  ]);

  const W = m.canvas[0] * SCALE, H = m.canvas[1] * SCALE;
  const layer = () => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.scale(SCALE, SCALE);
    x.imageSmoothingQuality = "high";
    return { c, x, put: (im: CanvasImageSource, b: Box) => x.drawImage(im, b[0], b[1], b[2], b[3]) };
  };
  const back = layer(), body = layer(), top = layer();

  if (tail && li) back.put(li, tail.box);
  // neck plug behind the outfit, in the head's colour
  const [sr, sg, sb] = rgb(head.skin);
  const [nx0, nx1, shade] = outfit.neck;
  body.x.fillStyle = `rgb(${sr * shade},${sg * shade},${sb * shade})`;
  body.x.fillRect(nx0, m.neckY[0], nx1 - nx0, m.neckY[1] - m.neckY[0]);
  body.put(oi, outfit.box);
  if (si) body.put(tinted(si, head.skin, 1.2), outfit.box); // bare skin takes the head's skin or fur colour
  if (collar && ci) body.put(ci, collar.box);
  top.put(hi, head.box);
  if (hair && ri) top.put(tinted(ri, p.pHairColor || "#6b3e1f", 2), [hair.x, head.cr + hair.dy, hair.w, hair.h]);
  if (face && fi) top.put(fi, placeHat(m, face, head, !!hair));
  if (hat && ti) top.put(ti, placeHat(m, hat, head, !!hair));

  // trim the empty space above and below (the same for all three layers); the full width stays, so every avatar is
  // drawn at the same scale whatever its hat or tail
  let y0 = H, y1 = 0;
  for (const l of [back, body, top]) {
    const d = l.x.getImageData(0, 0, W, H).data;
    for (let yy = 0; yy < H; yy++)
      for (let xx = 0; xx < W; xx++)
        if (d[(yy * W + xx) * 4 + 3] > 10) {
          if (yy < y0) y0 = yy;
          if (yy > y1) y1 = yy;
        }
  }
  if (y1 <= y0) { y0 = 0; y1 = H - 1; }
  y0 = Math.max(0, y0 - 1);
  const h = y1 - y0 + 2;
  const out = (src: HTMLCanvasElement) => new Promise<string>((res) => {
    const o = document.createElement("canvas");
    o.width = W; o.height = h;
    o.getContext("2d")!.drawImage(src, 0, y0, W, h, 0, 0, W, h);
    o.toBlob((b) => res(b ? URL.createObjectURL(b) : o.toDataURL("image/png")), "image/webp", 0.9);
  });
  let tailPivot: [number, number] = [0.5, 0.6];
  if (tail) {
    const [bx, by, bw, bh] = tail.box;
    const inner = bx + bw / 2 > m.ccx ? bx : bx + bw; // the side of the tail nearest the body
    tailPivot = [(inner * SCALE) / W, ((by + bh * 0.75) * SCALE - y0) / h];
  }
  const [t, b, hd] = await Promise.all([tail ? out(back.c) : null, out(body.c), out(top.c)]);
  return { tail: t, body: b, head: hd, w: W, h, headPivot: [(m.ccx * SCALE) / W, (m.chinY * SCALE - y0) / h], tailPivot };
}
