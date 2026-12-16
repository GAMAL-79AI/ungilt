import { lineCol } from '../util.mjs';

// A paid flag next to long prose, in a script, an API answer or the page source.
const FLAG = /["']?\b(is_?premium|premium|is_?paid|paid_?only|paid|is_?locked|locked|members?_?only|membersOnly|requires_?(?:subscription|membership|payment|plan)|requiresSubscription|subscribers?_?only|is_?pro|pro_?only|is_?gated|gated|tier|plan|access_?level|access|visibility)\b["']?\s*[:=]\s*(?:true\b|!0\b|1\b(?![\d.])|["'](?:premium|paid|pro|members?|members_only|subscribers?|locked|vip|plus|gold)["'])/gi;
const STRING = /(["'`])((?:\\.|(?!\1)[^\\\n]){160,}?)\1/g;
const WINDOW = 700;

export function isProse(s) {
  const t = s.replace(/\\n|\\t|\\"/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length < 160) return false;
  const words = t.split(' ');
  if (words.length < 25) return false;
  const letters = (t.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  if (letters / t.length < 0.7) return false;
  if (!/[.!?]/.test(t)) return false;
  // code-like text: many braces, semicolons, or => is not prose
  if ((t.match(/[{};=<>]/g) || []).length > t.length / 40) return false;
  return true;
}

export function clean(s) {
  return s.replace(/\\n|\\t|\\"/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function scanPaidContent(text, source) {
  const out = [];
  const seen = new Set();
  FLAG.lastIndex = 0;
  let m;
  while ((m = FLAG.exec(text))) {
    const from = Math.max(0, m.index - WINDOW);
    const to = Math.min(text.length, m.index + WINDOW);
    const chunk = text.slice(from, to);
    STRING.lastIndex = 0;
    let s;
    while ((s = STRING.exec(chunk))) {
      if (!isProse(s[2])) continue;
      const prose = clean(s[2]);
      const key = prose.slice(0, 60).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const { line, col } = lineCol(text, from + s.index);
      out.push({
        flag: m[0].replace(/\s+/g, ' ').slice(0, 40),
        prose,
        chars: prose.length,
        where: `${source} (line ${line}, column ${col})`,
      });
    }
  }
  return out;
}
