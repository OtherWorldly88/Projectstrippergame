/**
 * One-time script: wires the grade:mode socket handler and standalone route into server/index.ts.
 * Run from the project root: node scripts/wire-grading.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(here, "..", "server", "index.ts");
let text = fs.readFileSync(indexPath, "utf8");

let changed = false;

// 1. Add the import
if (!text.includes("standalone-grade")) {
  text = text.replace(
    'import { DIVISIONS, categoriesFor, currentRound, endRound, isDivision, roundResults } from "./voting.js";',
    'import { DIVISIONS, categoriesFor, currentRound, endRound, isDivision, roundResults } from "./voting.js";\nimport { registerStandaloneRoute } from "./standalone-grade.js";'
  );
  changed = true;
  console.log("Added import");
}

// 2. Register the route
if (!text.includes("registerStandaloneRoute(app, upload)")) {
  const marker = 'ok(res, { id, status: "pending" });\n});\n\n/** Rearranging a photo set';
  const replacement = 'ok(res, { id, status: "pending" });\n});\n\nregisterStandaloneRoute(app, upload);\n\n/** Rearranging a photo set';
  if (text.includes(marker)) {
    text = text.replace(marker, replacement);
    changed = true;
    console.log("Added route registration");
  } else {
    console.log("Could not find exact marker for route registration. Add this line manually after the /api/grade/photo route:");
    console.log("registerStandaloneRoute(app, upload);");
  }
}

// 3. Add the socket handler
if (!text.includes("grade:mode")) {
  const botsLine = 'socket.on("grade:bots", (on: unknown) =>';
  const modeHandler = `socket.on("grade:mode", (mode) => {\n    const room = roomOf(socket.data.room);\n    if (!room?.grade) return;\n    const err = room.grade.setMode(socket.data.userId, mode);\n    if (err) socket.emit("err", err);\n  });\n  ${botsLine}`;
  if (text.includes(botsLine)) {
    text = text.replace(botsLine, modeHandler);
    changed = true;
    console.log("Added grade:mode socket handler");
  } else {
    console.log("Could not find grade:bots line. Add the grade:mode handler manually near the other grade socket events.");
  }
}

if (changed) {
  fs.writeFileSync(indexPath, text);
  console.log("Updated server/index.ts");
} else {
  console.log("No changes needed — already wired.");
}
