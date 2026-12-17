const SEV = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };

const md = (s) => String(s ?? '').replace(/\|/g, '\\|');

export function toMarkdown(r) {
  const L = [];
  L.push(`# Ungilt report: ${r.name}`);
  L.push('');
  if (r.notGraded) {
    const ng = r.notGraded;
    L.push(`**Not graded: ${ng.title.toLowerCase()}.**`);
    L.push('');
    L.push(ng.detail);
    L.push('');
    L.push(`Checked ${r.url} on ${r.checkedAt.slice(0, 10)} in ${r.seconds} seconds.`);
    if (ng.failed.length) {
      L.push('');
      L.push('## Requests that failed or were stopped');
      L.push('');
      for (const f of ng.failed) L.push(`- \`${md(f)}\``);
    }
    if (ng.shot) {
      L.push('');
      L.push(`![What the page showed](${ng.shot})`);
    }
    L.push('');
    L.push('![Ungilt card](card.png)');
    if (r.notes.length) {
      L.push('');
      L.push('## Notes');
      L.push('');
      for (const n of r.notes) L.push(`- ${n}`);
    }
    L.push('');
    L.push(`---\nChecked with Ungilt ${r.tool.version}, free and open source, by [79 Elements](https://79elements.com).`);
    return L.join('\n') + '\n';
  }
  L.push(`**Grade: ${r.grade}** · score ${r.score} of 100 · ${r.karats} karats`);
  if (r.cappedBy) L.push(`\nThe grade is capped at **gilt** because of ${r.cappedBy}. Fix that first; nothing else matters while it is open.`);
  L.push('');
  L.push(`Checked ${r.url} on ${r.checkedAt.slice(0, 10)} in ${r.seconds} seconds: ${r.stats.pages} page(s), ${r.stats.clicks} taps, ${r.stats.linkChecks} link checks, ${r.stats.filesRead} files read.`);
  if (r.coverage?.warning) L.push(`\n> **Only part of the app was checked.** ${r.coverage.warning}`);
  L.push('');
  L.push('![Ungilt card](card.png)');
  L.push('');
  L.push('## Scores');
  L.push('');
  L.push('| Check | Score | Weight | Findings |');
  L.push('|---|---:|---:|---:|');
  for (const c of r.checks) L.push(`| ${c.label} | ${c.score} | ${c.weight}% | ${c.findings} |`);
  L.push('');
  L.push('## Fix these first');
  L.push('');
  if (!r.topFixes.length) L.push('Nothing to fix. Every check passed.');
  r.topFixes.forEach((f, i) => {
    L.push(`${i + 1}. **${f.title}** (${f.label}). ${f.fix}`);
  });
  L.push('');
  L.push('## Every finding');
  L.push('');
  if (!r.findings.length) L.push('None.');
  for (const c of r.checks) {
    const list = r.findings.filter((f) => f.check === c.id);
    if (!list.length) continue;
    L.push(`### ${c.label}`);
    L.push('');
    for (const f of list) {
      L.push(`**${f.id}. ${f.title}** · ${SEV[f.severity]}`);
      L.push('');
      if (f.detail) L.push(f.detail);
      L.push('');
      L.push(`- Page: ${f.page}${f.alsoOn?.length ? ` (also on ${f.alsoOn.length} more)` : ''}`);
      L.push(`- Where: \`${md(f.where)}\``);
      if (f.fix) L.push(`- Fix: ${f.fix}`);
      if (f.shot) L.push(`- Screenshot: [${f.shot}](${f.shot})`);
      L.push('');
    }
  }
  L.push('## What Ungilt did');
  L.push('');
  L.push('Pages opened (phone 390×844, then computer 1280×800):');
  L.push('');
  for (const p of r.pages) L.push(`- ${p.url} → ${p.status || 'no answer'}${p.clicks ? `, ${p.clicks} taps` : ''}${p.note ? ` (${p.note})` : ''}`);
  L.push('');
  if (r.skipped.length) {
    L.push('Not tapped on purpose (Ungilt never pays, posts, sends or deletes):');
    L.push('');
    for (const s of r.skipped) L.push(`- “${md(s.text || s.sel)}”: ${s.reason}`);
    L.push('');
  }
  if (r.stats.blockedWrites) L.push(`Stopped ${r.stats.blockedWrites} request(s) that would have changed data (POST, PUT, PATCH or DELETE).\n`);
  if (r.stats.externalHosts.length) L.push(`Links to other sites were not followed: ${r.stats.externalHosts.join(', ')}.\n`);
  for (const n of r.notes) L.push(`- ${n}`);
  L.push('');
  L.push('## How the grade works');
  L.push('');
  L.push('Each check starts at 100 and loses points per finding: critical 100, high 25, medium 10, low 4. The score is the weighted average. Karats are the score in 24ths, like gold: 24k needs 23 karats (96), 22k needs 22 (92), 18k needs 18 (75), 14k needs 14 (59), 9k needs 9 (38); below that is gilt. A paywall leak or an exposed secret makes it gilt, whatever else is right.');
  L.push('');
  L.push(`---\nChecked with Ungilt ${r.tool.version}, free and open source, by [79 Elements](https://79elements.com).`);
  return L.join('\n') + '\n';
}
