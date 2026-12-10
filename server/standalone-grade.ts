/**
 * Standalone automatic grading route.
 * Call registerStandaloneRoute(app, upload) from index.ts after the other grade routes.
 */
import path from "path";
import fs from "fs";
import { autoScore, fineLetter, GRADE_TITLES, GRADE_DIVISIONS } from "./grading.js";

export function registerStandaloneRoute(app: any, upload: any) {
  app.post("/api/grade/standalone", upload.single("photo"), async (req: any, res: any) => {
    if (req.body.consent !== "yes") return res.status(400).json({ error: "Consent required" });
    const division = req.body.division === "men" ? "men" : "women";
    const file = req.file;
    if (!file) return res.status(400).json({ error: "No photo" });

    const id = Date.now().toString(36);
    const outDir = path.join(process.cwd(), "public", "standalone");
    fs.mkdirSync(outDir, { recursive: true });
    const stampedPath = path.join(outDir, `${id}.jpg`);
    fs.writeFileSync(stampedPath, file.buffer);

    const cats = Object.keys(GRADE_DIVISIONS[division].categories);
    const scores = autoScore(division, cats);
    const grades = cats.map((key) => ({
      key,
      label: GRADE_DIVISIONS[division].categories[key as keyof typeof GRADE_DIVISIONS[typeof division]["categories"]],
      letter: scores[key],
    }));

    const points = { A: 4, B: 3, C: 2, D: 1, F: 0 };
    const avgs = grades.map((g) => points[g.letter as keyof typeof points] ?? 2);
    const overallAvg = avgs.reduce((a, b) => a + b, 0) / avgs.length;
    const overall = fineLetter(overallAvg);
    const title = GRADE_TITLES[overall];

    res.json({
      overall,
      title,
      grades,
      photoUrl: `/standalone/${id}.jpg`,
    });
  });
}
