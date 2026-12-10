import express, { type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { parse as parseCookie } from "cookie";
import bcrypt from "bcryptjs";
import multer from "multer";
import { syncDemoSets } from "./demoSets.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";
import { audit, db, type Photo, type User } from "./db.js";
import { ALLOWED_IMAGE_TYPES, MAX_UPLOAD_BYTES, PORT, REQUIRE_VERIFICATION, SERVER_NAME, STARTING_POINTS, UPLOAD_DIR } from "./config.js";
import {
  COOKIE,
  applyDailyRefill,
  createSession,
  isAdult,
  loadUser,
  publicUser,
  requireAdmin,
  requireUser,
  userFromToken,
} from "./auth.js";
import { completeVerification, startVerification } from "./verification.js";
import { canGoOnStage, stageCard, stageState, demoPerformers, tierMains, tierSets, verified } from "./stage.js";
import { CHARACTERS } from "./characters.js";
import { GAME_TYPES, STAKES, busy, createRoom, enterRoom, kick, leaveRoom, memberIds, pushChat as roomChat, roomChannel, roomInfo, roomOf, rooms, setupRooms, socketsIn, type GameType, type Room } from "./rooms.js";
import { DIVISIONS, categoriesFor, currentRound, endRound, isDivision, roundResults } from "./voting.js";

export const CONSENT_TEXT =
  "I am the person shown in this photo. I am 18 or older, it was taken when I was 18 or older, " +
  "and I consent to it being displayed to adult members of this site. I can remove it at any time.";

const app = express();
const http = createServer(app);
const io = new Server(http);

app.use(express.json({ limit: "64kb" }));
app.use(cookieParser());
app.use(loadUser);

const ok = (res: Response, body: unknown = { ok: true }) => res.json(body);
const bad = (res: Response, msg: string, code = 400) => res.status(code).json({ error: msg });
const getUser = (id: number) => db.prepare("SELECT * FROM users WHERE id = ?").get(id) as User | undefined;
const getPhoto = (id: number) => db.prepare("SELECT * FROM photos WHERE id = ?").get(id) as Photo | undefined;

/** Refresh what one game shows (or every game): its stage or card table, and who is in it. */
function refreshRoom(room: Room) {
  if (!rooms.has(room.code)) return;
  if (room.type === "stage") io.to(roomChannel(room.code)).emit("stage", stageState(room.code));
  room.table?.broadcast();
  room.grade?.broadcast();
  broadcastPresence(room);
  io.to(roomChannel(room.code)).emit("room", roomInfo(room));
}
function broadcastStage() {
  for (const room of rooms.values()) refreshRoom(room);
}
/** Chat into the game a user is in (null code = every game). */
const pushChat = (code: string | null | undefined, msg: Parameters<typeof roomChat>[1]) => {
  if (code !== undefined) roomChat(code, msg);
};

// ---------- start menu: server card and joining ----------
const serverName = () => SERVER_NAME;
function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === "IPv4" && !n.internal)
    .map((n) => n!.address)
    .sort((a, b) => Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168."))); // home Wi-Fi first, VPNs after
}
function serverCard() {
  const onStage = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE on_stage = 1 AND banned = 0").get() as { n: number }).n;
  return { game: "stage", ok: true, name: serverName(), online: online.size, onStage, games: rooms.size };
}
// Another copy of the game checks this before a player joins this server, so it answers any origin.
// It only gives the server's name and how busy it is: no usernames, no images.
app.get("/api/health", (_req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  ok(res, serverCard());
});
// The start menu on this server shows the addresses friends on the same network can type in.
app.get("/api/server-info", (_req, res) => ok(res, { ...serverCard(), lan: lanAddresses() }));

// ---------- accounts (18+ gate) ----------
app.post("/api/register", (req, res) => {
  const { username, password, dob, ageConfirm, termsConfirm } = req.body ?? {};
  if (typeof username !== "string" || !/^[A-Za-z0-9_]{3,20}$/.test(username))
    return bad(res, "Username must be 3-20 letters, numbers or underscores.");
  if (typeof password !== "string" || password.length < 8) return bad(res, "Password must be at least 8 characters.");
  if (typeof dob !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return bad(res, "Enter your date of birth.");
  if (!isAdult(dob)) return bad(res, "You must be 18 or older to join.", 403);
  if (ageConfirm !== true || termsConfirm !== true) return bad(res, "Please confirm you are 18+ and accept the rules.");
  if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) return bad(res, "That username is taken.");

  const isFirst = !(db.prepare("SELECT 1 FROM users LIMIT 1").get());
  const today = new Date().toISOString().slice(0, 10);
  const info = db
    .prepare(
      "INSERT INTO users (username, pw_hash, dob, age_attested_at, is_admin, points, last_refill) VALUES (?, ?, ?, datetime('now'), ?, ?, ?)",
    )
    .run(username, bcrypt.hashSync(password, 10), dob, isFirst ? 1 : 0, STARTING_POINTS, today);
  const id = Number(info.lastInsertRowid);
  audit(id, "user.register", `user:${id}`, { firstUserIsAdmin: isFirst });
  res.cookie(COOKIE, createSession(id), { httpOnly: true, sameSite: "lax" });
  ok(res, { user: publicUser(getUser(id)!) });
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body ?? {};
  const u = db.prepare("SELECT * FROM users WHERE username = ?").get(String(username ?? "")) as User | undefined;
  if (!u || !bcrypt.compareSync(String(password ?? ""), u.pw_hash)) return bad(res, "Wrong username or password.", 401);
  if (u.banned) return bad(res, "This account is suspended.", 403);
  res.cookie(COOKIE, createSession(u.id), { httpOnly: true, sameSite: "lax" });
  ok(res, { user: publicUser(applyDailyRefill(u)) });
});

app.post("/api/logout", (req, res) => {
  const t = req.cookies?.[COOKIE];
  if (t) db.prepare("DELETE FROM sessions WHERE token = ?").run(t);
  res.clearCookie(COOKIE);
  ok(res);
});

app.get("/api/me", (req, res) => {
  if (!req.user) return ok(res, { user: null });
  ok(res, { user: publicUser(applyDailyRefill(req.user)) });
});

// ---------- performer: verification, uploads, stage ----------
app.post("/api/me/verify", requireUser, async (req, res) => {
  const u = req.user!;
  if (!REQUIRE_VERIFICATION) return bad(res, "Verification is switched off on this server. You can upload straight away.");
  if (u.verify_status === "approved") return bad(res, "You are already verified.");
  if (u.verify_status === "pending") return bad(res, "Your verification is already being reviewed.");
  const { legalName, idConfirm } = req.body ?? {};
  if (typeof legalName !== "string" || legalName.trim().length < 2) return bad(res, "Enter your full legal name.");
  // The date of birth is the one given at sign-up, so nobody has to type it twice.
  if (!isAdult(u.dob)) return bad(res, "Performers must be 18 or older.", 403);
  if (idConfirm !== true) return bad(res, "Please confirm you're 18 or older and can show ID.");
  const result = await startVerification(u.id, legalName.trim(), u.dob);
  // A moderator is the person who does the ID check on this server, so their own request needs no second step.
  if (u.is_admin) {
    completeVerification(u.id, true, u.id);
    return ok(res, { ...result, message: "You moderate this server, so you're verified. Upload your photos below." });
  }
  ok(res, result);
});

app.get("/api/me/photos", requireUser, (req, res) => {
  const rows = db
    .prepare("SELECT id, tier, threshold, status, created_at FROM photos WHERE performer_id = ? AND status != 'removed' AND kind = 'set' ORDER BY tier, pos, id")
    .all(req.user!.id);
  ok(res, { photos: rows });
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

function sniffImage(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf.subarray(0, 4).toString() === "GIF8") return "image/gif";
  return null;
}

app.post("/api/me/photos", requireUser, upload.single("photo"), (req, res) => {
  const u = req.user!;
  if (REQUIRE_VERIFICATION && (u.verify_status === "none" || u.verify_status === "rejected"))
    return bad(res, "Start performer verification before uploading.", 403);
  if (req.body.consent !== "yes") return bad(res, "You must confirm the consent statement for every upload.");
  const tier = Number(req.body.tier);
  const threshold = Number(req.body.threshold);
  if (!Number.isInteger(tier) || tier < 1 || tier > 20) return bad(res, "Tier must be 1-20.");
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 1_000_000) return bad(res, "Threshold must be 0 or more points.");
  if (!req.file) return bad(res, "Choose an image.");
  const mime = sniffImage(req.file.buffer);
  if (!mime || !ALLOWED_IMAGE_TYPES.includes(mime)) return bad(res, "Only JPEG, PNG, WebP or GIF images.");

  const name = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(path.join(UPLOAD_DIR, name), req.file.buffer);
  const info = db
    .prepare(
      "INSERT INTO photos (performer_id, tier, threshold, file, mime, status, consent_text, consent_at, consent_ip, pos) VALUES (?, ?, ?, ?, ?, 'pending', ?, datetime('now'), ?, (SELECT COALESCE(MAX(pos), -1) + 1 FROM photos WHERE performer_id = ? AND tier = ? AND status != 'removed'))",
    )
    .run(u.id, tier, threshold, name, mime, CONSENT_TEXT, req.ip ?? null, u.id, tier);
  audit(u.id, "photo.upload", `photo:${info.lastInsertRowid}`, { tier, threshold });
  // Private servers don't review uploads (the consent statement above still applies, and any photo can be reported).
  // In public mode a verified moderator's own upload doesn't wait either: that would be them approving themselves.
  if (!REQUIRE_VERIFICATION || (u.is_admin && verified(u))) {
    db.prepare("UPDATE photos SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").run(u.is_admin ? u.id : null, info.lastInsertRowid);
    audit(u.id, "photo.approve", `photo:${info.lastInsertRowid}`, { auto: REQUIRE_VERIFICATION ? "moderator" : "private" });
    broadcastStage();
    return ok(res, { id: Number(info.lastInsertRowid), status: "approved" });
  }
  ok(res, { id: Number(info.lastInsertRowid), status: "pending" });
});

// ---------- Report Card (photo grading game) ----------
/** Your own photos you could put up to be graded: your stage set and any you uploaded just for grading. */
app.get("/api/grade/photos", requireUser, (req, res) => {
  const rows = db
    .prepare("SELECT id, kind, status, created_at FROM photos WHERE performer_id = ? AND status IN ('approved', 'pending') ORDER BY kind = 'grade' DESC, id DESC")
    .all(req.user!.id);
  ok(res, { photos: rows });
});
/** Upload a photo of yourself only for grading (it doesn't join your stage set). Same rules as every upload. */
app.post("/api/grade/photo", requireUser, upload.single("photo"), (req, res) => {
  const u = req.user!;
  if (REQUIRE_VERIFICATION && (u.verify_status === "none" || u.verify_status === "rejected"))
    return bad(res, "Start performer verification before uploading.", 403);
  if (req.body.consent !== "yes") return bad(res, "You must confirm the consent statement for every upload.");
  if (!req.file) return bad(res, "Choose an image.");
  const mime = sniffImage(req.file.buffer);
  if (!mime || !ALLOWED_IMAGE_TYPES.includes(mime)) return bad(res, "Only JPEG, PNG, WebP or GIF images.");
  const name = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(path.join(UPLOAD_DIR, name), req.file.buffer);
  const info = db
    .prepare("INSERT INTO photos (performer_id, tier, threshold, file, mime, status, consent_text, consent_at, consent_ip, kind) VALUES (?, 0, 0, ?, ?, 'pending', ?, datetime('now'), ?, 'grade')")
    .run(u.id, name, mime, CONSENT_TEXT, req.ip ?? null);
  const id = Number(info.lastInsertRowid);
  audit(u.id, "photo.upload", `photo:${id}`, { kind: "grade" });
  if (!REQUIRE_VERIFICATION || (u.is_admin && verified(u))) {
    db.prepare("UPDATE photos SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").run(u.is_admin ? u.id : null, id);
    audit(u.id, "photo.approve", `photo:${id}`, { auto: REQUIRE_VERIFICATION ? "moderator" : "private" });
    return ok(res, { id, status: "approved" });
  }
  ok(res, { id, status: "pending" });
});

/** Rearranging a photo set: which tier each photo is in, the order inside a tier, and each tier's unlock threshold. */
// AI-generated demo photo sets: any member can pick one to play the card game with instead of uploading their own.
app.get("/api/demo-sets", requireUser, (_req, res) => {
  syncDemoSets(); // new or changed folders in art-source/demo_sets show up without a restart
  const sets = demoPerformers().flatMap((d) => {
    const s = tierSets(d.id);
    return s.length ? [{ id: d.id, name: d.username, division: d.division, tiers: s.length, cover: s[0][0].id }] : [];
  });
  res.json({ sets });
});
app.put("/api/me/demo-set", requireUser, (req, res) => {
  const id = req.body?.id === null ? null : Number(req.body?.id);
  if (id !== null && !(demoPerformers().some((d) => d.id === id) && tierSets(id).length)) return bad(res, "That isn't a demo photo set.");
  if (id === req.user!.id) return bad(res, "That's already your own set.");
  db.prepare("UPDATE users SET demo_set = ? WHERE id = ?").run(id, req.user!.id);
  res.json({ ok: true });
});

app.put("/api/me/photos/layout", requireUser, (req, res) => {
  const rows = req.body?.photos;
  if (!Array.isArray(rows) || rows.length > 200) return bad(res, "Nothing to save.");
  const mine = new Set((db.prepare("SELECT id FROM photos WHERE performer_id = ? AND status != 'removed'").all(req.user!.id) as { id: number }[]).map((p) => p.id));
  const seen = new Set<number>();
  for (const r of rows) {
    const { id, tier, threshold, pos } = r ?? {};
    if (!mine.has(id) || seen.has(id)) return bad(res, "That isn't one of your photos.", 404);
    seen.add(id);
    if (!Number.isInteger(tier) || tier < 1 || tier > 20) return bad(res, "You can have up to 20 tiers.");
    if (!Number.isInteger(threshold) || threshold < 0 || threshold > 1_000_000) return bad(res, "Thresholds are 0 to 1,000,000 points.");
    if (!Number.isInteger(pos) || pos < 0 || pos > 200) return bad(res, "Bad order.");
  }
  db.transaction(() => {
    for (const r of rows) db.prepare("UPDATE photos SET tier = ?, threshold = ?, pos = ? WHERE id = ?").run(r.tier, r.threshold, r.pos, r.id);
  })();
  audit(req.user!.id, "photo.layout", `user:${req.user!.id}`, { photos: rows.length });
  broadcastStage();
  ok(res);
});

function removePhotoFile(p: Photo) {
  if (p.file) fs.rmSync(path.join(UPLOAD_DIR, p.file), { force: true });
  db.prepare("UPDATE photos SET status = 'removed', file = NULL WHERE id = ?").run(p.id);
}

app.delete("/api/me/photos/:id", requireUser, (req, res) => {
  const p = getPhoto(Number(req.params.id));
  if (!p || p.performer_id !== req.user!.id) return bad(res, "Not found.", 404);
  removePhotoFile(p);
  audit(req.user!.id, "photo.withdraw", `photo:${p.id}`);
  broadcastStage();
  ok(res);
});

// Avatar: whitelist each field so nothing odd ends up in other users' SVG.
const AVATAR_FIELDS: Record<string, RegExp> = {
  skin: /^#[0-9a-f]{6}$/i,
  hairColor: /^#[0-9a-f]{6}$/i,
  eyes: /^#[0-9a-f]{6}$/i,
  outfitColor: /^#[0-9a-f]{6}$/i,
  hair: /^(none|short|long|bob|spiky|twintails|bun)$/,
  outfit: /^(tee|hoodie|sweater|raincoat|dress|gown|suit|tux|leather|latex|punk|witch)$/,
};
const AVATAR_OPTIONAL: Record<string, RegExp> = {
  species: /^(human|cat|fox|bunny|wolf|raccoon|bear|pig|monkey)$/,
  hat: /^(none|beanie|witch|tophat|fedora|party|crown|headphones|propeller)$/,
  hatColor: /^#[0-9a-f]{6}$/i,
};
// Painted avatars built from parts: each part must be one the client was actually shipped (see export_parts.py).
const PARTS: Record<string, Set<string> | undefined> = ((): Record<string, Set<string> | undefined> => {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const m = JSON.parse(fs.readFileSync(path.join(here, "..", "client", "public", "art", "parts", "manifest.json"), "utf8"));
    const set = (k: string) => new Set(Object.keys(m[k] ?? {}));
    return { pHead: set("heads"), pOutfit: set("outfits"), pHair: set("hair"), pHat: set("hats"), pFace: set("face"), pCollar: set("collars"), pTail: set("tails") };
  } catch {
    return {};
  }
})();
app.post("/api/me/avatar", requireUser, (req, res) => {
  const a = req.body ?? {};
  const clean: Record<string, string> = {};
  for (const [k, re] of Object.entries(AVATAR_FIELDS)) {
    if (typeof a[k] !== "string" || !re.test(a[k])) return bad(res, `Invalid avatar ${k}.`);
    clean[k] = a[k];
  }
  for (const [k, re] of Object.entries(AVATAR_OPTIONAL)) {
    if (a[k] == null) continue;
    if (typeof a[k] !== "string" || !re.test(a[k])) return bad(res, `Invalid avatar ${k}.`);
    clean[k] = a[k];
  }
  if (a.char != null) {
    if (typeof a.char !== "string" || !CHARACTERS.has(a.char)) return bad(res, "Unknown character.");
    clean.char = a.char;
  } else if (a.pHead != null || a.pOutfit != null) {
    for (const k of ["pHead", "pOutfit"]) {
      if (typeof a[k] !== "string" || !PARTS[k]?.has(a[k])) return bad(res, "Unknown avatar part.");
      clean[k] = a[k];
    }
    for (const k of ["pHair", "pHat", "pFace", "pCollar", "pTail"]) {
      if (a[k] == null) continue;
      if (typeof a[k] !== "string" || !PARTS[k]?.has(a[k])) return bad(res, "Unknown avatar part.");
      clean[k] = a[k];
    }
    if (a.pHairColor != null) {
      if (typeof a.pHairColor !== "string" || !/^#[0-9a-f]{6}$/i.test(a.pHairColor)) return bad(res, "Invalid avatar hair colour.");
      clean.pHairColor = a.pHairColor;
    }
  }
  db.prepare("UPDATE users SET avatar = ? WHERE id = ?").run(JSON.stringify(clean), req.user!.id);
  broadcastStage();
  ok(res, { user: publicUser(getUser(req.user!.id)!) });
});

app.post("/api/me/stage", requireUser, (req, res) => {
  const u = req.user!;
  const on = req.body?.on === true;
  const room = roomOf(u.id);
  if (on) {
    const why = canGoOnStage(u);
    if (why) return bad(res, why, 403);
    if (!room || room.type !== "stage") return bad(res, "Join or host a Stage show game first, then go on stage there.");
    db.prepare("UPDATE users SET on_stage = 1, show_tips = 0, stage_room = ? WHERE id = ?").run(room.code, u.id);
    pushChat(room.code, { user: u.username, text: `${u.username} is on stage!`, kind: "system" });
  } else {
    db.prepare("UPDATE users SET on_stage = 0, stage_room = NULL WHERE id = ?").run(u.id);
    if (u.stage_room) pushChat(u.stage_room, { user: u.username, text: `${u.username} left the stage.`, kind: "system" });
  }
  broadcastStage();
  ok(res, { user: publicUser(getUser(u.id)!) });
});

// ---------- images (served only to signed-in adults, only unlocked tiers) ----------
/** Is this photo on show to this member right now? Only people in the same hosted game see a photo, and only once that game has unlocked it. */
function onShowTo(viewerId: number, p: Photo): "yes" | "locked" | "no" {
  if (p.status !== "approved") return "no";
  const room = roomOf(viewerId);
  const performer = getUser(p.performer_id);
  if (!room || !performer) return "no";
  if (room.type === "stage") {
    if (!performer.on_stage || performer.stage_room !== room.code) return "no";
    const card = stageCard(performer);
    const idx = tierMains(performer.id).findIndex((x) => x.id === p.id);
    return idx < 0 || idx + 1 > card.tierIndex ? "locked" : "yes";
  }
  return (room.table ?? room.grade)?.showsPhoto(p.id) ? "yes" : "locked";
}

app.get("/api/photos/:id/image", requireUser, (req, res) => {
  const p = getPhoto(Number(req.params.id));
  if (!p || !p.file) return bad(res, "Not found.", 404);
  const viewer = req.user!;
  const isOwner = p.performer_id === viewer.id;
  // The cover (first photo) of an AI-generated demo set is shown to every member in the set picker.
  const demoCover = demoPerformers().some((d) => d.id === p.performer_id) && tierSets(p.performer_id)[0]?.[0].id === p.id;
  if (!isOwner && !viewer.is_admin && !demoCover) {
    const show = onShowTo(viewer.id, p);
    if (show === "no") return bad(res, "Not found.", 404);
    if (show === "locked") return bad(res, "Not unlocked yet.", 403);
  }
  res.setHeader("Content-Type", p.mime);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
  res.sendFile(path.join(UPLOAD_DIR, p.file));
});

// ---------- reporting ----------
const REPORT_REASONS = ["not_me_or_no_consent", "underage", "not_allowed", "other"];
app.post("/api/photos/:id/report", requireUser, (req, res) => {
  const p = getPhoto(Number(req.params.id));
  if (!p || p.status === "removed") return bad(res, "Not found.", 404);
  const { reason, details } = req.body ?? {};
  if (!REPORT_REASONS.includes(reason)) return bad(res, "Pick a reason.");
  const dupe = db
    .prepare("SELECT 1 FROM reports WHERE photo_id = ? AND reporter_id = ? AND status = 'open'")
    .get(p.id, req.user!.id);
  if (!dupe) {
    db.prepare("INSERT INTO reports (photo_id, reporter_id, reason, details) VALUES (?, ?, ?, ?)").run(
      p.id,
      req.user!.id,
      reason,
      typeof details === "string" ? details.slice(0, 1000) : null,
    );
  }
  // Hide immediately until a moderator reviews it.
  if (p.status === "approved") db.prepare("UPDATE photos SET status = 'reported' WHERE id = ?").run(p.id);
  audit(req.user!.id, "photo.report", `photo:${p.id}`, { reason });
  broadcastStage();
  ok(res, { message: "Thanks. The image is hidden until a moderator reviews it." });
});

// ---------- tipping (points only) ----------
app.post("/api/tip", requireUser, (req, res) => {
  const from = applyDailyRefill(req.user!);
  const performerId = Number(req.body?.performerId);
  const amount = Number(req.body?.amount);
  if (!Number.isInteger(amount) || amount < 1 || amount > 10_000) return bad(res, "Tip 1-10,000 points.");
  if (performerId === from.id) return bad(res, "You can't tip yourself.");
  const to = getUser(performerId);
  if (!to || !to.on_stage) return bad(res, "That performer isn't on stage.");
  const room = roomOf(from.id);
  if (!room || to.stage_room !== room.code) return bad(res, "That performer isn't on this game's stage.");
  const before = stageCard(to);
  const tx = db.transaction(() => {
    const r = db.prepare("UPDATE users SET points = points - ? WHERE id = ? AND points >= ?").run(amount, from.id, amount);
    if (r.changes === 0) throw new Error("NOFUNDS");
    db.prepare("UPDATE users SET points = points + ?, show_tips = show_tips + ? WHERE id = ?").run(amount, amount, to.id);
    db.prepare("INSERT INTO tips (from_id, to_id, amount, round_id) VALUES (?, ?, ?, ?)").run(from.id, to.id, amount, currentRound().id);
  });
  try {
    tx();
  } catch (e) {
    if ((e as Error).message === "NOFUNDS") return bad(res, "Not enough points.");
    throw e;
  }
  const after = stageCard(getUser(to.id)!);
  pushChat(room.code, { user: from.username, text: `tipped ${to.username} ${amount} points`, kind: "tip" });
  io.to(roomChannel(room.code)).emit("tipFx", { from: from.username, to: to.id, amount });
  io.to(roomChannel(room.code)).emit("partyBonus", { userId: to.id });
  if (after.tierIndex > before.tierIndex)
    pushChat(room.code, { user: to.username, text: `${to.username} unlocked tier ${after.tierIndex}!`, kind: "system" });
  if (after.maxed && !before.maxed)
    pushChat(room.code, { user: to.username, text: `${to.username} has shown everything. Max tier reached!`, kind: "system" });
  broadcastStage();
  broadcastLeaderboard();
  ok(res, { user: publicUser(getUser(from.id)!) });
});



// ---------- voting & leaderboards ----------
function broadcastLeaderboard() {
  io.emit("leaderboard");
}

app.get("/api/divisions", requireUser, (_req, res) => ok(res, { divisions: DIVISIONS }));

app.post("/api/me/voting", requireUser, (req, res) => {
  const { division, optOut } = req.body ?? {};
  if (division !== null && !isDivision(division)) return bad(res, "Pick a division.");
  const allowed = division ? Object.keys(DIVISIONS[division as keyof typeof DIVISIONS].categories) : [];
  const out = Array.isArray(optOut) ? optOut.filter((c: unknown) => typeof c === "string" && allowed.includes(c)) : [];
  db.prepare("UPDATE users SET division = ?, vote_opt_out = ? WHERE id = ?").run(division, JSON.stringify(out), req.user!.id);
  // Drop this round's votes in categories they've left.
  const kept = categoriesFor({ division, vote_opt_out: JSON.stringify(out) });
  const votes = db.prepare("SELECT division, category FROM votes WHERE round_id = ? AND performer_id = ?").all(currentRound().id, req.user!.id) as { division: string; category: string }[];
  for (const v of votes)
    if (v.division !== division || !kept.includes(v.category))
      db.prepare("DELETE FROM votes WHERE round_id = ? AND performer_id = ? AND division = ? AND category = ?").run(currentRound().id, req.user!.id, v.division, v.category);
  broadcastStage();
  broadcastLeaderboard();
  ok(res, { user: publicUser(getUser(req.user!.id)!) });
});

app.get("/api/votes/mine", requireUser, (req, res) => {
  const rows = db
    .prepare("SELECT division, category, performer_id AS performerId FROM votes WHERE round_id = ? AND voter_id = ?")
    .all(currentRound().id, req.user!.id);
  ok(res, { votes: rows });
});

app.post("/api/vote", requireUser, (req, res) => {
  const voter = req.user!;
  const performerId = Number(req.body?.performerId);
  const category = String(req.body?.category ?? "");
  if (performerId === voter.id) return bad(res, "You can't vote for yourself.");
  const p = getUser(performerId);
  if (!p || !p.on_stage || p.banned) return bad(res, "That performer isn't on stage.");
  if (!categoriesFor(p).includes(category)) return bad(res, "That performer isn't in this category.");
  const round = currentRound().id;
  db.prepare(
    `INSERT INTO votes (round_id, voter_id, division, category, performer_id) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (round_id, voter_id, division, category) DO UPDATE SET performer_id = excluded.performer_id, updated_at = datetime('now')`,
  ).run(round, voter.id, p.division, category, p.id);
  const label = (DIVISIONS as any)[p.division!].categories[category];
  pushChat(roomOf(voter.id)?.code, { user: voter.username, text: `voted ${p.username} for ${label}`, kind: "tip" });
  broadcastLeaderboard();
  ok(res);
});

app.get("/api/leaderboard", requireUser, (_req, res) => {
  const r = currentRound();
  const past = db
    .prepare("SELECT id, started_at, ended_at, results FROM rounds WHERE ended_at IS NOT NULL ORDER BY id DESC LIMIT 10")
    .all() as { id: number; started_at: string; ended_at: string; results: string }[];
  ok(res, {
    current: { id: r.id, startedAt: r.started_at, ...roundResults(r.id) },
    past: past.map((p) => ({ id: p.id, startedAt: p.started_at, endedAt: p.ended_at, ...JSON.parse(p.results) })),
  });
});

app.post("/api/admin/round/end", requireUser, requireAdmin, (req, res) => {
  const out = endRound(req.user!.id);
  db.prepare("UPDATE users SET show_tips = 0").run();
  audit(req.user!.id, "round.end", `round:${out.ended}`);
  const tipWinner = out.results.tips[0];
  pushChat(null, {
    user: "",
    text: `Round ${out.ended} is over!${tipWinner ? ` Most tipped: ${tipWinner.username}.` : ""} Check the Leaderboard for the category winners. Round ${out.next} starts now.`,
    kind: "system",
  });
  broadcastStage();
  broadcastLeaderboard();
  ok(res, out);
});

// ---------- party cards (player suggestions go through moderation) ----------
app.post("/api/cards", requireUser, (req, res) => {
  const { kind, text } = req.body ?? {};
  if (kind !== "prompt" && kind !== "answer" && kind !== "truth") return bad(res, "Pick prompt, answer or truth.");
  if (typeof text !== "string") return bad(res, "Write your card.");
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length < 3 || clean.length > 140) return bad(res, "Cards are 3 to 140 characters.");
  if (kind === "prompt" && !clean.includes("____")) return bad(res, "Prompt cards need a blank: ____");
  const pending = db.prepare("SELECT COUNT(*) AS n FROM custom_cards WHERE author_id = ? AND status = 'pending'").get(req.user!.id) as { n: number };
  if (pending.n >= 20) return bad(res, "You have 20 cards waiting for review already.");
  db.prepare("INSERT INTO custom_cards (author_id, kind, text) VALUES (?, ?, ?)").run(req.user!.id, kind, kind === "truth" && !/^truth:/i.test(clean) ? `TRUTH: ${clean}` : clean);
  ok(res, { message: "Thanks! A moderator will review your card before it joins the deck." });
});

app.post("/api/admin/cards/:id", requireUser, requireAdmin, (req, res) => {
  const approve = req.body?.approve === true;
  const r = db.prepare("UPDATE custom_cards SET status = ?, reviewed_by = ? WHERE id = ? AND status = 'pending'").run(approve ? "approved" : "rejected", req.user!.id, Number(req.params.id));
  if (r.changes === 0) return bad(res, "Nothing to review.", 404);
  audit(req.user!.id, approve ? "card.approve" : "card.reject", `card:${req.params.id}`);
  ok(res);
});

// ---------- moderation ----------
app.get("/api/admin/queue", requireUser, requireAdmin, (_req, res) => {
  const photos = db
    .prepare(
      "SELECT p.id, p.tier, p.threshold, p.status, p.created_at, p.consent_at, u.username, u.id AS performer_id, u.verify_status FROM photos p JOIN users u ON u.id = p.performer_id WHERE p.status = 'pending' ORDER BY p.id",
    )
    .all();
  const verifications = db
    .prepare("SELECT id, username, legal_name, dob, verify_provider, verify_ref FROM users WHERE verify_status = 'pending' ORDER BY id")
    .all();
  const reports = db
    .prepare(
      "SELECT r.id, r.photo_id, r.reason, r.details, r.created_at, p.status AS photo_status, u.username AS performer, ru.username AS reporter FROM reports r JOIN photos p ON p.id = r.photo_id JOIN users u ON u.id = p.performer_id LEFT JOIN users ru ON ru.id = r.reporter_id WHERE r.status = 'open' ORDER BY CASE r.reason WHEN 'underage' THEN 0 WHEN 'not_me_or_no_consent' THEN 1 ELSE 2 END, r.id",
    )
    .all();
  const cards = db
    .prepare("SELECT c.id, c.kind, c.text, u.username FROM custom_cards c LEFT JOIN users u ON u.id = c.author_id WHERE c.status = 'pending' ORDER BY c.id")
    .all();
  if (!REQUIRE_VERIFICATION) for (const p of photos as { verify_status: string }[]) p.verify_status = "approved";
  ok(res, { photos, verifications: REQUIRE_VERIFICATION ? verifications : [], reports, cards, verifyRequired: REQUIRE_VERIFICATION });
});

app.post("/api/admin/photos/:id", requireUser, requireAdmin, (req, res) => {
  const p = getPhoto(Number(req.params.id));
  if (!p) return bad(res, "Not found.", 404);
  const action = req.body?.action;
  if (action === "approve") {
    const performer = getUser(p.performer_id);
    if (!performer || !verified(performer)) return bad(res, "Verify the performer's ID before approving photos.");
    db.prepare("UPDATE photos SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").run(req.user!.id, p.id);
  } else if (action === "reject") {
    db.prepare("UPDATE photos SET status = 'rejected', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").run(req.user!.id, p.id);
  } else if (action === "remove") {
    removePhotoFile(p);
  } else return bad(res, "Unknown action.");
  audit(req.user!.id, `photo.${action}`, `photo:${p.id}`);
  broadcastStage();
  broadcastLeaderboard();
  ok(res);
});

/** How much is waiting for a moderator (the badge on the Moderation tab). */
app.get("/api/admin/count", requireUser, requireAdmin, (_req, res) => {
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  ok(res, {
    count:
      n("SELECT COUNT(*) AS n FROM photos WHERE status = 'pending'") +
      (REQUIRE_VERIFICATION ? n("SELECT COUNT(*) AS n FROM users WHERE verify_status = 'pending'") : 0) +
      n("SELECT COUNT(DISTINCT photo_id) AS n FROM reports WHERE status = 'open'") +
      n("SELECT COUNT(*) AS n FROM custom_cards WHERE status = 'pending'"),
  });
});

/** One click for a friend you've checked: approve the performer and every photo they have waiting. */
app.post("/api/admin/performers/:userId/approve-all", requireUser, requireAdmin, (req, res) => {
  const u = getUser(Number(req.params.userId));
  if (!u || u.banned) return bad(res, "Not found.", 404);
  if (REQUIRE_VERIFICATION && u.verify_status === "pending") completeVerification(u.id, true, req.user!.id);
  else if (!verified(u)) return bad(res, "They haven't asked to be verified.");
  const waiting = db.prepare("SELECT id FROM photos WHERE performer_id = ? AND status = 'pending'").all(u.id) as { id: number }[];
  for (const p of waiting) {
    db.prepare("UPDATE photos SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").run(req.user!.id, p.id);
    audit(req.user!.id, "photo.approve", `photo:${p.id}`);
  }
  broadcastStage();
  ok(res, { approved: waiting.length });
});

app.post("/api/admin/verify/:userId", requireUser, requireAdmin, (req, res) => {
  const u = getUser(Number(req.params.userId));
  if (!u || u.verify_status !== "pending") return bad(res, "Nothing to review.", 404);
  completeVerification(u.id, req.body?.approve === true, req.user!.id);
  broadcastStage();
  ok(res);
});

app.post("/api/admin/reports/:id", requireUser, requireAdmin, (req, res) => {
  const r = db.prepare("SELECT * FROM reports WHERE id = ?").get(Number(req.params.id)) as
    | { id: number; photo_id: number }
    | undefined;
  if (!r) return bad(res, "Not found.", 404);
  const action = req.body?.action;
  const p = getPhoto(r.photo_id);
  if (action === "remove") {
    if (p) removePhotoFile(p);
  } else if (action === "dismiss") {
    if (p?.status === "reported") db.prepare("UPDATE photos SET status = 'approved' WHERE id = ?").run(p.id);
  } else return bad(res, "Unknown action.");
  // Close every open report on the same photo.
  db.prepare("UPDATE reports SET status = 'closed', resolution = ? WHERE photo_id = ? AND status = 'open'").run(action, r.photo_id);
  audit(req.user!.id, `report.${action}`, `photo:${r.photo_id}`);
  broadcastStage();
  ok(res);
});

app.post("/api/admin/users/:id/ban", requireUser, requireAdmin, (req, res) => {
  const u = getUser(Number(req.params.id));
  if (!u || u.is_admin) return bad(res, "Not found.", 404);
  db.prepare("UPDATE users SET banned = 1, on_stage = 0 WHERE id = ?").run(u.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(u.id);
  audit(req.user!.id, "user.ban", `user:${u.id}`);
  broadcastStage();
  ok(res);
});

// ---------- production: serve built client ----------
const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req: Request, res: Response) => res.sendFile(path.join(dist, "index.html")));
}

// ---------- hosted games (like ProjectPhotoGames: host, code, join) ----------
app.post("/api/games", requireUser, (req, res) => {
  const type = req.body?.type as GameType;
  if (!(type in GAME_TYPES)) return bad(res, "Pick a game type.");
  const stake = Number(req.body?.stake ?? 100);
  const room = createRoom(req.user!.id, type, stake);
  // Moderators can fill a Stage show with the demo performers from `npm run seed` (placeholder pictures only).
  if (type === "stage" && req.body?.demo === true && req.user!.is_admin) {
    const demos = db
      .prepare("SELECT * FROM users WHERE verify_status = 'approved' AND banned = 0 AND legal_name LIKE '% (demo)' AND (on_stage = 0 OR stage_room IS NULL)")
      .all() as User[];
    for (const d of demos) if (!canGoOnStage(d) && !busy(d.id)) db.prepare("UPDATE users SET on_stage = 1, show_tips = 0, stage_room = ? WHERE id = ?").run(room.code, d.id);
  }
  ok(res, { game: roomInfo(room), stakes: STAKES });
});
app.get("/api/games/:code", requireUser, (req, res) => {
  const room = rooms.get(String(req.params.code).toUpperCase().trim());
  if (!room) return bad(res, "No game with that code. Check it with the host.", 404);
  if (room.kicked.has(req.user!.id)) return bad(res, "The host removed you from that game.", 403);
  ok(res, { game: roomInfo(room) });
});

// ---------- realtime ----------
const lastChat = new Map<number, number>();
// Everyone connected to this server (the start menu's head count). Counts sockets so multiple tabs work.
const online = new Map<number, number>();
const seatTimers = new Map<number, NodeJS.Timeout>();
/** Who is in one game (the room's audience). */
function broadcastPresence(room?: Room) {
  const targets = room ? [room] : [...rooms.values()];
  for (const r of targets) {
    const ids = memberIds(r.code);
    const rows = ids.length
      ? (db
          .prepare(`SELECT id, username, avatar, on_stage, stage_room FROM users WHERE banned = 0 AND id IN (${ids.map(() => "?").join(",")})`)
          .all(...ids) as { id: number; username: string; avatar: string | null; on_stage: number; stage_room: string | null }[])
      : [];
    io.to(roomChannel(r.code)).emit("presence", rows.map((u) => ({ id: u.id, username: u.username, avatar: u.avatar, onStage: !!u.on_stage && u.stage_room === r.code })));
  }
}
// ---------- who is looking: a performer sees who has one of their photos open full size ----------
const looking = new Map<string, { viewerId: number; photoId: number; performerIds: number[] }>(); // by socket id
function tellPerformer(performerId: number) {
  const byPhoto = new Map<number, { photoId: number; tier: number; viewers: string[] }>();
  for (const [sid, l] of looking) {
    if (!l.performerIds.includes(performerId)) continue;
    const p = getPhoto(l.photoId);
    // Drop anyone whose view is stale: the photo moved on, was taken down, or they left the game.
    if (!p || !io.sockets.sockets.has(sid) || onShowTo(l.viewerId, p) !== "yes") {
      looking.delete(sid);
      continue;
    }
    const name = getUser(l.viewerId)?.username ?? "someone";
    const sets = tierSets(p.performer_id);
    const tier = sets.findIndex((s) => s.some((x) => x.id === p.id)) + 1;
    const row = byPhoto.get(p.id) ?? { photoId: p.id, tier: tier || p.tier, viewers: [] };
    if (!row.viewers.includes(name)) row.viewers.push(name);
    byPhoto.set(p.id, row);
  }
  for (const s of io.sockets.sockets.values()) if (s.data.userId === performerId) s.emit("photo:watchers", [...byPhoto.values()]);
}
io.use((socket, next) => {
  const cookies = parseCookie(socket.handshake.headers.cookie ?? "");
  const u = userFromToken(cookies[COOKIE]);
  if (!u) return next(new Error("unauthorized"));
  socket.data.userId = u.id;
  socket.data.room = null;
  next();
});
setupRooms(io, refreshRoom);
// Private mode has no review queue, so nothing uploaded earlier is left waiting in it.
if (!REQUIRE_VERIFICATION) db.prepare("UPDATE photos SET status = 'approved', reviewed_at = datetime('now') WHERE status = 'pending'").run();
io.on("connection", (socket) => {
  const uid = socket.data.userId as number;
  online.set(uid, (online.get(uid) ?? 0) + 1);
  const room = () => (socket.data.room ? rooms.get(socket.data.room) : undefined);

  /** Send this tab everything about its game. */
  const hello = () => {
    const r = room();
    if (!r) return;
    socket.emit("room", roomInfo(r));
    socket.emit("chatHistory", r.chat);
    if (r.type === "stage") socket.emit("stage", stageState(r.code));
    r.table?.broadcast();
    r.grade?.broadcast();
    broadcastPresence(r);
    tellPerformer(uid);
  };
  socket.on("hello", hello);
  socket.on("party:hello", hello);

  socket.on("room:enter", (code: unknown) => {
    const err = enterRoom(socket, String(code ?? "").toUpperCase().trim());
    if (err) return socket.emit("room:gone", err);
    const t = seatTimers.get(uid);
    if (t) clearTimeout(t), seatTimers.delete(uid);
    for (const s of socketsIn(socket.data.room)) if (s.data.userId === uid) s.emit("room", roomInfo(room()!));
    hello();
  });
  socket.on("room:leave", () => {
    const r = room();
    leaveRoom(uid, "left");
    if (r) refreshRoom(r);
  });
  socket.on("room:kick", (target: unknown) => {
    const r = room();
    if (!r) return;
    const err = kick(r, uid, Number(target));
    if (err) return socket.emit("err", err);
    refreshRoom(r);
  });

  const stopLooking = () => {
    const l = looking.get(socket.id);
    if (!l) return;
    looking.delete(socket.id);
    l.performerIds.forEach(tellPerformer);
  };
  socket.on("photo:view", (id: unknown) => {
    stopLooking();
    const p = getPhoto(Number(id));
    // Only a photo this member is really being shown, and never their own.
    if (!p || onShowTo(uid, p) !== "yes") return;
    // Who to tell: at a card table, the players showing it (it may be a demo set they picked); on a stage, the performer.
    const r = roomOf(uid);
    const t = r?.table ?? r?.grade;
    const who = t ? t.showers(p.id, uid) : p.performer_id === uid ? [] : [p.performer_id];
    if (who.length === 0) return;
    looking.set(socket.id, { viewerId: uid, photoId: p.id, performerIds: who });
    who.forEach(tellPerformer);
  });
  socket.on("photo:unview", stopLooking);

  socket.on("disconnect", () => {
    stopLooking();
    const n = (online.get(uid) ?? 1) - 1;
    if (n <= 0) online.delete(uid);
    else online.set(uid, n);
    const r = room();
    if (!r) return;
    broadcastPresence(r);
    // A reload reconnects within seconds. If they're really gone, give up their card-table seat after a minute.
    if (r.table?.has(uid) && !socketsIn(r.code).some((s) => s.data.userId === uid && s.id !== socket.id)) {
      const old = seatTimers.get(uid);
      if (old) clearTimeout(old);
      seatTimers.set(
        uid,
        setTimeout(() => {
          seatTimers.delete(uid);
          if (!socketsIn(r.code).some((s) => s.data.userId === uid)) r.table?.leave(uid);
        }, 60_000),
      );
    }
  });

  socket.on("chat", (text: unknown) => {
    const r = room();
    const u = getUser(uid);
    if (!r || !u || u.banned || typeof text !== "string") return;
    const clean = text.trim().slice(0, 300);
    if (!clean) return;
    const now = Date.now();
    if (now - (lastChat.get(u.id) ?? 0) < 1000) return;
    lastChat.set(u.id, now);
    pushChat(r.code, { user: u.username, userId: u.id, text: clean, kind: "chat" });
  });

  // ---------- Cards Against Modesty table ----------
  const table = () => room()?.table ?? null;
  const reply = (err: string | null) => err && socket.emit("err", err);
  socket.on("party:join", (opts: { photos?: boolean } | undefined) => reply(table()?.join(uid, opts?.photos === true) ?? null));
  socket.on("party:leave", () => table()?.leave(uid));
  socket.on("party:photos", (on: unknown) => reply(table()?.setPhotos(uid, on === true) ?? null));
  socket.on("party:start", () => {
    const t = table();
    if (t?.has(uid)) reply(t.start());
  });
  socket.on("party:bots", () => {
    const r = room();
    if (!r?.table) return;
    if (r.hostId !== uid) return reply("Only the host can add bots.");
    reply(r.table.addBots(Math.max(0, 3 - r.table.players.length) || 1));
  });
  socket.on("party:submit", (text: unknown) => table()?.submit(uid, text));
  socket.on("party:redraw", () => table()?.redraw(uid));
  socket.on("party:truth", (text: unknown) => reply(table()?.tell(uid, text) ?? null));
  socket.on("party:vote", (sid: unknown) => table()?.vote(uid, sid));
  socket.on("party:decide", (choice: unknown, photoId: unknown) => table()?.decide(uid, choice, photoId));
  socket.on("party:hold", () => table()?.hold(uid));
  // ---------- Report Card ----------
  const grade = () => room()?.grade ?? null;
  socket.on("grade:queue", (o: { photoId?: unknown; division?: unknown; cats?: unknown; consent?: unknown } | undefined) =>
    reply(grade()?.enqueue(uid, o?.photoId, o?.division, o?.cats, o?.consent) ?? null));
  socket.on("grade:unqueue", () => grade()?.unqueue(uid));
  socket.on("grade:next", () => reply(grade()?.next(uid) ?? null));
  socket.on("grade:vote", (grades: unknown) => reply(grade()?.vote(uid, grades) ?? null));
  socket.on("grade:bots", (on: unknown) => reply((on === false ? grade()?.removeBots(uid) : grade()?.addBots(uid)) ?? null));
  socket.on("grade:remove", (id: unknown) => reply(grade()?.removeResult(uid, id) ?? null));

  socket.on("party:end", () => {
    const r = room();
    const u = getUser(uid);
    if (r?.table && (r.hostId === uid || u?.is_admin)) r.table.end();
  });
});

// Anything a route throws (multer's "file too large" above all) comes back as a readable message, not a bare 500.
app.use((err: Error & { code?: string }, _req: Request, res: Response, _next: (e?: unknown) => void) => {
  if (err.code === "LIMIT_FILE_SIZE") return bad(res, `That photo is too big. The limit is ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`, 413);
  if (err.code?.startsWith("LIMIT_")) return bad(res, "Upload one photo at a time.");
  console.error(err);
  bad(res, "Something went wrong on the server. Check the Start Game window for the error.", 500);
});

http.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    console.error(`\n*** Port ${PORT} is already used by another program. Close it, or set a different PORT. ***\n`);
    process.exit(1);
  }
  throw e;
});
syncDemoSets(true);
http.listen(PORT, () => {
  if (!REQUIRE_VERIFICATION) {
    console.log("  Private mode: performer ID verification and photo review are OFF (uploads go live with the consent tick; any photo can be reported).");
    console.log("  Set REQUIRE_VERIFICATION=1 before opening this server to the public.");
  }
  // `npm start` with a built game serves everything from PORT; `npm run dev` serves the page from Vite.
  const pagePort = fs.existsSync(dist) && !process.env.CLIENT_PORT && process.env.npm_lifecycle_event !== "dev" ? PORT : Number(process.env.CLIENT_PORT ?? 5280);
  console.log(`\n  "${serverName()}" is ready. Open http://localhost:${pagePort}`);
  const lan = lanAddresses();
  if (lan.length) console.log(`  Friends on your network join with: ${lan.map((a) => `${a}:${pagePort}`).join("  or  ")}`);
  console.log("");
});
