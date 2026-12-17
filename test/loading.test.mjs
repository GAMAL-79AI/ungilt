// Pages that never finish loading get no grade; slow pages and sign-in walls are graded as usual.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { serveFixture } from '../fixtures/serve.mjs';
import { ungilt } from '../src/index.mjs';

const OUT = path.resolve('test-output');

async function run(name) {
  const site = await serveFixture(name);
  try {
    return await ungilt(site.url, { out: path.join(OUT, name), maxPages: 3 });
  } finally {
    await site.close();
  }
}

test('a page that only ever spins is not graded, and the CLI exits 3', { timeout: 240000 }, async () => {
  const site = await serveFixture('stuck');
  try {
    const out = path.join(OUT, 'stuck');
    // Run the CLI without blocking this process: the test server lives here.
    const res = await new Promise((resolve) => {
      const p = spawn(process.execPath, ['bin/ungilt.mjs', site.url, '--out', out, '--json']);
      let stdout = '';
      p.stdout.on('data', (d) => (stdout += d));
      p.on('close', (status) => resolve({ status, stdout }));
    });
    assert.equal(res.status, 3, 'no grade is not a pass');
    const report = JSON.parse(res.stdout);
    assert.equal(report.grade, null);
    assert.equal(report.karats, null);
    assert.equal(report.notGraded.kind, 'stuck');
    assert.match(report.notGraded.title, /never finished loading/);
    assert.ok(fs.existsSync(path.join(out, report.notGraded.shot)), 'the screenshot of what the page showed is kept');
    assert.ok(report.seconds >= 30, 'it waited and reloaded before judging');
    assert.match(fs.readFileSync(path.join(out, 'report.md'), 'utf8'), /Not graded: this app never finished loading/);
    const card = fs.readFileSync(path.join(out, 'card.png'));
    assert.equal(card.readUInt32BE(16), 1200);
  } finally {
    await site.close();
  }
});

test('a page that spins because a request fails on our side says so', { timeout: 240000 }, async () => {
  const { report } = await run('stuck-offline');
  assert.equal(report.grade, null);
  assert.equal(report.notGraded.kind, 'unreachable');
  assert.match(report.notGraded.title, /Couldn't load from here/);
  assert.ok(report.notGraded.failed.some((f) => /ungilt-data\.invalid/.test(f)), 'the failed request is listed');
});

test('a slow page that renders after about 8 seconds is graded normally', { timeout: 240000 }, async () => {
  const { report } = await run('slow');
  assert.equal(report.notGraded, undefined);
  assert.ok(report.grade, 'it has a grade');
  assert.ok(report.stats.pages >= 2, 'it went on to the privacy page');
  assert.ok(!report.findings.some((f) => f.rule === 'privacy'), 'it saw the privacy link that appeared late');
});

test('a sign-in wall has loaded and is graded', { timeout: 240000 }, async () => {
  const { report } = await run('signin');
  assert.equal(report.notGraded, undefined);
  assert.ok(report.grade, 'it has a grade');
  assert.ok(report.seconds < 120, 'no long wait for a page that already shows a form');
});
