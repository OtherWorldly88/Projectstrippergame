/**
 * Seeds a demo world. No real photos: the demo performers get the AI-generated demo art from
 * art-source/demo_sets/ when it exists, and generated placeholder cards otherwise.
 *   npm run seed            -> seed an empty database (on an existing one it only rebuilds the
 *                              demo performers' own photo sets and leaves everything else alone)
 *   npm run seed -- --reset -> wipe data/ first
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const reset = process.argv.includes("--reset");
const DATA = path.resolve(process.env.DATA_DIR ?? "data");
if (reset) fs.rmSync(DATA, { recursive: true, force: true });

const { db } = await import("../server/db.js");
const { UPLOAD_DIR, STARTING_POINTS } = await import("../server/config.js");
const CONSENT_TEXT = "SEED DATA: placeholder image, no real person.";
const bcrypt = (await import("bcryptjs")).default;

// name, placeholder hue, tip threshold per tier, voting division, painted avatar
const performers: [string, number, number[], string, string][] = [
  ["Ruby", 340, [0, 100, 300, 600, 1000], "women", "glam_fox"],
  ["Jade", 150, [0, 200, 500, 900], "women", "glam_cat"],
  ["Sky", 210, [0, 150, 400], "men", "suit_man"],
  ["Opal", 280, [0, 150, 400, 800], "women", "glam_pig"],
  ["Coral", 45, [0, 150, 400, 800], "women", "glam_owl"],
  ["Ivy", 320, [0, 150, 400, 800], "women", "glam_raccoon"],
  ["Bruno", 0, [0, 150, 400, 800], "men", "boss_gorilla"],
  ["Dante", 20, [0, 150, 400, 800], "men", "tux"],
  ["Finn", 120, [0, 150, 400, 800], "men", "bear"],
];
const ART_DIR = path.resolve("art-source/demo_sets");

/**
 * (Re)build one demo performer's photo set. It uses the AI-generated demo art in art-source/demo_sets/<Name>/
 * (t1.jpg, t1_x.jpg for a tier's extra...) when it's there, and generated placeholder cards otherwise.
 * Only ever touches photos this script made (consent text starts with "SEED DATA").
 */
function buildSet(performerId: number, name: string, thresholds: number[], hue: number) {
  const old = db.prepare("SELECT id, file FROM photos WHERE performer_id = ? AND consent_text LIKE 'SEED DATA%'").all(performerId) as { id: number; file: string | null }[];
  for (const o of old) {
    if (o.file) fs.rmSync(path.join(UPLOAD_DIR, o.file), { force: true });
    db.prepare("DELETE FROM photos WHERE id = ?").run(o.id);
  }
  let art = 0;
  thresholds.forEach((threshold, i) => {
    const tier = i + 1;
    for (const extra of [false, true]) {
      const src = path.join(ART_DIR, name, `t${tier}${extra ? "_x" : ""}.jpg`);
      const file = crypto.randomBytes(16).toString("hex");
      let mime = "image/svg+xml";
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(UPLOAD_DIR, file));
        mime = "image/jpeg";
        art++;
      } else if (!extra || tier <= 2) fs.writeFileSync(path.join(UPLOAD_DIR, file), placeholderSvg(name, tier, thresholds.length, hue, extra));
      else continue; // placeholders only get extras on the first two tiers
      db.prepare(
        "INSERT INTO photos (performer_id, tier, threshold, file, mime, status, consent_text, consent_at) VALUES (?, ?, ?, ?, ?, 'approved', ?, datetime('now'))",
      ).run(performerId, tier, threshold, file, mime, mime === "image/jpeg" ? "SEED DATA: AI-generated demo image, no real person." : CONSENT_TEXT);
    }
  });
  return art;
}

const today = new Date().toISOString().slice(0, 10);
const painted = (char: string) =>
  JSON.stringify({ skin: "#f6c9a8", hair: "short", hairColor: "#2b1d16", eyes: "#3b2a20", outfit: "tee", outfitColor: "#c2185b", char });

if (db.prepare("SELECT 1 FROM users LIMIT 1").get()) {
  // Demo performers added to this script since the database was made: create them, unless the name is already taken.
  for (const [name, , , division, char] of performers) {
    if (db.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE").get(name)) continue;
    const id = user(name, { performer: true });
    db.prepare("UPDATE users SET division = ?, avatar = ? WHERE id = ?").run(division, painted(char), id);
    console.log(`Added demo performer ${name}.`);
  }
  // Never touch real accounts: only the seeded demo performers and the photos this script made for them.
  const demos = db.prepare("SELECT id, username FROM users WHERE verify_provider = 'seed' AND legal_name LIKE '% (demo)'").all() as { id: number; username: string }[];
  let n = 0;
  for (const d of demos) {
    const row = performers.find((p) => p[0] === d.username);
    if (!row) continue;
    const art = buildSet(d.id, d.username, row[2], row[1]);
    console.log(`Rebuilt ${d.username}'s demo photo set (${art ? `${art} AI-generated demo images` : "placeholders"}).`);
    n++;
  }
  if (!n) console.log("Database already has users. Run `npm run seed -- --reset` to start over.");
  process.exit(0);
}

function user(username: string, opts: { admin?: boolean; performer?: boolean } = {}) {
  const info = db
    .prepare(
      "INSERT INTO users (username, pw_hash, dob, age_attested_at, is_admin, points, last_refill, verify_status, verify_provider, legal_name) VALUES (?, ?, '1995-05-05', datetime('now'), ?, ?, ?, ?, ?, ?)",
    )
    .run(
      username,
      bcrypt.hashSync("password123", 10),
      opts.admin ? 1 : 0,
      STARTING_POINTS,
      today,
      opts.performer ? "approved" : "none",
      opts.performer ? "seed" : null,
      opts.performer ? `${username} (demo)` : null,
    );
  return Number(info.lastInsertRowid);
}

function placeholderSvg(name: string, tier: number, total: number, hue: number, extra = false) {
  // An abstract placeholder silhouette; the colour just gets deeper per tier.
  const light = 70 - tier * 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480" viewBox="0 0 360 480">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="hsl(${hue},60%,${light + 15}%)"/><stop offset="1" stop-color="hsl(${hue},70%,${light - 10}%)"/>
  </linearGradient></defs>
  <rect width="360" height="480" fill="url(#g)"/>
  <circle cx="180" cy="130" r="48" fill="rgba(0,0,0,.35)"/>
  <path d="M100 420 Q110 230 180 200 Q250 230 260 420 Z" fill="rgba(0,0,0,.35)"/>
  <text x="180" y="40" font-family="sans-serif" font-size="22" fill="#fff" text-anchor="middle">${name}</text>
  <text x="180" y="455" font-family="sans-serif" font-size="26" font-weight="bold" fill="#fff" text-anchor="middle">PLACEHOLDER · Tier ${tier}/${total}</text>${extra ? `
  <text x="180" y="250" font-family="sans-serif" font-size="30" font-weight="bold" fill="#fff" text-anchor="middle" transform="rotate(-12 180 250)">EXTRA</text>` : ""}
</svg>`;
}

user("admin", { admin: true });
const viewerId = user("viewer");
db.prepare("UPDATE users SET avatar = ? WHERE id = ?").run(painted("party_cat"), viewerId);
for (const [name, hue, thresholds, division, char] of performers) {
  const id = user(name, { performer: true });
  db.prepare("UPDATE users SET division = ?, avatar = ? WHERE id = ?").run(division, painted(char), id);
  buildSet(id, name, thresholds, hue);
  db.prepare("UPDATE users SET on_stage = 1 WHERE id = ?").run(id);
}
console.log("Seeded. Log in as admin / password123 (moderator) or viewer / password123.");
console.log("Demo performers (Ruby, Jade, Sky, Opal, Coral, Ivy, Bruno, Dante, Finn; password123) can be put on a Stage show by a moderator, or join Cards Against Modesty tables as bots.");
