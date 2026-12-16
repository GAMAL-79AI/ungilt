// Draws the fixture icons and social image with the same headless Chromium. Run once: node fixtures/make-assets.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));

const icon = (bg, fg, letter, size) => `<html><body style="margin:0"><div style="width:${size}px;height:${size}px;background:${bg};display:grid;place-items:center;font:bold ${Math.round(size * 0.55)}px Georgia,serif;color:${fg}">${letter}</div></body></html>`;

const jobs = [
  ['golden/icon-192.png', icon('#3b2a1a', '#fbf6ee', 'S', 192), 192, 192],
  ['golden/icon-512.png', icon('#3b2a1a', '#fbf6ee', 'S', 512), 512, 512],
  ['gilt-members/icon-192.png', icon('#1c2b33', '#ffffff', 'S', 192), 192, 192],
  ['gilt-members/icon-512.png', icon('#1c2b33', '#ffffff', 'S', 512), 512, 512],
  ['gilt-broken/icon-192.png', icon('#ff7a45', '#ffffff', 'H', 192), 192, 192],
  [
    'golden/og.png',
    `<html><body style="margin:0"><div style="width:1200px;height:630px;background:#3b2a1a;color:#fbf6ee;display:grid;place-content:center;text-align:center;font:72px Georgia,serif">Slow Bread<div style="font-size:32px;opacity:.8;margin-top:12px">A sourdough course in five lessons</div></div></body></html>`,
    1200,
    630,
  ],
];

const browser = await chromium.launch();
for (const [file, html, w, h] of jobs) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.setContent(html);
  await page.screenshot({ path: path.join(here, file) });
  await page.close();
  console.log('wrote', file);
}
await browser.close();
