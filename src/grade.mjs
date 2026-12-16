// Score and grade. Plain, so anyone can check the math.

export const CHECKS = [
  { id: 'paywall', label: 'Paywall leaks', weight: 20 },
  { id: 'codetext', label: 'Leaked code text', weight: 10 },
  { id: 'controls', label: 'Dead controls', weight: 15 },
  { id: 'console', label: 'Console errors', weight: 10 },
  { id: 'phone', label: 'Phone fit', weight: 12 },
  { id: 'install', label: 'Installable', weight: 8 },
  { id: 'secrets', label: 'Exposed secrets', weight: 15 },
  { id: 'basics', label: 'Basics', weight: 10 },
];

export const POINTS = { critical: 100, high: 25, medium: 10, low: 4 };
const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low'];

// Karats are parts of gold out of 24. A score of 75 is 18 parts in 24: 18k.
// 22k is the jeweler's grade between solid gold and 18k, so a 92 isn't dropped to 18k.
export const GRADES = [
  { grade: '24k', minKarats: 23 },
  { grade: '22k', minKarats: 22 },
  { grade: '18k', minKarats: 18 },
  { grade: '14k', minKarats: 14 },
  { grade: '9k', minKarats: 9 },
  { grade: 'gilt', minKarats: 0 },
];

export function grade(findings) {
  const checks = CHECKS.map((c) => {
    const mine = findings.filter((f) => f.check === c.id);
    const lost = mine.reduce((s, f) => s + POINTS[f.severity], 0);
    return { ...c, score: Math.max(0, 100 - lost), findings: mine.length };
  });
  const score = Math.round(checks.reduce((s, c) => s + (c.score * c.weight) / 100, 0));
  const karats = Math.round(((score * 24) / 100) * 10) / 10;
  let g = GRADES.find((x) => karats >= x.minKarats).grade;
  const blockers = findings.filter((f) => f.severity === 'critical' && (f.check === 'paywall' || f.check === 'secrets'));
  let cappedBy = null;
  if (blockers.length && g !== 'gilt') {
    cappedBy = blockers.some((b) => b.check === 'paywall') ? 'a paywall leak' : 'an exposed secret';
    g = 'gilt';
  }
  const sorted = [...findings].sort((a, b) => impact(b) - impact(a) || SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  // One fix per check first, so the top three cover different problems; then fill up to three.
  const picked = [];
  const used = new Set();
  for (const f of sorted) {
    if (picked.length === 3) break;
    if (used.has(f.check)) continue;
    used.add(f.check);
    picked.push(f);
  }
  for (const f of sorted) {
    if (picked.length === 3) break;
    if (!picked.includes(f)) picked.push(f);
  }
  picked.sort((a, b) => sorted.indexOf(a) - sorted.indexOf(b));
  const topFixes = picked.map((f) => ({ check: f.check, label: CHECKS.find((c) => c.id === f.check).label, title: f.title, fix: f.fix, severity: f.severity }));
  return {
    grade: g,
    score,
    karats,
    cappedBy,
    checks,
    counts: Object.fromEntries(SEVERITY_ORDER.map((s) => [s, findings.filter((f) => f.severity === s).length])),
    topFixes,
    findings: sorted.map((f, i) => ({ id: i + 1, ...f })),
  };
}

function impact(f) {
  const weight = CHECKS.find((c) => c.id === f.check)?.weight || 1;
  return POINTS[f.severity] * weight;
}
