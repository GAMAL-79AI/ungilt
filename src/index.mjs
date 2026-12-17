import fs from 'node:fs';
import path from 'node:path';
import { audit, VERSION } from './audit.mjs';
import { toMarkdown } from './report/markdown.mjs';
import { renderCard, cardHtml } from './report/card.mjs';
import { CHECKS, GRADES, POINTS, grade } from './grade.mjs';

export { audit, toMarkdown, renderCard, cardHtml, CHECKS, GRADES, POINTS, grade, VERSION };

// Check a site and write report.md, report.json, card.png and shots/ into opts.out.
export async function ungilt(url, opts = {}) {
  const { report, outDir } = await audit(url, opts);
  // Keep only the screenshots a finding points to.
  const used = new Set([...report.findings.map((f) => f.shot), report.notGraded?.shot].filter(Boolean));
  const shotDir = path.join(outDir, 'shots');
  for (const f of fs.readdirSync(shotDir)) if (!used.has(`shots/${f}`)) fs.rmSync(path.join(shotDir, f));
  const files = {
    markdown: path.join(outDir, 'report.md'),
    json: path.join(outDir, 'report.json'),
    card: path.join(outDir, 'card.png'),
    shots: shotDir,
  };
  fs.writeFileSync(files.json, JSON.stringify(report, null, 2));
  fs.writeFileSync(files.markdown, toMarkdown(report));
  if (opts.card !== false) await renderCard(report, files.card);
  return { report, files };
}
