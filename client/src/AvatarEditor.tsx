import { useEffect, useState } from "react";
import { api, type Me } from "./api";
import Chibi from "./Chibi";
import { CHARACTERS, characterLabel } from "./characters";
import PaintedAvatar from "./PaintedAvatar";
import { loadManifest, partUrl, type Manifest, type Painted } from "./painted";
import { EYE_COLORS, HAIRS, HAIR_COLORS, HATS, HAT_COLORS, OUTFITS, OUTFIT_COLORS, SKINS, SPECIES, parseAvatar, type Avatar } from "./avatar";

export default function AvatarEditor({ me, setMe }: { me: Me; setMe: (u: Me) => void }) {
  const [a, setA] = useState<Avatar>(() => parseAvatar(me.avatar, me.id));
  const [msg, setMsg] = useState("");
  const set = <K extends keyof Avatar>(k: K, v: Avatar[K]) => { setA({ ...a, [k]: v }); setMsg(""); };
  const save = async () => {
    try {
      const r = await api<{ user: Me }>("/api/me/avatar", { body: a });
      setMe(r.user);
      setMsg("Saved! Your new look shows in the room.");
    } catch (e) { setMsg((e as Error).message); }
  };
  const [man, setMan] = useState<Manifest | null>(null);
  const [manErr, setManErr] = useState("");
  const [build, setBuild] = useState("all");
  useEffect(() => { loadManifest().then(setMan, (e) => setManErr((e as Error).message)); }, []);
  const mode = a.char ? "painted" : a.pHead ? "parts" : "chibi";
  const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
  const NO_PARTS = { pHead: null, pOutfit: null, pHair: null, pHairColor: null, pHat: null, pFace: null, pCollar: null, pTail: null };
  const startParts = () => {
    if (!man) return;
    setA({ ...a, char: null, pHead: a.pHead ?? Object.keys(man.heads)[0], pOutfit: a.pOutfit ?? Object.keys(man.outfits)[0], pHairColor: a.pHairColor ?? HAIR_COLORS[1] });
    setMsg("");
  };
  const randomParts = (m: Manifest) => {
    const head = pick(Object.keys(m.heads));
    const maybe = (o: Record<string, unknown>, chance: number) => (Math.random() < chance ? pick(Object.keys(o)) : null);
    setA({ ...a, char: null, pHead: head, pOutfit: pick(Object.keys(m.outfits)),
      pHair: m.heads[head].human ? pick(Object.keys(m.hair)) : null, pHairColor: pick(HAIR_COLORS),
      pHat: maybe(m.hats, 0.4), pFace: maybe(m.face, 0.2), pCollar: maybe(m.collars, 0.25),
      pTail: m.heads[head].human ? null : maybe(m.tails, 0.7) });
  };
  const random = () => {
    setMsg("");
    if (mode === "painted") setA({ ...a, char: pick([...CHARACTERS]) });
    else if (mode === "parts" && man) randomParts(man);
    else setA(parseAvatar(null, Math.floor(Math.random() * 10000)));
  };
  const BUILDS = [["all", "All"], ["classic", "Classic"], ["glam", "Glam"], ["heavy", "Heavy"], ["big", "Big"]];

  return (
    <div className="editor panel">
      <div className="preview">
        {a.char ? <img className="painted big" src={`/art/char_${a.char}.webp`} alt={characterLabel(a.char)} />
          : mode === "parts" ? <PaintedAvatar p={a as Painted} className="big" />
          : <Chibi a={a} size={190} wave />}
      </div>
      <div className="options">
        <h2>Your avatar</h2>
        <div className="row">
          <button className={mode === "painted" ? "on" : ""} onClick={() => { setA({ ...a, ...NO_PARTS, char: a.char ?? CHARACTERS[0] }); setMsg(""); }}>Pick a character</button>
          <button className={mode === "parts" ? "on" : ""} onClick={startParts} disabled={!man} title={manErr}>Build a painted avatar</button>
          <button className={mode === "chibi" ? "on" : ""} onClick={() => { setA({ ...a, ...NO_PARTS, char: null }); setMsg(""); }}>Build your own chibi</button>
        </div>
        {mode === "painted" ? (
          <div className="chargrid">
            {CHARACTERS.map((c) => (
              <button key={c} className={`charpick ${a.char === c ? "sel" : ""}`} onClick={() => set("char", c)} title={characterLabel(c)}>
                <img src={`/art/char_${c}.webp`} alt="" loading="lazy" />
                <span>{characterLabel(c)}</span>
              </button>
            ))}
          </div>
        ) : mode === "parts" && man ? (
          <>
            <PartGrid label="Head" names={Object.keys(man.heads)} value={a.pHead!} img={(n) => `head_${n}`} text={(n) => man.heads[n].label} onPick={(v) => set("pHead", v)} small />
            <div className="opt">
              <span className="muted small">Outfit</span>
              <div className="row wrap">
                {BUILDS.map(([k, l]) => <button key={k} className={`chip ${build === k ? "voted" : ""}`} onClick={() => setBuild(k)}>{l}</button>)}
              </div>
            </div>
            <PartGrid names={Object.keys(man.outfits).filter((n) => build === "all" || man.outfits[n].build === build)} value={a.pOutfit!} img={(n) => `outfit_${n}`} text={(n) => man.outfits[n].label} onPick={(v) => set("pOutfit", v)} />
            <Choices label="Hair" values={["none", ...Object.keys(man.hair)]} value={a.pHair ?? "none"} show={(v) => man.hair[v]?.label ?? v} onPick={(v) => set("pHair", v === "none" ? null : v)} />
            {a.pHair && <Swatches label="Hair colour" values={HAIR_COLORS} value={a.pHairColor ?? HAIR_COLORS[1]} onPick={(v) => set("pHairColor", v)} />}
            <Choices label="Hat" values={["none", ...Object.keys(man.hats)]} value={a.pHat ?? "none"} show={(v) => man.hats[v]?.label ?? v} onPick={(v) => set("pHat", v === "none" ? null : v)} />
            <Choices label="Face" values={["none", ...Object.keys(man.face)]} value={a.pFace ?? "none"} show={(v) => man.face[v]?.label ?? v} onPick={(v) => set("pFace", v === "none" ? null : v)} />
            <Choices label="Collar" values={["none", ...Object.keys(man.collars)]} value={a.pCollar ?? "none"} show={(v) => man.collars[v]?.label ?? v} onPick={(v) => set("pCollar", v === "none" ? null : v)} />
            <Choices label="Tail" values={["none", ...Object.keys(man.tails)]} value={a.pTail ?? "none"} show={(v) => man.tails[v]?.label ?? v} onPick={(v) => set("pTail", v === "none" ? null : v)} />
          </>
        ) : (
          <>
            <Choices label="Type" values={[...SPECIES]} value={a.species} onPick={(v) => set("species", v)} />
            <Swatches label={a.species === "human" ? "Skin" : "Fur"} values={SKINS} value={a.skin} onPick={(v) => set("skin", v)} />
            <Choices label="Hair" values={[...HAIRS]} value={a.hair} onPick={(v) => set("hair", v)} />
            <Swatches label="Hair colour" values={HAIR_COLORS} value={a.hairColor} onPick={(v) => set("hairColor", v)} />
            <Swatches label="Eyes" values={EYE_COLORS} value={a.eyes} onPick={(v) => set("eyes", v)} />
            <Choices label="Outfit" values={[...OUTFITS]} value={a.outfit} onPick={(v) => set("outfit", v)} />
            <Swatches label="Outfit colour" values={OUTFIT_COLORS} value={a.outfitColor} onPick={(v) => set("outfitColor", v)} />
            <Choices label="Hat" values={[...HATS]} value={a.hat} onPick={(v) => set("hat", v)} />
            {a.hat !== "none" && <Swatches label="Hat colour" values={HAT_COLORS} value={a.hatColor} onPick={(v) => set("hatColor", v)} />}
          </>
        )}
        <div className="row">
          <button className="primary" onClick={save}>Save</button>
          <button onClick={random}>🎲 Random</button>
          {msg && <span className="notice">{msg}</span>}
        </div>
      </div>
    </div>
  );
}

function Swatches({ label, values, value, onPick }: { label: string; values: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="opt">
      <span className="muted small">{label}</span>
      <div className="row wrap">
        {values.map((v) => (
          <button key={v} className={`swatch ${v === value ? "sel" : ""}`} style={{ background: v }} onClick={() => onPick(v)} aria-label={v} />
        ))}
      </div>
    </div>
  );
}

function PartGrid({ label, names, value, img, text, onPick, small = false }: { label?: string; names: string[]; value: string; img: (n: string) => string; text: (n: string) => string; onPick: (v: string) => void; small?: boolean }) {
  return (
    <div className="opt">
      {label && <span className="muted small">{label}</span>}
      <div className={`chargrid ${small ? "heads" : "parts"}`}>
        {names.map((n) => (
          <button key={n} className={`charpick ${value === n ? "sel" : ""}`} onClick={() => onPick(n)} title={text(n)}>
            <img src={partUrl(img(n))} alt="" loading="lazy" />
            <span>{text(n)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Choices<T extends string>({ label, values, value, onPick, show }: { label: string; values: readonly T[]; value: T; onPick: (v: T) => void; show?: (v: T) => string }) {
  return (
    <div className="opt">
      <span className="muted small">{label}</span>
      <div className="row wrap">
        {values.map((v) => (
          <button key={v} className={`chip ${v === value ? "voted" : ""}`} onClick={() => onPick(v)}>{show ? show(v) : v}</button>
        ))}
      </div>
    </div>
  );
}
