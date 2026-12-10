import { db, type Photo, type User } from "./db.js";
import { categoriesFor } from "./voting.js";
import { REQUIRE_VERIFICATION } from "./config.js";

/** Has this member passed the performer ID check? Always yes while verification is switched off (private servers). */
export const verified = (u: User) => !REQUIRE_VERIFICATION || u.verify_status === "approved";

/**
 * Tier logic (shared for the whole room): a performer's tips for the current show
 * add up, and every approved photo whose threshold is <= that total is unlocked.
 * The card shows the highest unlocked tier. The lowest tier is always shown.
 */
export function approvedPhotos(performerId: number): Photo[] {
  return db
    .prepare("SELECT * FROM photos WHERE performer_id = ? AND status = 'approved' AND kind = 'set' ORDER BY tier ASC, pos ASC, id ASC")
    .all(performerId) as Photo[];
}

/**
 * Approved photos grouped by tier number, lowest tier first. The first photo of a tier is the
 * one a tier shows. Any others with the same tier number are "extras": the card game can show
 * them without moving up a tier. The stage show only uses the first photo of each tier.
 */
/** The AI-generated demo performers made by `npm run seed`: any player may borrow one of their sets at the card table. */
export function demoPerformers(): User[] {
  return db.prepare("SELECT * FROM users WHERE verify_provider = 'seed' AND legal_name LIKE '% (demo)' AND banned = 0 ORDER BY id").all() as User[];
}
/** Whose photos a player shows at the card table: a demo set if they picked one, otherwise their own. */
export function tableSetOwner(u: User): number {
  return u.demo_set && demoPerformers().some((d) => d.id === u.demo_set) && tierSets(u.demo_set).length ? u.demo_set : u.id;
}
export function tierSets(performerId: number): Photo[][] {
  const sets: Photo[][] = [];
  for (const ph of approvedPhotos(performerId)) {
    const last = sets[sets.length - 1];
    if (last && last[0].tier === ph.tier) last.push(ph);
    else sets.push([ph]);
  }
  return sets;
}
export const tierMains = (performerId: number) => tierSets(performerId).map((s) => s[0]);

export function stageCard(p: User) {
  const photos = tierMains(p.id);
  let idx = 0;
  photos.forEach((ph, i) => {
    if (ph.threshold <= p.show_tips) idx = i;
  });
  const current = photos[idx];
  const next = photos[idx + 1];
  return {
    performerId: p.id,
    username: p.username,
    tips: p.show_tips,
    tierIndex: idx + 1,
    tierCount: photos.length,
    photoId: current?.id ?? null,
    nextThreshold: next?.threshold ?? null,
    prevThreshold: current?.threshold ?? 0,
    maxed: photos.length > 0 && !next,
    division: p.division,
    categories: categoriesFor(p),
    avatar: p.avatar,
  };
}

export function canGoOnStage(u: User): string | null {
  if (!verified(u)) return "You need to pass ID and age verification first.";
  if (approvedPhotos(u.id).length === 0) return "You need at least one approved photo.";
  return null;
}

/** The performers on one hosted game's stage. */
export function stageState(code: string) {
  const performers = db.prepare("SELECT * FROM users WHERE on_stage = 1 AND banned = 0 AND stage_room = ? ORDER BY id").all(code) as User[];
  return performers
    .map((p) => {
      // Safety net: drop anyone who no longer qualifies.
      if (canGoOnStage(p)) {
        db.prepare("UPDATE users SET on_stage = 0, stage_room = NULL WHERE id = ?").run(p.id);
        return null;
      }
      return stageCard(p);
    })
    .filter(Boolean);
}
