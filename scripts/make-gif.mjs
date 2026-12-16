// Makes docs/demo.gif from a REAL run of the CLI against fixtures/gilt-members.
// Nothing is typed by hand: the terminal frames replay the CLI's own output, then show its card.
// Run: npm run demo:gif   (needs the dev dependencies gifenc and pngjs)
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import gifenc from 'gifenc';
import { serveFixture } from '../fixtures/serve.mjs';

const { GIFEncoder, quantize, applyPalette } = gifenc;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 960;
const H = 540;

const site = await serveFixture('gilt-members', { port: 4792 });
const out = path.join(root, 'test-output', 'demo');
const { stdout } = await promisify(execFile)(process.execPath, [path.join(root, 'bin/ungilt.mjs'), site.url, '--name', 'Stillwater', '--out', out], { env: { ...process.env, NO_COLOR: '1' }, maxBuffer: 1e7 });
await site.close();

// Keep the lines that fit a short clip.
const all = stdout.split('\n');
const lines = all.filter((l, i) => !/^\s{5}\S/.test(l) || false).filter((l) => !/Report |JSON |Card /.test(l));
const prompt = `$ npx ungilt ${site.url} --name Stillwater`;
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const color = (l) => {
  let h = esc(l);
  h = h.replace(/(\bgilt\b|█+)/g, '<b class="g">$1</b>').replace(/(░+)/g, '<span class="d">$1</span>');
  if (/^\s+·/.test(l)) h = `<span class="d">${h}</span>`;
  return h;
};
const term = (shown, typed) => `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;width:${W}px;height:${H}px;background:#1f2327;font:15px/1.45 Consolas,"Cascadia Mono",Menlo,monospace;color:#e4e0d8;overflow:hidden}
  .bar{height:30px;background:#2c3136;display:flex;align-items:center;gap:8px;padding:0 14px}.bar i{width:11px;height:11px;border-radius:50%;background:#4a5057;display:block}
  pre{margin:0;padding:14px 20px;white-space:pre;font:inherit}.g{color:#e2b84f;font-weight:normal}.d{color:#7d848b}.p{color:#9fc7a8}
</style></head><body><div class="bar"><i></i><i></i><i></i></div><pre><span class="p">${esc(typed)}</span>\n${shown.map(color).join('\n')}</pre></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
const frames = [];
async function snap(html, delay) {
  await page.setContent(html);
  const png = PNG.sync.read(await page.screenshot());
  frames.push({ data: png.data, delay });
}
for (let i = 4; i <= prompt.length; i += 4) await snap(term([], prompt.slice(0, i)), 60);
await snap(term([], prompt), 500);
const visible = lines.slice(0, 40);
let shown = [];
for (const l of visible) {
  shown.push(l);
  const keep = shown.slice(-21);
  await snap(term(keep, prompt), /Opening|Reading|Checking/.test(l) ? 220 : 90);
}
await snap(term(shown.slice(-21), prompt), 1800);
await page.screenshot({ path: path.join(out, 'last-terminal-frame.png') });
// Then the card the run wrote.
const card = fs.readFileSync(path.join(out, 'card.png')).toString('base64');
await page.setContent(`<body style="margin:0;background:#1f2327"><img src="data:image/png;base64,${card}" width="${W}" height="${H}"></body>`);
const png = PNG.sync.read(await page.screenshot());
frames.push({ data: png.data, delay: 3500 });
await browser.close();

const gif = GIFEncoder();
for (const f of frames) {
  const palette = quantize(f.data, 128);
  gif.writeFrame(applyPalette(f.data, palette), W, H, { palette, delay: f.delay });
}
gif.finish();
fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/demo.gif'), gif.bytes());
fs.copyFileSync(path.join(out, 'card.png'), path.join(root, 'docs/card-gilt.png'));
console.log(`docs/demo.gif: ${frames.length} frames, ${(gif.bytes().length / 1024).toFixed(0)} KB`);
