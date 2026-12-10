/**
 * AI-generated demo photo sets, picked up automatically from art-source/demo_sets/<Name>/.
 * A folder with t1.jpg, t2.jpg... (plus optional extras like t1_x.jpg) becomes a demo performer:
 * the account is created if it's missing and its set is rebuilt whenever the folder's files change.
 * Nobody has to edit code or run the seed script after making a new set with gen_sets.py.
 * Only demo accounts and the photos made here (consent text "SEED DATA...") are ever touched.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db.js";
import { CHARACTERS } from "./characters.js";
import { DATA_DIR, STARTING_POINTS, UPLOAD_DIR } from "./config.js";

const ART_DIR = path.resolve(process.env.DEMO_SETS_DIR ?? "art-source/demo_sets");
const STATE = path.join(DATA_DIR, "demo_sets.json");
const DEFAULT_THRESHOLDS = [0, 150, 400, 800, 1300, 1900, 2600, 3400];
let lastScan = 0;

type Tier = { main: string; extras: string[] };

function readFolder(dir: string): { tiers: Tier[]; sig: string; division: string | null } | null {
  const files = fs.readdirSync(dir).filter((f) => /^t\d+(_\w+)?\.(jpe?g|png|webp)$/i.test(f)).sort();
  const tiers: Tier[] = [];
  for (let n = 1; ; n++) {
    const main = files.find((f) => new RegExp(`^t${n}\\.`, "i").test(f));
    if (!main) break;
    tiers.push({ main, extras: files.filter((f) => new RegExp(`^t${n}_`, "i").test(f)) });
  }
  if (tiers.length === 0) return null;
  const used = tiers.flatMap((t) => [t.main, ...t.extras]);
  const sig = used.map((f) => { const s = fs.statSync(path.join(dir, f)); return `${f}:${s.size}:${Math.round(s.mtimeMs)}`; }).join("|");
  let division: string | null = null;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(dir, "set.json"), "utf8")).division;
    if (d === "women" || d === "men") division = d;
  } catch { /* no set.json: fine */ }
  return { tiers, sig, division };
}

const mimeOf = (f: string) => (/\.png$/i.test(f) ? "image/png" : /\.webp$/i.test(f) ? "image/webp" : "image/jpeg");

/** Bring the demo performers in line with the folders on disk. Cheap when nothing changed. */
export function syncDemoSets(force = false): string[] {
  const now = Date.now();
  if (!force && now - lastScan < 5000) return [];
  lastScan = now;
  if (!fs.existsSync(ART_DIR)) return [];
  let state: Record<string, string> = {};
  try { state = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { /* first run */ }
  const changed: string[] = [];
  for (const entry of fs.readdirSync(ART_DIR, { withFileTypes: true })) {
    const name = entry.name;
    if (!entry.isDirectory() || !/^[A-Za-z][A-Za-z0-9_]{1,19}$/.test(name)) continue;
    try {
      const set = readFolder(path.join(ART_DIR, name));
      if (!set) continue;
      let u = db.prepare("SELECT id, verify_provider, legal_name, division FROM users WHERE username = ? COLLATE NOCASE").get(name) as
        | { id: number; verify_provider: string | null; legal_name: string | null; division: string | null } | undefined;
      // A real member already has this name: leave them alone.
      if (u && !(u.verify_provider === "seed" && u.legal_name?.endsWith(" (demo)"))) continue;
      const fresh = !u;
      if (!u) {
        const chars = [...CHARACTERS];
        const char = chars[crypto.createHash("md5").update(name).digest()[0] % chars.length];
        const avatar = JSON.stringify({ skin: "#f6c9a8", hair: "short", hairColor: "#2b1d16", eyes: "#3b2a20", outfit: "tee", outfitColor: "#c2185b", char });
        const info = db
          .prepare("INSERT INTO users (username, pw_hash, dob, age_attested_at, is_admin, points, last_refill, verify_status, verify_provider, legal_name, avatar) VALUES (?, ?, '1995-05-05', datetime('now'), 0, ?, ?, 'approved', 'seed', ?, ?)")
          .run(name, bcrypt.hashSync("password123", 10), STARTING_POINTS, new Date().toISOString().slice(0, 10), `${name} (demo)`, avatar);
        u = { id: Number(info.lastInsertRowid), verify_provider: "seed", legal_name: `${name} (demo)`, division: null };
      }
      if (set.division && set.division !== u.division) db.prepare("UPDATE users SET division = ? WHERE id = ?").run(set.division, u.id);
      const have = (db.prepare("SELECT COUNT(*) n FROM photos WHERE performer_id = ? AND consent_text LIKE 'SEED DATA%'").get(u.id) as { n: number }).n;
      if (!fresh && state[name] === set.sig && have > 0) continue;
      // Rebuild the set, keeping any unlock points the tiers already had.
      const old = db.prepare("SELECT id, file, tier, threshold FROM photos WHERE performer_id = ? AND consent_text LIKE 'SEED DATA%' ORDER BY tier, pos, id").all(u.id) as
        { id: number; file: string | null; tier: number; threshold: number }[];
      const kept = [...new Set(old.map((o) => o.tier))].map((t) => old.find((o) => o.tier === t)!.threshold);
      for (const o of old) {
        if (o.file) fs.rmSync(path.join(UPLOAD_DIR, o.file), { force: true });
        db.prepare("DELETE FROM photos WHERE id = ?").run(o.id);
      }
      set.tiers.forEach((t, i) => {
        const threshold = kept[i] ?? DEFAULT_THRESHOLDS[i] ?? DEFAULT_THRESHOLDS[DEFAULT_THRESHOLDS.length - 1] + (i - DEFAULT_THRESHOLDS.length + 1) * 900;
        [t.main, ...t.extras].forEach((f, pos) => {
          const file = crypto.randomBytes(16).toString("hex");
          fs.copyFileSync(path.join(ART_DIR, name, f), path.join(UPLOAD_DIR, file));
          db.prepare("INSERT INTO photos (performer_id, tier, threshold, pos, file, mime, status, consent_text, consent_at) VALUES (?, ?, ?, ?, ?, ?, 'approved', 'SEED DATA: AI-generated demo image, no real person.', datetime('now'))")
            .run(u!.id, i + 1, threshold, pos, file, mimeOf(f));
        });
      });
      state[name] = set.sig;
      changed.push(name);
    } catch (e) {
      console.error(`Demo set "${name}" could not be loaded:`, (e as Error).message);
    }
  }
  if (changed.length) {
    fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
    console.log(`  Demo photo sets loaded from art-source/demo_sets: ${changed.join(", ")}`);
  }
  return changed;
}
