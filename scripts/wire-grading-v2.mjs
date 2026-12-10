/**
 * More robust one-time script.
 * Run from project root: node scripts/wire-grading-v2.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(here, "..", "server", "index.ts");
let text = fs.readFileSync(indexPath, "utf8");
let changed = false;

// 1. Import
if (!text.includes("standalone-grade")) {
  const importLine = 'import { registerStandaloneRoute } from "./standalone-grade.js";';
  // Insert after the last import
  const lastImport = text.lastIndexOf("from \"./voting.js\";");
  if (lastImport > -1) {
    const insertAt = text.indexOf("\n", lastImport) + 1;
    text = text.slice(0, insertAt) + importLine + "\n" + text.slice(insertAt);
    changed = true;
    console.log("Added import");
  }
}

// 2. Route registration — look for the grade photo route ending
if (!text.includes("registerStandaloneRoute(app, upload)")) {
  const needle = 'ok(res, { id, status: "pending" });';
  const idx = text.indexOf(needle);
  if (idx > -1) {
    // Find the closing }); after it
    const closeIdx = text.indexOf("});", idx);
    if (closeIdx > -1) {
      const insertAt = closeIdx + 3;
      text = text.slice(0, insertAt) + "\n\nregisterStandaloneRoute(app, upload);\n" + text.slice(insertAt);
      changed = true;
      console.log("Added route registration");
    }
  }
}

// 3. Socket handler — look for any grade: socket.on
if (!text.includes("grade:mode")) {
  const pattern = /socket\.on\("grade:[^"]+"/;
  const match = text.match(pattern);
  if (match && match.index !== undefined) {
    const handler = `socket.on("grade:mode", (mode) => {\n    const room = roomOf(socket.data.room);\n    if (!room?.grade) return;\n    const err = room.grade.setMode(socket.data.userId, mode);\n    if (err) socket.emit("err", err);\n  });\n  `;
    text = text.slice(0, match.index) + handler + text.slice(match.index);
    changed = true;
    console.log("Added grade:mode handler");
  }
}

if (changed) {
  fs.writeFileSync(indexPath, text);
  console.log("Done. Restart the server.");
} else {
  console.log("Already wired or could not find insertion points.");
}
