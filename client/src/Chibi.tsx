import type { Avatar } from "./avatar";

/**
 * Original chibi character drawn in SVG: big head, tiny body, always fully clothed.
 * Species add ears, a snout and a tail; outfits and hats are layered on top.
 */
export default function Chibi({ a, size, wave = false, dance = false }: { a: Avatar; size?: number; wave?: boolean; dance?: boolean }) {
  const o = outfitSpec(a);
  const animal = a.species !== "human";
  return (
    <svg className={`chibi ${dance ? "dance" : ""}`} width={size ?? "100%"} height={size ? size * 1.56 : undefined} viewBox="0 -16 100 156">
      <ellipse cx="50" cy="136" rx="22" ry="4" fill="rgba(0,0,0,.35)" />
      <Tail a={a} />
      <BackHair a={a} />
      {/* legs */}
      {!o.longSkirt && (
        <>
          <rect x="40" y="112" width="8" height="20" rx="4" fill={o.legs ?? a.skin} />
          <rect x="52" y="112" width="8" height="20" rx="4" fill={o.legs ?? a.skin} />
        </>
      )}
      <rect x="38" y="127" width="12" height="7" rx="3.5" fill={o.shoes} />
      <rect x="50" y="127" width="12" height="7" rx="3.5" fill={o.shoes} />
      {/* arms */}
      <g className={wave ? "wave" : ""} style={{ transformOrigin: "34px 92px" }}>
        <rect x="26" y="88" width="9" height="22" rx="4.5" fill={o.sleeves ?? a.skin} transform="rotate(12 30 90)" />
        <circle cx="27" cy="110" r="4.5" fill={a.skin} />
      </g>
      <rect x="65" y="88" width="9" height="22" rx="4.5" fill={o.sleeves ?? a.skin} transform="rotate(-12 70 90)" />
      <circle cx="73" cy="110" r="4.5" fill={a.skin} />
      {o.body}
      <rect x="45" y="78" width="10" height="8" fill={a.skin} />
      {o.collar}
      <Ears a={a} />
      {/* head */}
      <ellipse cx="50" cy="52" rx="30" ry="28" fill={a.skin} />
      {!animal && (
        <>
          <ellipse cx="22" cy="55" rx="4" ry="6" fill={a.skin} />
          <ellipse cx="78" cy="55" rx="4" ry="6" fill={a.skin} />
        </>
      )}
      {a.species === "raccoon" && <path d="M24 56 Q32 46 44 54 L50 58 L56 54 Q68 46 76 56 Q68 66 56 62 L50 60 L44 62 Q32 66 24 56 Z" fill="#2b2b33" opacity=".85" />}
      {a.species === "monkey" && <ellipse cx="50" cy="58" rx="22" ry="18" fill="#f2d3b0" />}
      {/* eyes */}
      {[38, 62].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="57" rx="6" ry="8" fill="#fff" />
          <ellipse cx={x} cy="58" rx="4.6" ry="6.4" fill={a.eyes} />
          <ellipse cx={x} cy="59" rx="2.4" ry="3.4" fill="#111" />
          <circle cx={x - 1.8} cy="54.5" r="1.9" fill="#fff" />
          <circle cx={x + 1.8} cy="61" r="0.9" fill="#fff" />
        </g>
      ))}
      <ellipse cx="31" cy="67" rx="4.5" ry="2.4" fill="#ff8fa3" opacity=".55" />
      <ellipse cx="69" cy="67" rx="4.5" ry="2.4" fill="#ff8fa3" opacity=".55" />
      <Snout a={a} />
      <FrontHair a={a} />
      <ellipse cx="40" cy="34" rx="9" ry="3" fill="#fff" opacity=".25" transform="rotate(-20 40 34)" />
      <Hat a={a} />
    </svg>
  );
}

type Spec = { body: JSX.Element; collar?: JSX.Element; sleeves?: string | null; legs?: string | null; shoes: string; longSkirt?: boolean };

function outfitSpec(a: Avatar): Spec {
  const c = a.outfitColor;
  const dark = "#1d1d24";
  switch (a.outfit) {
    case "dress":
      return { shoes: "#2d2d3a", sleeves: null, body: (
        <g><path d="M38 84 Q50 80 62 84 L70 116 Q50 121 30 116 Z" fill={c} /><rect x="40" y="96" width="20" height="3" fill="rgba(255,255,255,.35)" /></g>) };
    case "gown":
      return { shoes: c, sleeves: null, longSkirt: true, body: (
        <g>
          <path d="M39 84 Q50 79 61 84 L60 100 Q74 120 76 133 L24 133 Q26 120 40 100 Z" fill={c} />
          <path d="M56 104 Q62 120 60 133 L54 133 Q56 118 56 104 Z" fill="rgba(0,0,0,.18)" />
          <path d="M42 86 Q50 92 58 86" stroke="#f5d76e" strokeWidth="1.6" fill="none" />
          <circle cx="50" cy="91" r="1.8" fill="#f5d76e" />
        </g>) };
    case "hoodie":
      return { shoes: "#2d2d3a", sleeves: c, legs: "#34495e", body: (
        <g>
          <rect x="34" y="83" width="32" height="32" rx="9" fill={c} />
          <path d="M40 84 Q50 94 60 84" fill="rgba(0,0,0,.18)" />
          <rect x="42" y="102" width="16" height="7" rx="3" fill="rgba(0,0,0,.15)" />
          <line x1="47" y1="88" x2="46" y2="97" stroke="#fff" strokeWidth="1.2" />
          <line x1="53" y1="88" x2="54" y2="97" stroke="#fff" strokeWidth="1.2" />
        </g>) };
    case "sweater":
      return { shoes: "#5a3a22", sleeves: c, legs: "#3b5b8a", body: (
        <g>
          <rect x="33" y="82" width="34" height="34" rx="10" fill={c} />
          {[90, 98, 106].map((y) => <path key={y} d={`M36 ${y} q3 -3 6 0 t6 0 t6 0 t6 0 t6 0`} stroke="rgba(255,255,255,.35)" strokeWidth="1.4" fill="none" />)}
          <rect x="40" y="81" width="20" height="5" rx="2.5" fill="rgba(0,0,0,.15)" />
        </g>) };
    case "raincoat":
      return { shoes: "#f1c40f", sleeves: c, legs: "#3b5b8a", body: (
        <g>
          <path d="M34 84 Q50 79 66 84 L69 121 L31 121 Z" fill={c} />
          <line x1="50" y1="85" x2="50" y2="121" stroke="rgba(0,0,0,.2)" strokeWidth="1.2" />
          {[92, 102, 112].map((y) => <circle key={y} cx="53.5" cy={y} r="1.6" fill="rgba(0,0,0,.35)" />)}
        </g>) };
    case "suit":
      return { shoes: "#111", sleeves: c, legs: c, body: (
        <g>
          <rect x="34" y="83" width="32" height="32" rx="7" fill={c} />
          <path d="M45 83 L50 100 L55 83 Z" fill="#fff" />
          <path d="M48.5 86 L50 98 L51.5 86 Z" fill="#c0392b" />
        </g>) };
    case "tux":
      return { shoes: "#111", sleeves: dark, legs: dark, body: (
        <g>
          <rect x="34" y="83" width="32" height="32" rx="7" fill={dark} />
          <path d="M44 83 L50 108 L56 83 Z" fill="#fff" />
          <path d="M44 83 L48 92 L44 100 L40 86 Z M56 83 L52 92 L56 100 L60 86 Z" fill="#33333d" />
          <path d="M44 85 L50 88 L56 85 L56 91 L50 88 L44 91 Z" fill={c} />
          {[96, 101].map((y) => <circle key={y} cx="50" cy={y} r="1" fill="#222" />)}
        </g>) };
    case "leather":
      return { shoes: "#111", sleeves: c, legs: "#22222a", body: (
        <g>
          <rect x="34" y="83" width="32" height="32" rx="6" fill="#b8b8c0" />
          <path d="M34 89 Q34 83 42 83 L47 83 L47 115 L34 115 Z M66 89 Q66 83 58 83 L53 83 L53 115 L66 115 Z" fill={c} />
          <path d="M42 83 L47 93 L42 96 Z M58 83 L53 93 L58 96 Z" fill="rgba(255,255,255,.18)" />
          <line x1="47" y1="94" x2="47" y2="114" stroke="#ddd" strokeWidth="1" strokeDasharray="1.5 1.5" />
          <path d="M37 100 L44 100" stroke="rgba(255,255,255,.25)" strokeWidth="1.2" />
        </g>) };
    case "latex":
      return { shoes: c, sleeves: c, legs: c, body: (
        <g>
          <rect x="34" y="82" width="32" height="34" rx="9" fill={c} />
          <path d="M40 86 Q38 98 41 112" stroke="rgba(255,255,255,.45)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <path d="M59 88 Q61 96 60 102" stroke="rgba(255,255,255,.3)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <line x1="50" y1="83" x2="50" y2="96" stroke="rgba(0,0,0,.35)" strokeWidth="1" />
        </g>) };
    case "punk":
      return { shoes: "#111", sleeves: c, legs: "#2a2a33", body: (
        <g>
          <rect x="34" y="83" width="32" height="24" rx="6" fill={c} />
          <rect x="44" y="83" width="12" height="20" fill="#eee" />
          <text x="50" y="96" fontSize="7" textAnchor="middle" fill="#c0392b" fontWeight="bold">★</text>
          {[37, 40, 60, 63].map((x) => <circle key={x} cx={x} cy="87" r="0.9" fill="#ddd" />)}
          <path d="M34 105 L66 105 L69 118 L31 118 Z" fill="#a8192e" />
          <path d="M38 105 L37 118 M46 105 L46 118 M54 105 L54 118 M62 105 L63 118 M32 110 L68 110 M31 114 L69 114" stroke="rgba(0,0,0,.35)" strokeWidth="1" />
        </g>) };
    case "witch":
      return { shoes: "#2d1f3a", sleeves: c, longSkirt: true, body: (
        <g>
          <path d="M36 84 Q50 79 64 84 L72 133 L28 133 Z" fill={c} />
          <rect x="35" y="102" width="30" height="4" fill="#3a2a10" />
          <rect x="47" y="101" width="6" height="6" rx="1" fill="#f5d76e" />
          <path d="M44 84 L50 92 L56 84" fill="rgba(255,255,255,.2)" />
        </g>) };
    default:
      return { shoes: "#2d2d3a", sleeves: c, legs: "#34495e", body: (
        <g><rect x="34" y="83" width="32" height="32" rx="8" fill={c} /><circle cx="50" cy="99" r="5" fill="rgba(255,255,255,.35)" /></g>) };
  }
}

function Ears({ a }: { a: Avatar }) {
  const f = a.skin;
  const inner = "#ffb3c6";
  switch (a.species) {
    case "cat":
      return <g><path d="M24 40 L26 12 L44 30 Z M76 40 L74 12 L56 30 Z" fill={f} /><path d="M28 34 L29 19 L39 29 Z M72 34 L71 19 L61 29 Z" fill={inner} /></g>;
    case "fox":
      return <g><path d="M22 42 L22 6 L46 30 Z M78 42 L78 6 L54 30 Z" fill={f} /><path d="M26 34 L26 14 L40 29 Z M74 34 L74 14 L60 29 Z" fill="#2b2b33" opacity=".7" /></g>;
    case "wolf":
      return <g><path d="M24 40 L28 6 L46 30 Z M76 40 L72 6 L54 30 Z" fill={f} /><path d="M29 33 L31 15 L41 29 Z M71 33 L69 15 L59 29 Z" fill="rgba(0,0,0,.3)" /></g>;
    case "bunny":
      return <g><ellipse cx="38" cy="6" rx="7" ry="22" fill={f} transform="rotate(-10 38 6)" /><ellipse cx="62" cy="6" rx="7" ry="22" fill={f} transform="rotate(10 62 6)" />
        <ellipse cx="38" cy="8" rx="3.5" ry="16" fill={inner} transform="rotate(-10 38 8)" /><ellipse cx="62" cy="8" rx="3.5" ry="16" fill={inner} transform="rotate(10 62 8)" /></g>;
    case "bear":
    case "raccoon":
      return <g><circle cx="26" cy="30" r="10" fill={f} /><circle cx="74" cy="30" r="10" fill={f} /><circle cx="26" cy="30" r="5" fill={a.species === "raccoon" ? "#2b2b33" : inner} opacity=".7" /><circle cx="74" cy="30" r="5" fill={a.species === "raccoon" ? "#2b2b33" : inner} opacity=".7" /></g>;
    case "pig":
      return <g><path d="M24 38 L28 18 L42 30 Z M76 38 L72 18 L58 30 Z" fill={f} /><path d="M28 34 L30 24 L37 30 Z M72 34 L70 24 L63 30 Z" fill="#e77c9a" /></g>;
    case "monkey":
      return <g><circle cx="19" cy="54" r="9" fill={f} /><circle cx="81" cy="54" r="9" fill={f} /><circle cx="19" cy="54" r="5" fill="#f2d3b0" /><circle cx="81" cy="54" r="5" fill="#f2d3b0" /></g>;
    default:
      return null;
  }
}

function Snout({ a }: { a: Avatar }) {
  const mouth = <path d="M46 70 Q50 74 54 70" stroke="#7a3b3b" strokeWidth="1.8" fill="none" strokeLinecap="round" />;
  switch (a.species) {
    case "human":
      return <path d="M46 69 Q50 73 54 69" stroke="#7a3b3b" strokeWidth="1.8" fill="none" strokeLinecap="round" />;
    case "pig":
      return <g><ellipse cx="50" cy="67" rx="8" ry="5.5" fill="#f18fac" /><ellipse cx="47" cy="67" rx="1.5" ry="2" fill="#8a3550" /><ellipse cx="53" cy="67" rx="1.5" ry="2" fill="#8a3550" /><path d="M46 74 Q50 76 54 74" stroke="#7a3b3b" strokeWidth="1.5" fill="none" /></g>;
    case "monkey":
      return <g><ellipse cx="48" cy="65" rx="1.2" ry="1" fill="#5a3a22" /><ellipse cx="52" cy="65" rx="1.2" ry="1" fill="#5a3a22" />{mouth}</g>;
    default: {
      const muzzle = a.species === "fox" || a.species === "wolf" || a.species === "cat" || a.species === "raccoon" ? "#fff6ee" : "#f2dcc4";
      return (
        <g>
          <ellipse cx="50" cy="68" rx="9" ry="6.5" fill={muzzle} opacity=".9" />
          <path d="M47 64 L53 64 L50 67.5 Z" fill="#2b2b33" />
          <path d="M50 67.5 L50 69 M50 69 Q47 72 45 70 M50 69 Q53 72 55 70" stroke="#2b2b33" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          {a.species === "cat" && <path d="M36 66 L26 64 M36 69 L26 70 M64 66 L74 64 M64 69 L74 70" stroke="#555" strokeWidth=".8" />}
        </g>
      );
    }
  }
}

function Tail({ a }: { a: Avatar }) {
  const f = a.skin;
  switch (a.species) {
    case "cat":
      return <path d="M62 112 Q84 112 82 94 Q80 82 88 78" stroke={f} strokeWidth="6" fill="none" strokeLinecap="round" />;
    case "fox":
      return <g><path d="M60 112 Q92 116 90 86 Q86 96 72 100 Z" fill={f} /><path d="M90 86 Q88 94 82 96 Q84 88 90 86 Z" fill="#fff" /></g>;
    case "wolf":
      return <path d="M60 112 Q90 118 88 92 Q84 100 72 102 Z" fill={f} />;
    case "raccoon":
      return <g><path d="M60 112 Q86 116 86 90" stroke={f} strokeWidth="10" fill="none" strokeLinecap="round" />
        <path d="M74 113 L76 107 M82 107 L86 104 M85 98 L90 98" stroke="#2b2b33" strokeWidth="4" strokeLinecap="round" /></g>;
    case "bunny":
      return <circle cx="66" cy="114" r="7" fill="#fff" />;
    case "bear":
      return <circle cx="66" cy="114" r="4.5" fill={f} />;
    case "pig":
      return <path d="M64 112 q6 -2 6 2 q0 4 -4 3 q-3 -1 0 -4 q4 -3 7 1" stroke="#f18fac" strokeWidth="2" fill="none" />;
    case "monkey":
      return <path d="M62 114 Q90 118 86 96 Q84 86 76 90" stroke={f} strokeWidth="4" fill="none" strokeLinecap="round" />;
    default:
      return null;
  }
}

function BackHair({ a }: { a: Avatar }) {
  const c = a.hairColor;
  switch (a.hair) {
    case "long":
      return <path d="M18 50 Q18 18 50 18 Q82 18 82 50 L84 104 Q50 112 16 104 Z" fill={c} />;
    case "bob":
      return <path d="M18 50 Q18 18 50 18 Q82 18 82 50 L82 76 Q50 84 18 76 Z" fill={c} />;
    case "twintails":
      return (
        <g fill={c}>
          <path d="M18 40 Q2 60 8 96 Q14 82 22 70 Z" />
          <path d="M82 40 Q98 60 92 96 Q86 82 78 70 Z" />
          <circle cx="20" cy="38" r="5" fill="#ff6b9d" />
          <circle cx="80" cy="38" r="5" fill="#ff6b9d" />
        </g>
      );
    case "bun":
      return <circle cx="50" cy="20" r="12" fill={c} />;
    default:
      return null;
  }
}

function FrontHair({ a }: { a: Avatar }) {
  const c = a.hairColor;
  switch (a.hair) {
    case "none":
      return a.species === "human" ? null : <path d="M42 26 Q46 32 50 26 Q54 32 58 26 Q54 36 50 33 Q46 36 42 26 Z" fill={a.skin} opacity=".7" />;
    case "spiky":
      return <path d="M20 54 L18 36 L28 40 L28 22 L40 32 L46 14 L54 30 L64 16 L66 34 L78 26 L76 42 L84 40 L80 54 Q72 34 50 34 Q28 34 20 54 Z" fill={c} />;
    case "short":
      return <path d="M20 54 Q18 22 50 22 Q82 22 80 54 Q76 38 64 36 Q58 44 44 40 Q30 38 20 54 Z" fill={c} />;
    case "bob":
      return <path d="M20 58 Q18 22 50 22 Q82 22 80 58 Q74 40 50 40 L46 34 L40 42 Q26 42 20 58 Z" fill={c} />;
    default:
      return <path d="M21 54 Q20 22 50 22 Q80 22 79 54 Q72 36 58 34 L54 42 L48 34 Q30 34 21 54 Z" fill={c} />;
  }
}

function Hat({ a }: { a: Avatar }) {
  const c = a.hatColor;
  switch (a.hat) {
    case "beanie":
      return <g><path d="M20 38 Q20 6 50 6 Q80 6 80 38 Z" fill={c} /><rect x="18" y="32" width="64" height="9" rx="4.5" fill={c} /><rect x="18" y="32" width="64" height="9" rx="4.5" fill="rgba(0,0,0,.18)" /><circle cx="50" cy="5" r="6" fill="#fff" /></g>;
    case "witch":
      return <g><ellipse cx="50" cy="30" rx="38" ry="7" fill={c} /><path d="M30 29 L52 -10 L70 29 Z" fill={c} /><path d="M33 24 L67 24 L68 29 L32 29 Z" fill="#f5d76e" /><text x="58" y="16" fontSize="7" fill="#f5d76e">★</text></g>;
    case "tophat":
      return <g><ellipse cx="50" cy="27" rx="24" ry="5" fill={c} /><rect x="35" y="-4" width="30" height="31" rx="2" fill={c} /><rect x="35" y="19" width="30" height="5" fill="#b0102a" /></g>;
    case "fedora":
      return <g><ellipse cx="50" cy="30" rx="32" ry="6" fill={c} /><path d="M32 30 Q32 6 50 8 Q68 6 68 30 Z" fill={c} /><path d="M44 10 Q50 16 56 10" stroke="rgba(0,0,0,.3)" strokeWidth="2" fill="none" /><rect x="32" y="23" width="36" height="5" fill="rgba(0,0,0,.35)" /></g>;
    case "party":
      return <g><path d="M38 28 L52 -6 L64 26 Z" fill={c} /><path d="M42 18 L60 18 M46 8 L57 8" stroke="#fff" strokeWidth="2.5" /><circle cx="52" cy="-7" r="4" fill="#f1c40f" /></g>;
    case "crown":
      return <g><path d="M33 28 L33 10 L41 20 L50 6 L59 20 L67 10 L67 28 Z" fill="#f1c40f" stroke="#c49a0c" strokeWidth="1" /><circle cx="50" cy="20" r="2.5" fill="#c0392b" /><circle cx="40" cy="24" r="1.8" fill="#2980b9" /><circle cx="60" cy="24" r="1.8" fill="#27ae60" /></g>;
    case "headphones":
      return <g><path d="M20 50 Q20 14 50 14 Q80 14 80 50" stroke={c} strokeWidth="5" fill="none" /><rect x="13" y="44" width="12" height="18" rx="5" fill={c} /><rect x="75" y="44" width="12" height="18" rx="5" fill={c} /></g>;
    case "propeller":
      return <g><path d="M22 36 Q22 12 50 12 Q78 12 78 36 Z" fill="#e74c3c" /><path d="M50 12 Q36 12 30 22 L50 22 Z" fill="#2980b9" /><path d="M50 12 Q64 12 70 22 L50 22 Z" fill="#f1c40f" /><path d="M20 36 L36 38" stroke="#27ae60" strokeWidth="4" strokeLinecap="round" />
        <line x1="50" y1="12" x2="50" y2="2" stroke="#555" strokeWidth="2" /><ellipse cx="50" cy="1" rx="14" ry="2.5" fill={c} /></g>;
    default:
      return null;
  }
}
