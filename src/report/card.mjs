// The share card: 1200×675, drawn as HTML and photographed by the same headless Chromium.
// Idea: a jeweler's touchstone. Gold rubbed on black stone leaves a streak; each check is a streak,
// as long as its score. The grade is a hallmark punched into the corner.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const METAL = {
  '24k': { hi: '#f6dc8a', mid: '#e2b84f', lo: '#a9802c' },
  '22k': { hi: '#f3d785', mid: '#dbb04c', lo: '#a27b2b' },
  '18k': { hi: '#efd07e', mid: '#d4a748', lo: '#9a742a' },
  '14k': { hi: '#e3c38a', mid: '#c49a57', lo: '#8c6a37' },
  '9k': { hi: '#d4bc95', mid: '#aa8c62', lo: '#77603f' },
  gilt: { hi: '#c9b9a0', mid: '#8f816c', lo: '#5d5446' },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cut = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1).trimEnd() + '…' : String(s));

export function cardHtml(report, shotDataUrl = null) {
  if (report.notGraded) return notGradedHtml(report, shotDataUrl);
  const m = METAL[report.grade] || METAL.gilt;
  const isGilt = report.grade === 'gilt';
  const streaks = report.checks
    .map((c, i) => {
      const w = Math.max(2, c.score);
      const bad = c.score < 60;
      const tone = c.score >= 90 ? 'solid' : bad ? 'weak' : 'mixed';
      return `<div class="row">
        <span class="label">${esc(c.label)}</span>
        <span class="track"><span class="streak ${tone}" style="width:${w}%;filter:url(#rough${i % 3})"></span></span>
        <span class="num${bad ? ' low' : ''}">${c.score}</span>
      </div>`;
    })
    .join('');
  const fixes = report.topFixes.length
    ? report.topFixes.map((f, i) => `<li><span class="i">${i + 1}</span><span>${esc(cut(f.title, 58))}</span></li>`).join('')
    : '<li class="clean">Nothing to fix. Every check passed.</li>';
  const verdict = isGilt
    ? report.cappedBy
      ? `Gold on top, ${esc(report.cappedBy)} underneath.`
      : 'A thin gold layer over unfinished work.'
    : report.grade === '24k'
      ? 'Solid gold, all the way through.'
      : `${report.karats} parts gold in 24.`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1200px; height: 675px; }
  body { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #e9e4da; background: #2a2e33; position: relative; overflow: hidden; }
  .stone { position: absolute; inset: 0; background: radial-gradient(120% 90% at 70% 40%, #363b41 0%, #2a2e33 55%, #22262a 100%); }
  .grain { position: absolute; inset: 0; opacity: .5; }
  .left { position: absolute; left: 64px; top: 58px; bottom: 54px; width: 420px; display: flex; flex-direction: column; }
  .mark { width: 300px; height: 176px; border-radius: 26px 26px 26px 26px / 40px 40px 40px 40px; display: grid; place-items: center;
    background: linear-gradient(160deg, ${m.hi}, ${m.mid} 48%, ${m.lo});
    box-shadow: inset 0 3px 0 rgba(255,255,255,.35), inset 0 -6px 14px rgba(0,0,0,.35), 0 18px 40px rgba(0,0,0,.45); }
  .mark span { font-family: Georgia, "Times New Roman", serif; font-size: ${isGilt ? 112 : 128}px; line-height: 1; letter-spacing: -2px; color: ${m.lo};
    text-shadow: 0 2px 0 rgba(255,255,255,.35), 0 -2px 1px rgba(0,0,0,.35); ${isGilt ? 'font-style: italic;' : ''} }
  .name { margin-top: 34px; font-family: Georgia, "Times New Roman", serif; font-size: 40px; line-height: 1.1; color: #f4efe6; overflow-wrap: anywhere; }
  .verdict { margin-top: 12px; font-size: 22px; line-height: 1.35; color: #c9c2b5; }
  .score { margin-top: 8px; font-size: 18px; color: #9da3a8; }
  .by { margin-top: auto; font-size: 17px; color: #9da3a8; }
  .by b { color: #e9e4da; font-weight: 600; }
  .right { position: absolute; left: 548px; right: 60px; top: 58px; }
  .row { display: grid; grid-template-columns: 176px 1fr 44px; align-items: center; height: 38px; }
  .label { font-size: 19px; color: #d7d1c6; }
  .track { position: relative; height: 16px; margin-right: 18px; }
  .streak { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; background: linear-gradient(180deg, ${m.hi}, ${m.mid} 55%, ${m.lo}); opacity: .95; }
  .streak.solid { background: linear-gradient(180deg, #f6dc8a, #e2b84f 55%, #a9802c); }
  .streak.mixed { background: linear-gradient(180deg, #d9c08c, #b4935a 55%, #7e6338); }
  .streak.weak { background: linear-gradient(180deg, #a8846a, #7d5f4a 60%, #5a4436); }
  .num { text-align: right; font-size: 19px; font-variant-numeric: tabular-nums; color: #e9e4da; }
  .num.low { color: #e59a86; }
  h2 { margin-top: 30px; font-family: Georgia, "Times New Roman", serif; font-weight: normal; font-size: 26px; color: #f4efe6; }
  ol { list-style: none; margin-top: 12px; display: grid; gap: 10px; }
  li { display: grid; grid-template-columns: 30px 1fr; align-items: baseline; font-size: 20px; line-height: 1.3; color: #e9e4da; }
  li .i { font-family: Georgia, serif; color: ${m.mid}; font-size: 22px; }
  li.clean { display: block; color: #c9c2b5; }
</style></head><body>
<div class="stone"></div>
<svg class="grain" width="1200" height="675" aria-hidden="true">
  <filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .07 0"/></filter>
  <rect width="1200" height="675" filter="url(#n)"/>
  <filter id="rough0"><feTurbulence type="fractalNoise" baseFrequency=".02 .5" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>
  <filter id="rough1"><feTurbulence type="fractalNoise" baseFrequency=".03 .6" numOctaves="2" seed="11"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>
  <filter id="rough2"><feTurbulence type="fractalNoise" baseFrequency=".025 .45" numOctaves="2" seed="19"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>
</svg>
<div class="left">
  <div class="mark"><span>${esc(report.grade)}</span></div>
  <div class="name">${esc(cut(report.name, 40))}</div>
  <div class="verdict">${verdict}</div>
  <div class="score">Score ${report.score} of 100${report.coverage ? ` · ${esc(report.coverage.warning ? 'first screen only' : report.coverage.said)}` : ''}</div>
  <div class="by">Checked with <b>Ungilt</b> · by 79 Elements</div>
</div>
<div class="right">
  ${streaks}
  <h2>${report.topFixes.length ? 'Fix first' : 'All clear'}</h2>
  <ol>${fixes}</ol>
</div>
</body></html>`;
}

export async function renderCard(report, outPath) {
  let shot = null;
  if (report.notGraded?.shot) {
    try {
      shot = 'data:image/png;base64,' + fs.readFileSync(path.join(path.dirname(outPath), report.notGraded.shot)).toString('base64');
    } catch {}
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 1 });
    await page.setContent(cardHtml(report, shot), { waitUntil: 'load' });
    await page.screenshot({ path: outPath, type: 'png' });
  } finally {
    await browser.close();
  }
  return outPath;
}

// No grade: an empty hallmark, never a karat. The right side shows what the page really showed.
function notGradedHtml(report, shot) {
  const ng = report.notGraded;
  const fails = (ng.failed || []).slice(0, 3).map((f) => `<li>${esc(cut(f, 60))}</li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1200px; height: 675px; }
  body { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #e9e4da; background: #2a2e33; position: relative; overflow: hidden; }
  .stone { position: absolute; inset: 0; background: radial-gradient(120% 90% at 70% 40%, #363b41 0%, #2a2e33 55%, #22262a 100%); }
  .left { position: absolute; left: 64px; top: 58px; bottom: 54px; width: 560px; display: flex; flex-direction: column; }
  .mark { width: 300px; height: 176px; border-radius: 26px 26px 26px 26px / 40px 40px 40px 40px; display: grid; place-items: center;
    border: 3px dashed #6d7378; color: #8d9398; }
  .mark span { font-family: Georgia, "Times New Roman", serif; font-size: 46px; line-height: 1.05; text-align: center; }
  .name { margin-top: 34px; font-family: Georgia, "Times New Roman", serif; font-size: 40px; line-height: 1.1; color: #f4efe6; overflow-wrap: anywhere; }
  .verdict { margin-top: 12px; font-size: 26px; line-height: 1.3; color: #e6c27a; }
  .why { margin-top: 10px; font-size: 18px; line-height: 1.4; color: #b5b0a6; max-width: 520px; }
  ul { margin-top: 14px; list-style: none; font-family: Consolas, "Courier New", monospace; font-size: 14px; color: #9da3a8; }
  li { margin-top: 4px; }
  .by { margin-top: auto; font-size: 17px; color: #9da3a8; }
  .by b { color: #e9e4da; font-weight: 600; }
  .phone { position: absolute; right: 96px; top: 46px; width: 292px; height: 583px; border-radius: 30px; padding: 10px; background: #15181b;
    box-shadow: 0 20px 50px rgba(0,0,0,.5); }
  .phone img, .phone .none { width: 100%; height: 100%; border-radius: 22px; object-fit: cover; object-position: top; display: block; background: #3a3f45; }
  </style></head><body><div class="stone"></div>
  <div class="left">
    <div class="mark"><span>Not<br>graded</span></div>
    <div class="name">${esc(cut(report.name, 40))}</div>
    <div class="verdict">${esc(ng.kind === 'unreachable' ? 'Couldn’t load from here.' : 'Never finished loading.')}</div>
    <div class="why">${esc(ng.kind === 'unreachable' ? 'Requests failed or were stopped on this side, so there was nothing fair to grade.' : 'After a reload and more than a minute of waiting, the page showed no app.')}</div>
    ${fails ? `<ul>${fails}</ul>` : ''}
    <div class="by">Checked with <b>Ungilt</b> · by 79 Elements</div>
  </div>
  <div class="phone">${shot ? `<img src="${shot}" alt="">` : '<div class="none"></div>'}</div>
  </body></html>`;
}
