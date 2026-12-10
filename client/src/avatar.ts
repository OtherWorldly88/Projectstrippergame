export const SPECIES = ["human", "cat", "fox", "bunny", "wolf", "raccoon", "bear", "pig", "monkey"] as const;
export const HAIRS = ["none", "short", "long", "bob", "spiky", "twintails", "bun"] as const;
export const OUTFITS = ["tee", "hoodie", "sweater", "raincoat", "dress", "gown", "suit", "tux", "leather", "latex", "punk", "witch"] as const;
export const HATS = ["none", "beanie", "witch", "tophat", "fedora", "party", "crown", "headphones", "propeller"] as const;

export type Avatar = {
  species: (typeof SPECIES)[number];
  skin: string;
  hair: (typeof HAIRS)[number];
  hairColor: string;
  eyes: string;
  outfit: (typeof OUTFITS)[number];
  outfitColor: string;
  hat: (typeof HATS)[number];
  hatColor: string;
  /** Set when the player picked a painted character instead of building a chibi. */
  char?: string | null;
  /** Set when the player built a painted avatar from parts (see painted.ts). */
  pHead?: string | null;
  pOutfit?: string | null;
  pHair?: string | null;
  pHairColor?: string | null;
  pHat?: string | null;
  pFace?: string | null;
  pCollar?: string | null;
  pTail?: string | null;
};

// Skin tones, then fur colours.
export const SKINS = ["#ffe0cc", "#f6c9a8", "#e0a77f", "#b97a52", "#8a5634", "#5e3a22", "#e07b39", "#c9c9d1", "#8d8d99", "#3d3d48", "#f4f1ea", "#f5a9c0", "#7ac36a"];
export const HAIR_COLORS = ["#2b1d16", "#6b3e1f", "#d9a441", "#f2e2b3", "#c0392b", "#e86fae", "#6c5ce7", "#3fb6c9", "#eeeeee"];
export const EYE_COLORS = ["#3b2a20", "#2e6fd1", "#2f9e5b", "#8e44ad", "#c0392b", "#d4a017"];
export const OUTFIT_COLORS = ["#c2185b", "#b0102a", "#e74c3c", "#f39c12", "#f1c40f", "#27ae60", "#2980b9", "#5b2a86", "#8e44ad", "#1d1d24", "#5a3a22", "#f5f5f5"];
export const HAT_COLORS = ["#1d1d24", "#5b2a86", "#2a4a8a", "#b0102a", "#f1c40f", "#27ae60", "#e86fae", "#f5f5f5"];

const DEFAULTS: Avatar = {
  species: "human", skin: SKINS[1], hair: "short", hairColor: HAIR_COLORS[0], eyes: EYE_COLORS[0],
  outfit: "tee", outfitColor: OUTFIT_COLORS[0], hat: "none", hatColor: HAT_COLORS[0],
};

/** Deterministic default look so everyone has an avatar before customizing. */
export function defaultAvatar(seed: number): Avatar {
  const pick = <T,>(a: readonly T[], k: number) => a[(seed * 7 + k * 13) % a.length];
  const species = pick(SPECIES, 7);
  return {
    species,
    skin: species === "human" ? pick(SKINS.slice(0, 6), 1) : pick(SKINS.slice(6), 1),
    hair: species === "human" ? pick(HAIRS.slice(1), 2) : "none",
    hairColor: pick(HAIR_COLORS, 3),
    eyes: pick(EYE_COLORS, 4),
    outfit: pick(OUTFITS, 5),
    outfitColor: pick(OUTFIT_COLORS, 6),
    hat: seed % 3 === 0 ? pick(HATS.slice(1), 8) : "none",
    hatColor: pick(HAT_COLORS, 9),
  };
}

export function parseAvatar(json: string | null | undefined, seed: number): Avatar {
  try {
    if (json) return { ...DEFAULTS, ...JSON.parse(json) };
  } catch { /* fall through */ }
  return defaultAvatar(seed);
}
