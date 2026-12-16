// End to end: the real browser against the three test sites in fixtures/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { serveFixture, FAKE } from '../fixtures/serve.mjs';
import { ungilt } from '../src/index.mjs';

const OUT = path.resolve('test-output');

async function run(name, label) {
  const site = await serveFixture(name);
  try {
    return await ungilt(site.url, { out: path.join(OUT, name), name: label });
  } finally {
    await site.close();
  }
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('ascii', 1, 4), 'PNG');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function evidence(report, files) {
  for (const f of report.findings) {
    assert.ok(f.page, `finding ${f.id} has a page`);
    assert.ok(f.where, `finding ${f.id} has a selector or URL`);
    assert.ok(f.fix, `finding ${f.id} has a fix`);
    assert.ok(f.shot, `finding ${f.id} has a screenshot`);
    assert.ok(fs.existsSync(path.join(path.dirname(files.json), f.shot)), `screenshot ${f.shot} exists`);
  }
  assert.deepEqual(pngSize(files.card), { width: 1200, height: 675 });
  const md = fs.readFileSync(files.markdown, 'utf8');
  assert.match(md, new RegExp(`Grade: ${report.grade}`));
  assert.match(md, /79 Elements/);
}

const rules = (r) => new Set(r.findings.map((f) => f.rule));

test('golden: a clean app gets 24k with no findings', { timeout: 180000 }, async () => {
  const { report, files } = await run('golden', 'Slow Bread');
  assert.deepEqual(report.findings.map((f) => f.title), []);
  assert.equal(report.grade, '24k');
  assert.equal(report.score, 100);
  assert.ok(report.stats.pages >= 4, 'opened every page');
  assert.ok(report.stats.clicks >= 4, 'tapped the controls');
  assert.ok(report.notes.some((n) => /offline/i.test(n)), 'opened offline');
  evidence(report, files);
});

test('gilt-members: paywall leaks, secrets, code text and weak basics', { timeout: 180000 }, async () => {
  const { report, files } = await run('gilt-members', 'Stillwater');
  const r = rules(report);
  for (const want of ['paywall-hidden', 'paywall-media', 'paywall-bundle', 'paywall-api', 'secret', 'code-template', 'code-undefined', 'code-object', 'code-NaN', 'title-generic', 'description', 'og-image', 'no-404', 'privacy', 'no-sw']) {
    assert.ok(r.has(want), `expected a ${want} finding`);
  }
  assert.equal(report.grade, 'gilt');
  assert.equal(report.cappedBy, 'a paywall leak');
  // A short paid lesson with a "join" line in the same block is still paid content, not a sales note.
  assert.ok(report.findings.some((f) => f.rule === 'paywall-hidden' && /Soft eyes|Let your gaze/.test(f.detail)), 'the hidden day 3 lesson is a leak');
  assert.ok(report.findings.some((f) => f.rule === 'paywall-media' && /day3-soft-eyes\.mp3/.test(f.detail)), 'the hidden paid recording is a leak');
  const secretTypes = report.findings.filter((f) => f.check === 'secrets').map((f) => f.title).sort();
  assert.deepEqual(secretTypes, ['OpenAI API key is visible to everyone', 'Stripe secret key is visible to everyone', 'Supabase service-role key is visible to everyone']);
  const raw = fs.readFileSync(files.json, 'utf8') + fs.readFileSync(files.markdown, 'utf8');
  for (const [k, v] of Object.entries(FAKE)) if (k !== '__FAKE_SUPABASE_ANON__') assert.ok(!raw.includes(v), `${k} is never written out in full`);
  // the visible free lesson is not a leak
  assert.ok(!report.findings.some((f) => /Sit somewhere/.test(f.detail)), 'free text is not flagged');
  evidence(report, files);
});

test('gilt-broken: dead controls, broken link, errors, phone fit, not installable', { timeout: 180000 }, async () => {
  const { report, files } = await run('gilt-broken', 'Habitly');
  const r = rules(report);
  for (const want of ['dead', 'broken-link', 'pageerror', 'console-error', 'failed-request', 'overflow', 'small-text', 'small-taps', 'under-bar', 'icon-512', 'no-sw', 'manifest-display', 'theme-color', 'og-image-broken']) {
    assert.ok(r.has(want), `expected a ${want} finding`);
  }
  const dead = report.findings.filter((f) => f.rule === 'dead').map((f) => f.where).sort();
  assert.deepEqual(dead, ['#save', '#share', '#tab-stats', 'body > header > div > button:nth-of-type(2)']);
  assert.ok(!report.findings.some((f) => f.where === '#add' && f.rule === 'dead'), 'the working + button is not dead');
  assert.ok(!report.findings.some((f) => f.where === '#tab-today' && f.rule === 'dead'), 'the working Today tab is not dead');
  assert.ok(!r.has('privacy') && !r.has('no-404'), 'privacy link and 404 page are there');
  assert.equal(report.findings.filter((f) => f.check === 'paywall' || f.check === 'secrets').length, 0);
  evidence(report, files);
});
