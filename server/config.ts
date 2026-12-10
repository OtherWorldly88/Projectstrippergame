import path from "node:path";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
export const DB_FILE = path.join(DATA_DIR, "game.db");
export const PORT = Number(process.env.PORT ?? 3417);
/** Shown on the start menu and to players joining from another computer. */
export const SERVER_NAME = (process.env.SERVER_NAME ?? "").trim().slice(0, 40) || "The Velvet Burrow";

/**
 * Public mode: performer ID verification AND moderator review of every upload. OFF by default,
 * because this is a private game between friends: uploads go live as soon as the uploader ticks
 * the consent statement. Set REQUIRE_VERIFICATION=1 before opening a server to the public, so
 * nobody's photos can be used until a moderator has checked their ID and age and approved each photo.
 */
export const REQUIRE_VERIFICATION = ["1", "true", "yes", "on"].includes((process.env.REQUIRE_VERIFICATION ?? "").toLowerCase());

export const MIN_AGE = 18;
export const STARTING_POINTS = 1000;
export const DAILY_REFILL = 500;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
