import type { NextFunction, Request, Response } from "express";
import crypto from "node:crypto";
import { db, type User } from "./db.js";
import { DAILY_REFILL, MIN_AGE, REQUIRE_VERIFICATION } from "./config.js";

export const COOKIE = "sid";

export function ageFromDob(dob: string, now = new Date()): number {
  const d = new Date(dob + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return -1;
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age--;
  return age;
}

export function isAdult(dob: string) {
  return ageFromDob(dob) >= MIN_AGE;
}

export function createSession(userId: number) {
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions (token, user_id) VALUES (?, ?)").run(token, userId);
  return token;
}

export function userFromToken(token: string | undefined): User | null {
  if (!token) return null;
  const u = db
    .prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?")
    .get(token) as User | undefined;
  if (!u || u.banned) return null;
  return u;
}

/** Points-only economy: a free daily top-up. No real money anywhere. */
export function applyDailyRefill(user: User): User {
  const today = new Date().toISOString().slice(0, 10);
  if (user.last_refill !== today) {
    db.prepare("UPDATE users SET points = points + ?, last_refill = ? WHERE id = ?").run(
      user.last_refill ? DAILY_REFILL : 0,
      today,
      user.id,
    );
    return db.prepare("SELECT * FROM users WHERE id = ?").get(user.id) as User;
  }
  return user;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export function loadUser(req: Request, _res: Response, next: NextFunction) {
  const u = userFromToken(req.cookies?.[COOKIE]);
  if (u) req.user = u;
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Please log in." });
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.is_admin) return res.status(403).json({ error: "Moderators only." });
  next();
}

export function publicUser(u: User) {
  return {
    id: u.id,
    username: u.username,
    isAdmin: !!u.is_admin,
    points: u.points,
    verifyStatus: REQUIRE_VERIFICATION ? u.verify_status : "approved",
    verifyRequired: REQUIRE_VERIFICATION,
    onStage: !!u.on_stage,
    division: u.division,
    voteOptOut: JSON.parse(u.vote_opt_out || "[]") as string[],
    avatar: u.avatar,
    demoSet: u.demo_set,
  };
}
