import { db, type User } from "./db.js";

/**
 * Category voting. Performers pick a division and can opt out of any category.
 * Each viewer gets one vote per category per division per round, and can change it.
 * Tips and votes are counted per round; a moderator ends a round to lock in winners.
 */
export const DIVISIONS = {
  women: {
    label: "Women",
    categories: { boobs: "Best boobs", butt: "Best butt", face: "Best face", body: "Best body", pussy: "Best pussy" },
  },
  men: {
    label: "Men",
    categories: { chest: "Best chest", butt: "Best butt", face: "Best face", body: "Best body", dick: "Best dick" },
  },
} as const;
export type Division = keyof typeof DIVISIONS;

export function isDivision(d: unknown): d is Division {
  return typeof d === "string" && d in DIVISIONS;
}

export function categoriesFor(u: Pick<User, "division" | "vote_opt_out">): string[] {
  if (!isDivision(u.division)) return [];
  const out: string[] = JSON.parse(u.vote_opt_out || "[]");
  return Object.keys(DIVISIONS[u.division].categories).filter((c) => !out.includes(c));
}

export function currentRound(): { id: number; started_at: string } {
  let r = db.prepare("SELECT id, started_at FROM rounds WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1").get() as
    | { id: number; started_at: string }
    | undefined;
  if (!r) {
    const info = db.prepare("INSERT INTO rounds DEFAULT VALUES").run();
    r = db.prepare("SELECT id, started_at FROM rounds WHERE id = ?").get(info.lastInsertRowid) as { id: number; started_at: string };
  }
  return r;
}

type Standing = { performerId: number; username: string; count: number };

export function roundResults(roundId: number) {
  const tips = db
    .prepare(
      "SELECT t.to_id AS performerId, u.username, SUM(t.amount) AS count FROM tips t JOIN users u ON u.id = t.to_id WHERE t.round_id = ? AND u.banned = 0 GROUP BY t.to_id ORDER BY count DESC, MIN(t.id) LIMIT 10",
    )
    .all(roundId) as Standing[];
  const votes = db
    .prepare(
      "SELECT v.division, v.category, v.performer_id AS performerId, u.username, COUNT(*) AS count, MIN(v.updated_at) AS first FROM votes v JOIN users u ON u.id = v.performer_id WHERE v.round_id = ? AND u.banned = 0 GROUP BY v.division, v.category, v.performer_id ORDER BY count DESC, first",
    )
    .all(roundId) as (Standing & { division: Division; category: string })[];

  const categories = (Object.keys(DIVISIONS) as Division[]).map((d) => ({
    division: d,
    label: DIVISIONS[d].label,
    categories: Object.entries(DIVISIONS[d].categories).map(([key, label]) => ({
      key,
      label,
      standings: votes.filter((v) => v.division === d && v.category === key).slice(0, 5)
        .map(({ performerId, username, count }) => ({ performerId, username, count })),
    })),
  }));
  return { tips, categories };
}

export function endRound(actorId: number) {
  const r = currentRound();
  const results = roundResults(r.id);
  db.prepare("UPDATE rounds SET ended_at = datetime('now'), ended_by = ?, results = ? WHERE id = ?").run(
    actorId,
    JSON.stringify(results),
    r.id,
  );
  return { ended: r.id, results, next: currentRound().id };
}
