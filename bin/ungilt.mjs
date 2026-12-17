#!/usr/bin/env node
import path from 'node:path';
import { ungilt, VERSION, GRADES } from '../src/index.mjs';

const HELP = `Ungilt ${VERSION}: is your AI-built app really finished, or only gilt?

Usage
  npx ungilt <url> [options]

Options
  --out <folder>        Where to write the report (default: ./ungilt-report)
  --name <text>         The app's name on the card (default: the site's address)
  --max-pages <n>       Pages to open (default: 12)
  --max-clicks <n>      Taps in all (default: 150)
  --fail-under <grade>  Exit with code 1 below this grade (24k, 22k, 18k, 14k, 9k): handy in CI
  --json                Print the JSON report instead of the summary
  --no-card             Skip the PNG card
  --quiet               Print only the grade line
  -h, --help            Show this help
  -v, --version         Show the version

Ungilt only reads public pages: it follows robots.txt, stays on the same site, never
submits forms, and stops every POST, PUT, PATCH and DELETE before it leaves the browser.
No AI calls, no account. Made by 79 Elements (https://79elements.com).`;

const args = process.argv.slice(2);
const opts = { out: 'ungilt-report' };
let url = null;
let json = false;
let quiet = false;
let failUnder = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const val = () => {
    const v = args[++i];
    if (v === undefined) fail(`${a} needs a value.`);
    return v;
  };
  if (a === '-h' || a === '--help') {
    console.log(HELP);
    process.exit(0);
  } else if (a === '-v' || a === '--version') {
    console.log(VERSION);
    process.exit(0);
  } else if (a === '--out') opts.out = val();
  else if (a === '--name') opts.name = val();
  else if (a === '--max-pages') opts.maxPages = positive(val(), a);
  else if (a === '--max-clicks') opts.maxClicks = positive(val(), a);
  else if (a === '--fail-under') {
    failUnder = val().toLowerCase();
    if (!GRADES.some((g) => g.grade === failUnder) || failUnder === 'gilt') fail('--fail-under takes 24k, 22k, 18k, 14k or 9k.');
  } else if (a === '--json') json = true;
  else if (a === '--no-card') opts.card = false;
  else if (a === '--quiet') quiet = true;
  else if (a.startsWith('-')) fail(`Unknown option ${a}. Try --help.`);
  else if (!url) url = a;
  else fail('Give one address at a time.');
}
if (!url) {
  console.log(HELP);
  process.exit(1);
}
if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'https://' + url;

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const gold = (s) => c('38;5;178', s);
const dim = (s) => c('2', s);
const red = (s) => c('38;5;174', s);

if (!json && !quiet) console.log(`\n${gold('Ungilt')} ${dim(VERSION)}  checking ${url}\n`);
opts.onProgress = json || quiet ? () => {} : (m) => console.log(dim('  · ' + m));

try {
  const { report, files } = await ungilt(url, opts);
  const ng = report.notGraded;
  if (ng) {
    // No grade is not a pass: exit 3 so CI notices.
    if (json) console.log(JSON.stringify(report, null, 2));
    else if (quiet) console.log(`not graded (${ng.title.toLowerCase()}) ${report.url}`);
    else {
      const rel = (p) => path.relative(process.cwd(), p) || p;
      console.log('');
      console.log(`  ${red(c('1', 'Not graded'))}   ${ng.title}`);
      console.log(`\n  ${wrap(ng.detail, 76).join('\n  ')}`);
      if (ng.failed.length) {
        console.log('\n  Requests that failed or were stopped');
        for (const f of ng.failed) console.log(dim(`  · ${f}`));
      }
      console.log('');
      if (ng.shot) console.log(dim(`  Screenshot  ${rel(path.join(path.dirname(files.json), ng.shot))}`));
      console.log(dim(`  Report      ${rel(files.markdown)}`));
      if (opts.card !== false) console.log(dim(`  Card        ${rel(files.card)}`));
      console.log(dim(`\n  Checked with Ungilt · by 79 Elements (https://79elements.com)\n`));
    }
    process.exit(3);
  }
  if (json) console.log(JSON.stringify(report, null, 2));
  else if (quiet) console.log(`${report.grade} ${report.score}/100 ${report.url}`);
  else {
    console.log('');
    console.log(`  Grade  ${gold(c('1', report.grade))}   score ${report.score}/100, ${report.karats} karats${report.cappedBy ? red(`  (capped by ${report.cappedBy})`) : ''}`);
    console.log(dim(`         checked ${report.coverage.said} in ${report.seconds} s`));
    if (report.coverage.warning) console.log(red(`\n  ! ${wrap(report.coverage.warning, 76).join('\n    ')}`));
    console.log('');
    for (const ch of report.checks) {
      const bar = '█'.repeat(Math.round(ch.score / 10)).padEnd(10, '░');
      const line = `  ${ch.label.padEnd(18)} ${ch.score < 60 ? red(bar) : gold(bar)} ${String(ch.score).padStart(3)}`;
      console.log(line + (ch.findings ? dim(`  ${ch.findings} finding${ch.findings === 1 ? '' : 's'}`) : ''));
    }
    console.log('');
    if (report.topFixes.length) {
      console.log('  Fix first');
      report.topFixes.forEach((f, i) => console.log(`  ${i + 1}. ${f.title}\n     ${dim(f.fix)}`));
    } else console.log('  Nothing to fix. Every check passed.');
    console.log('');
    const rel = (p) => path.relative(process.cwd(), p) || p;
    console.log(dim(`  Report  ${rel(files.markdown)}`));
    console.log(dim(`  JSON    ${rel(files.json)}`));
    if (opts.card !== false) console.log(dim(`  Card    ${rel(files.card)}`));
    console.log(dim(`\n  Checked with Ungilt · by 79 Elements (https://79elements.com)\n`));
  }
  if (failUnder) {
    const order = GRADES.map((g) => g.grade);
    if (order.indexOf(report.grade) > order.indexOf(failUnder)) process.exit(1);
  }
} catch (e) {
  fail(e.message);
}

function wrap(text, width) {
  const lines = [''];
  for (const w of text.split(' ')) {
    if ((lines.at(-1) + ' ' + w).trim().length > width) lines.push(w);
    else lines[lines.length - 1] = (lines.at(-1) + ' ' + w).trim();
  }
  return lines;
}

function positive(v, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) fail(`${name} takes a whole number above 0.`);
  return n;
}

function fail(msg) {
  console.error(`\nungilt: ${msg}\n`);
  process.exit(2);
}
