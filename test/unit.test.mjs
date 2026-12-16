import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRobots } from '../src/robots.mjs';
import { scanSecrets } from '../src/checks/secrets.mjs';
import { scanPaidContent } from '../src/checks/paywall-data.mjs';
import { grade } from '../src/grade.mjs';
import { FAKE } from '../fixtures/serve.mjs';

test('robots.txt: longest rule wins, ungilt group beats *', () => {
  const r = parseRobots('User-agent: *\nDisallow: /admin/\nAllow: /admin/public\n\nUser-agent: other\nDisallow: /');
  assert.equal(r.allowed('/'), true);
  assert.equal(r.allowed('/admin/x'), false);
  assert.equal(r.allowed('/admin/public/page'), true);
  const mine = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: Ungilt\nDisallow: /private');
  assert.equal(mine.allowed('/'), true);
  assert.equal(mine.allowed('/private/a'), false);
  assert.equal(parseRobots('User-agent: *\nDisallow:').allowed('/anything'), true);
  assert.equal(parseRobots('User-agent: *\nDisallow: /*.json$').allowed('/a.json'), false);
});

test('secrets: finds each type, masks it, never keeps the full value', () => {
  const text = `const a = "${FAKE.__FAKE_STRIPE_SECRET__}"; const b = '${FAKE.__FAKE_OPENAI_KEY__}'; const c = "${FAKE.__FAKE_SUPABASE_SERVICE__}"; const d = "${FAKE.__FAKE_SUPABASE_ANON__}"; const pk = "pk_live_51abcdefghijklmnopqrstuvwxyz";`;
  const hits = scanSecrets(text, 'app.js');
  assert.deepEqual(hits.map((h) => h.type).sort(), ['OpenAI API key', 'Stripe secret key', 'Supabase service-role key']);
  const json = JSON.stringify(hits);
  for (const v of [FAKE.__FAKE_STRIPE_SECRET__, FAKE.__FAKE_OPENAI_KEY__, FAKE.__FAKE_SUPABASE_SERVICE__]) {
    assert.ok(!json.includes(v), 'full value must not appear');
    assert.ok(!json.includes(v.slice(12)), 'no long tail of the value either');
  }
  assert.match(hits[0].where, /app\.js \(line 1, column \d+\)/);
});

test('paid content: prose next to a paid flag is found, free or short text is not', () => {
  const prose = 'Breathe in through the nose for a count of four, then out through the mouth for a count of eight. Let the out-breath be twice as long as the in-breath, and notice how the shoulders drop a little more each round.';
  assert.equal(scanPaidContent(`[{"premium":true,"body":"${prose}"}]`, 'api').length, 1);
  assert.equal(scanPaidContent(`{isLocked:!0,text:"${prose}"}`, 'bundle.js').length, 1);
  assert.equal(scanPaidContent(`[{"premium":false,"body":"${prose}"}]`, 'api').length, 0);
  assert.equal(scanPaidContent(`[{"premium":true,"title":"The long exhale","teaser":"Four in, eight out."}]`, 'api').length, 0);
  assert.equal(scanPaidContent(`{premium:true,css:"a{b:c};d{e:f};g{h:i};j{k:l};m{n:o};p{q:r};s{t:u};v{w:x};y{z:a};b{c:d};e{f:g};h{i:j};k{l:m};n{o:p};q{r:s};t{u:v};w{x:y};z{a:b}"}`, 'x.js').length, 0);
});

test('grade: karats follow the score; a critical leak caps at gilt', () => {
  assert.equal(grade([]).grade, '24k');
  const f = (check, severity) => ({ check, severity, rule: 'x', title: 't', fix: 'f' });
  // paywall weight 20, lose 25 → score 95 → 22.8 karats → 18k
  assert.equal(grade([f('paywall', 'high')]).grade, '18k');
  assert.equal(grade([f('paywall', 'high')]).score, 95);
  const capped = grade([f('secrets', 'critical')]);
  assert.equal(capped.score, 85);
  assert.equal(capped.grade, 'gilt');
  assert.equal(capped.cappedBy, 'an exposed secret');
  // a critical in another check does not cap
  assert.notEqual(grade([f('controls', 'critical')]).grade, 'gilt');
  const many = grade([f('controls', 'high'), f('controls', 'high'), f('console', 'high'), f('phone', 'medium')]);
  assert.equal(many.topFixes.length, 3);
  assert.equal(new Set(many.topFixes.map((t) => t.check)).size, 3, 'top fixes come from different checks');
});
