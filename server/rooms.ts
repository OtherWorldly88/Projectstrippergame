/**
 * Hosted games, like ProjectPhotoGames: someone hosts, the server hands out a 4-letter code,
 * and friends join with it. Each game has a type the host picks:
 *   - "stage": the tipping show (performers on stage, tips unlock tiers).
 *   - "strip": Cards Against Modesty, the fill-the-blank card game (see party.ts).
 *   - "grade": Report Card, players grade each other's photos and the game stamps them (see grading.ts).
 * Accounts, verification, moderation and voting stay server-wide; who is in the room,
 * the chat, the stage and the card table belong to one game.
 * Games live in memory only: a server restart ends them.
 */
import crypto from "node:crypto";
import type { Server, Socket } from "socket.io";
import { audit, db } from "./db.js";
import { StripTable } from "./party.js";
import { GradeTable } from "./grading.js";

export type GameType = "stage" | "strip" | "grade";
export type ChatMsg = { id: string; user: string; userId?: number; text: string; kind: "chat" | "tip" | "system"; at: number };

export const GAME_TYPES: Record<GameType, string> = { stage: "Stage show", strip: "Cards Against Modesty", grade: "Report Card" };
export const STAKES = [50, 100, 250, 500];
const EMPTY_GAME_MS = 10 * 60_000;

export type Room = {
  code: string;
  type: GameType;
  hostId: number;
  createdAt: number;
  chat: ChatMsg[];
  kicked: Set<number>;
  emptySince: number | null;
  table: StripTable | null;
  grade: GradeTable | null;
};

export const rooms = new Map<string, Room>();
/** Which game each user is in (all their tabs follow it). */
const userRoom = new Map<number, string>();

let io: Server;
let onClose: (room: Room) => void = () => {};

export const roomChannel = (code: string) => `game:${code}`;
export const roomOf = (userId: number) => {
  const code = userRoom.get(userId);
  return code ? rooms.get(code) : undefined;
};

/** Is this account already playing somewhere (in a game, or seated as a bot at any table)? */
export const busy = (userId: number) => !!roomOf(userId) || [...rooms.values()].some((r) => r.table?.has(userId));

function newCode() {
  // No I or O, so codes can't be misread as 1 or 0.
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  for (;;) {
    const c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join("");
    if (!rooms.has(c)) return c;
  }
}

export function socketsIn(code: string): Socket[] {
  return [...io.sockets.sockets.values()].filter((s) => s.data.room === code);
}
export function memberIds(code: string): number[] {
  return [...new Set(socketsIn(code).map((s) => s.data.userId as number))];
}

const nameOf = (id: number) => (db.prepare("SELECT username FROM users WHERE id = ?").get(id) as { username: string } | undefined)?.username ?? "?";

export function roomInfo(room: Room) {
  return {
    code: room.code,
    type: room.type,
    typeLabel: GAME_TYPES[room.type],
    hostId: room.hostId,
    hostName: nameOf(room.hostId),
    stake: room.table?.stake ?? null,
  };
}

export function pushChat(code: string | null, msg: Omit<ChatMsg, "id" | "at">) {
  const targets = code ? [rooms.get(code)].filter(Boolean) as Room[] : [...rooms.values()];
  for (const room of targets) {
    const m: ChatMsg = { ...msg, id: crypto.randomUUID(), at: Date.now() };
    room.chat.push(m);
    if (room.chat.length > 100) room.chat.shift();
    io.to(roomChannel(room.code)).emit("chat", m);
  }
}

export function createRoom(hostId: number, type: GameType, stake: number): Room {
  const room: Room = {
    code: newCode(),
    type,
    hostId,
    createdAt: Date.now(),
    chat: [],
    kicked: new Set(),
    emptySince: Date.now(),
    table: null,
    grade: null,
  };
  if (type === "strip") room.table = new StripTable(room.code, STAKES.includes(stake) ? stake : 100, io);
  if (type === "grade")
    room.grade = new GradeTable(room.code, io, () => memberIds(room.code), () => room.hostId, (text) => pushChat(room.code, { user: "", text, kind: "system" }));
  rooms.set(room.code, room);
  audit(hostId, "game.host", `game:${room.code}`, { type });
  return room;
}

/** Put a socket (and so its user) into a game. Returns an error message, or null. */
export function enterRoom(socket: Socket, code: string): string | null {
  const uid = socket.data.userId as number;
  const room = rooms.get(code);
  if (!room) return "That game has ended, or the code is wrong.";
  if (room.kicked.has(uid)) return "The host removed you from that game.";
  const prev = userRoom.get(uid);
  if (prev && prev !== code) leaveRoom(uid, "moved");
  userRoom.set(uid, code);
  for (const s of io.sockets.sockets.values()) {
    if (s.data.userId !== uid) continue;
    if (s.data.room && s.data.room !== code) s.leave(roomChannel(s.data.room));
    // Every tab of this user follows them into the game.
    s.data.room = code;
    s.join(roomChannel(code));
  }
  room.emptySince = null;
  if (!prev || prev !== code) pushChat(code, { user: "", text: `${nameOf(uid)} joined the game.`, kind: "system" });
  return null;
}

/** The user leaves their game: every tab goes back to the menu. */
export function leaveRoom(uid: number, why: "left" | "moved" | "kicked" | "closed" = "left") {
  const code = userRoom.get(uid);
  if (!code) return;
  userRoom.delete(uid);
  const room = rooms.get(code);
  for (const s of io.sockets.sockets.values()) {
    if (s.data.userId !== uid || s.data.room !== code) continue;
    s.leave(roomChannel(code));
    s.data.room = null;
    if (why !== "moved") s.emit("room:gone", why === "kicked" ? "The host removed you from the game." : why === "closed" ? "The game has ended." : null);
  }
  if (!room) return;
  // Leaving the game takes you off its stage and away from its table.
  db.prepare("UPDATE users SET on_stage = 0, stage_room = NULL WHERE id = ? AND stage_room = ?").run(uid, code);
  room.table?.leave(uid);
  room.grade?.leave(uid);
  if (why !== "closed") pushChat(code, { user: "", text: `${nameOf(uid)} left the game.`, kind: "system" });
  if (room.hostId === uid) {
    const next = memberIds(code)[0];
    if (next) {
      room.hostId = next;
      pushChat(code, { user: "", text: `${nameOf(next)} is the host now.`, kind: "system" });
    }
  }
  if (memberIds(code).length === 0) room.emptySince = Date.now();
  onClose(room); // let the server refresh what the room shows
}

export function kick(room: Room, byId: number, uid: number): string | null {
  if (room.hostId !== byId) return "Only the host can remove players.";
  if (uid === byId) return "You can't remove yourself.";
  room.kicked.add(uid);
  audit(byId, "game.kick", `user:${uid}`, { game: room.code });
  leaveRoom(uid, "kicked");
  return null;
}

export function closeRoom(room: Room) {
  for (const uid of [...userRoom.entries()].filter(([, c]) => c === room.code).map(([u]) => u)) leaveRoom(uid, "closed");
  db.prepare("UPDATE users SET on_stage = 0, stage_room = NULL WHERE stage_room = ?").run(room.code);
  room.table?.destroy();
  room.grade?.destroy();
  rooms.delete(room.code);
}

export function setupRooms(server: Server, refresh: (room: Room) => void) {
  io = server;
  onClose = refresh;
  // Games only live in memory, so nobody can still be on a stage from before a restart.
  db.prepare("UPDATE users SET on_stage = 0, stage_room = NULL").run();
  setInterval(() => {
    for (const room of rooms.values()) {
      if (memberIds(room.code).length > 0) room.emptySince = null;
      else if (room.emptySince === null) room.emptySince = Date.now();
      else if (Date.now() - room.emptySince > EMPTY_GAME_MS) closeRoom(room);
    }
  }, 30_000).unref();
}
