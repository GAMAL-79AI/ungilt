import fs from 'node:fs';
import path from 'node:path';
import { chromium, devices } from 'playwright';
import { loadRobots } from './robots.mjs';
import { SELECTOR_FN, hash, isLocalHost, normalizeUrl, sameOrigin, shorten, sleep, firstWords } from './util.mjs';
import * as inpage from './inpage.mjs';
import { scanSecrets } from './checks/secrets.mjs';
import { scanPaidContent, clean } from './checks/paywall-data.mjs';
import { grade } from './grade.mjs';
import { FIXES } from './fixes.mjs';

export const VERSION = '0.1.0';
const AGENT = `Ungilt/${VERSION}`;
const DANGER = '\\b(pay|buy|purchase|checkout|check out|order|subscribe|upgrade|delete|remove|erase|destroy|post|publish|send|submit|log ?out|sign ?out|unsubscribe|cancel|donate|tip|book now|reserve|confirm|transfer|withdraw)\\b';
const GENERIC_TITLES = /^(vite \+ react( \+ ts)?|vite app|react app|create next app|next\.js app|document|untitled|my app|my v0 project|lovable( app)?|bolt( app)?|replit( app)?|index|home|app)$/i;

// An app that is one page (screens switched by buttons) gets more taps, since nothing else will use them.
const DEFAULTS = { maxSeconds: 240, maxPages: 12, maxClicksPerPage: 30, maxClicksOnePage: 80, maxScreensPerPage: 15, maxClicks: 150, maxLinkChecks: 60, timeout: 20000, out: 'ungilt-report', name: null };

export async function audit(startUrl, options = {}) {
  const opts = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)) };
  const log = opts.onProgress || (() => {});
  let start;
  try {
    start = new URL(startUrl);
  } catch {
    throw new Error(`That doesn't look like a web address: ${startUrl}`);
  }
  if (!/^https?:$/.test(start.protocol)) throw new Error('Ungilt checks web pages only (http or https).');
  const origin = start.origin;
  const outDir = path.resolve(opts.out);
  const shotDir = path.join(outDir, 'shots');
  fs.mkdirSync(shotDir, { recursive: true });
  for (const f of fs.readdirSync(shotDir)) if (f.endsWith('.png')) fs.rmSync(path.join(shotDir, f));

  const startedAt = new Date();
  const state = {
    findings: [],
    notes: [],
    origin,
    skipped: [],
    blocked: [],
    external: new Set(),
    pages: [],
    bodies: new Map(),
    visibleText: [],
    links: [],
    consoleSeen: new Map(),
    clicks: 0,
    screens: 0,
    hiddenPaid: [],
    linkChecks: new Map(),
    pageShots: new Map(),
    shotCount: 0,
  };

  const pending = new Set();
  let browser, phone, computer;
  // If Chromium stops partway (it can, on heavy apps), open it again and carry on with what is left.
  const openBrowser = async () => {
    browser = await launch();
    phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      userAgent: `${devices['Pixel 7'].userAgent} ${AGENT}`,
    });
    computer = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: `${devices['Desktop Chrome'].userAgent} ${AGENT}` });
    for (const ctx of [phone, computer]) {
      await ctx.addInitScript(SELECTOR_FN);
      // Safety: Ungilt only reads. Anything that would write is stopped before it leaves the browser.
      await ctx.route('**/*', (route) => {
        const req = route.request();
        const method = req.method();
        if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return route.continue().catch(() => {});
        state.blocked.push({ method, url: req.url(), at: Date.now() });
        return route.abort('blockedbyclient').catch(() => {});
      });
      ctx.on('response', (res) => {
        const p = captureBody(res, state).finally(() => pending.delete(p));
        pending.add(p);
      });
    }
  };
  const ready = async (kind = 'phone') => {
    if (!browser || !browser.isConnected()) {
      if (browser) state.notes.push('The browser stopped partway through, so Ungilt opened it again and carried on.');
      await openBrowser();
    }
    return kind === 'phone' ? phone : computer;
  };
  const newPage = async (kind) => {
    try {
      return await (await ready(kind)).newPage();
    } catch {
      await browser?.close().catch(() => {});
      browser = null;
      return (await ready(kind)).newPage();
    }
  };
  const outOfTime = () => (Date.now() - startedAt) / 1000 > opts.maxSeconds;
  try {
    await ready();

    const robots = await loadRobots(phone.request, origin);
    if (robots.found) state.notes.push('robots.txt was found and followed.');
    if (!robots.allowed(start.pathname)) throw new Error(`robots.txt asks tools like Ungilt not to open ${start.pathname}, so Ungilt stopped.`);

    // ---------- Phone pass: open pages, click through, run page checks ----------
    const queue = [{ url: normalizeUrl(start.href), from: null }];
    const queued = new Set([queue[0].url]);
    let startFacts = null;
    while (queue.length && state.pages.length < opts.maxPages) {
      if (outOfTime() && state.pages.length) {
        state.notes.push(`Ungilt stopped opening new pages after ${Math.round(opts.maxSeconds / 60)} minutes. ${queue.length} more page(s) were found but not checked.`);
        state.timeCut = queue.length;
        break;
      }
      const { url, from } = queue.shift();
      const u = new URL(url);
      if (!robots.allowed(u.pathname)) {
        state.notes.push(`Not opened (robots.txt): ${url}`);
        continue;
      }
      if (from && state.linkChecks.has(url) && (state.linkChecks.get(url) >= 400 || state.linkChecks.get(url) === 0)) continue; // already reported as a broken link
      log(`Opening ${shorten(url, 70)} at phone size`);
      const page = await newPage('phone');
      watchPage(page, state, url);
      let status = 0;
      try {
        const res = await page.goto(url, { waitUntil: 'load', timeout: opts.timeout });
        status = res ? res.status() : 0;
      } catch (e) {
        state.pages.push({ url, status: 0, from, error: shorten(e.message, 120) });
        await page.close();
        if (!from) throw new Error(`Couldn't open ${url}: ${shorten(e.message.split(/\n|Call log:/)[0].replace(/^page\.goto: /, ''), 160)}`);
        continue;
      }
      await settle(page);
      const landed = page.url();
      if (!sameOrigin(landed, origin)) {
        state.pages.push({ url, status, from, note: `went to another site (${new URL(landed).host})` });
        if (!from) state.notes.push(`The start address sent Ungilt to ${new URL(landed).host}, which is another site, so Ungilt stopped there.`);
        await page.close();
        continue;
      }
      // Never grade a screen that never showed the app. Slow apps get time first: up to 20 seconds,
      // then one reload and up to 45 more.
      if (!from && status < 400) {
        const load = await waitForContent(page, log);
        if (load.blank) {
          state.pages.push({ url, status, from, clicks: 0, screens: 0, note: 'never finished loading' });
          state.unloaded = await unloadedVerdict(page, state, shotDir, load);
          await page.close().catch(() => {});
          break;
        }
      }
      const record = { url, status, from, clicks: 0, screens: 1 };
      state.screens++;
      state.pages.push(record);
      if (status >= 400) {
        if (!from) {
          await page.close();
          throw new Error(`The start page answered ${status}. Check the address and try again.`);
        }
        state.linkChecks.set(url, status);
        if (!state.findings.some((f) => f.rule === 'broken-link' && f.target === url)) {
          const link = state.links.find((l) => l.href === url && l.page === from);
          const shot = await shotPage(page, state, shotDir, 'broken-link');
          add(state, { check: 'controls', rule: 'broken-link', severity: 'high', title: `“${shorten(link?.text || 'A link', 40)}” goes to a missing page (${status})`, detail: `A link on ${from} points to ${url}, which answered ${status}.`, page: from, where: link?.sel || url, target: url, shot });
        }
        await page.close();
        continue;
      }
      state.pageShots.set(url, await shotPage(page, state, shotDir, 'page'));

      const facts = await page.evaluate(inpage.pageFacts);
      if (!startFacts) startFacts = { ...facts, url };
      state.visibleText.push(facts.text);
      const links = await page.evaluate(inpage.allLinks, origin);
      state.links.push(...links.map((l) => ({ ...l, page: url })));
      for (const l of links) {
        if (l.sameSite && !queued.has(l.href) && !/\.(pdf|zip|png|jpe?g|gif|webp|svg|mp4|mp3|dmg|exe)$/i.test(new URL(l.href).pathname)) {
          queued.add(l.href);
          queue.push({ url: l.href, from: url });
        }
        if (!l.sameSite) state.external.add(new URL(l.href).host);
      }

      await settleAnimations(page);
      await checkCodeText(page, state, shotDir, url, 'phone');
      await checkPhone(page, state, shotDir, url);
      await checkPaywallDom(page, state, shotDir, url);
      record.clicks = await clickThrough(page, url, { state, opts, origin, robots, phone, shotDir, queue, queued, log, record, outOfTime });
      await page.close().catch(() => {});
    }

    if (!state.unloaded) {
    // Never grade what wasn't seen.
    if (!startFacts) throw new Error(`Ungilt could not open any page at ${start.href}, so there is nothing to grade.`);

    // ---------- Computer pass: the same pages at 1280×800 ----------
    for (const p of state.pages.filter((p) => p.status && p.status < 400 && !p.note)) {
      log(`Opening ${shorten(p.url, 70)} at computer size`);
      const page = await newPage('computer');
      watchPage(page, state, p.url);
      try {
        await page.goto(p.url, { waitUntil: 'load', timeout: opts.timeout });
        await settle(page);
        const facts = await page.evaluate(inpage.pageFacts);
        state.visibleText.push(facts.text);
        await checkCodeText(page, state, shotDir, p.url, 'computer');
        const fit = await page.evaluate(inpage.phoneFit);
        if (fit.overflow) {
          const shot = await shotEl(page, state, shotDir, fit.culprits[0]?.sel, 'phone');
          add(state, { check: 'phone', rule: 'overflow-computer', severity: 'medium', title: 'Scrolls sideways on a computer screen', detail: `The page is ${fit.overflow}px wide in a 1280px window.${fit.culprits.length ? ' Widest part: ' + fit.culprits.map((c) => `\`${c.sel}\` (${c.width}px)`).join(', ') + '.' : ''}`, page: p.url, where: fit.culprits[0]?.sel || p.url, shot });
        }
      } catch (e) {
        state.notes.push(`Couldn't open ${p.url} at computer size: ${shorten(e.message, 100)}`);
      }
      await page.close().catch(() => {});
    }

    // ---------- Start-page checks: installable and basics ----------
    log('Checking install, offline and basics');
    await checkInstallable(await ready(), state, shotDir, start.href, startFacts);
    await checkBasics(await ready(), state, shotDir, start, startFacts);

    await Promise.allSettled([...pending]);

    // ---------- Data checks: page source, scripts and API answers ----------
    log(`Reading ${state.bodies.size} scripts, pages and API answers`);
    checkSecrets(state);
    settleHiddenPaid(state);
    checkPaywallData(state);
    finishConsole(state);
    }
  } finally {
    await Promise.allSettled([...pending]);
    await browser.close().catch(() => {});
  }

  const graded = state.unloaded ? notGraded(state.unloaded) : grade(state.findings);
  const report = {
    tool: { name: 'Ungilt', version: VERSION, by: '79 Elements', url: 'https://79elements.com' },
    url: start.href,
    name: opts.name || start.host,
    checkedAt: startedAt.toISOString(),
    seconds: Math.round((Date.now() - startedAt) / 100) / 10,
    ...graded,
    pages: state.pages,
    stats: {
      pages: state.pages.length,
      clicks: state.clicks,
      linkChecks: state.linkChecks.size,
      filesRead: state.bodies.size,
      blockedWrites: state.blocked.length,
      externalHosts: [...state.external].sort(),
    },
    skipped: dedupeSkipped(state.skipped),
    blocked: state.blocked.slice(0, 30).map(({ method, url }) => ({ method, url })),
    coverage: { ...coverageOf(state.pages.length, state.screens, state.clicks), pagesLeft: state.timeCut || 0 },
    notes: state.notes,
    limits: { maxPages: opts.maxPages, maxClicksPerPage: opts.maxClicksPerPage, maxClicks: opts.maxClicks, maxLinkChecks: opts.maxLinkChecks },
  };
  return { report, outDir };
}

// ---------- Pages that never finish loading ----------

async function waitForContent(page, log) {
  const look = () => page.evaluate(inpage.loadState).catch(() => ({ blank: true, spinner: false }));
  // Loaded means loaded on two looks a second apart: the first moments of a page can flicker.
  const judge = async () => {
    const first = await look();
    if (first.blank) return first;
    await sleep(1000);
    return look();
  };
  let s = await judge();
  if (!s.blank) return s;
  const waitFor = async (ms, minMs) => {
    const start = Date.now();
    while (s.blank && Date.now() - start < ms) {
      const quiet = await page.waitForLoadState('networkidle', { timeout: 2000 }).then(() => true, () => false);
      await sleep(quiet ? 1000 : 0);
      s = await judge();
      // The network has gone quiet and nothing came: stop waiting early, but never before minMs.
      if (s.blank && quiet && minMs && Date.now() - start >= minMs) break;
    }
  };
  log('The page is still loading: giving it up to 20 seconds');
  await waitFor(20000, 12000);
  if (!s.blank) return s;
  log('Still nothing on screen: reloading once and waiting up to 45 seconds');
  await page.reload({ waitUntil: 'load', timeout: 45000 }).catch(() => {});
  await waitFor(45000, 0);
  return s;
}

const NET_FAIL = /ERR_(CONNECTION_(CLOSED|RESET|REFUSED|TIMED_OUT|FAILED)|NAME_NOT_RESOLVED|TIMED_OUT|ADDRESS_UNREACHABLE|INTERNET_DISCONNECTED|NETWORK_CHANGED|CERT_[A-Z_]+|SSL_[A-Z_]+|QUIC_PROTOCOL_ERROR|HTTP2_PROTOCOL_ERROR|EMPTY_RESPONSE|PROXY_[A-Z_]+|TUNNEL_CONNECTION_FAILED)/;

async function unloadedVerdict(page, state, shotDir, load) {
  const shot = await shotPage(page, state, shotDir, 'never-loaded');
  const ours = [...state.consoleSeen.values()].filter((i) => i.kind === 'request' && !i.status && NET_FAIL.test(i.text)).map((i) => shorten(i.text, 140));
  const stopped = state.blocked.map((b) => `${b.method} ${shorten(b.url, 110)} (stopped by Ungilt: it never sends requests that could change data)`);
  const otherFails = [...state.consoleSeen.values()].filter((i) => i.kind === 'request' && !ours.includes(shorten(i.text, 140))).map((i) => shorten(i.text, 140));
  const failed = [...new Set([...ours, ...stopped])].slice(0, 8);
  if (failed.length) {
    return {
      kind: 'unreachable',
      title: "Couldn't load from here",
      detail: `After waiting up to 20 seconds, reloading once and waiting up to 45 more, the page still showed ${load.spinner ? 'only a loading spinner' : 'nothing'}. Requests failed or were stopped on this side, so the cause may be this computer's network or Ungilt's read-only rule, not the app. No grade.`,
      failed,
      shot,
    };
  }
  return {
    kind: 'stuck',
    title: 'This app never finished loading',
    detail: `After waiting up to 20 seconds, reloading once and waiting up to 45 more, the page still showed ${load.spinner ? 'only a loading spinner' : 'nothing'}, with no network trouble on this side. No grade.`,
    failed: otherFails.slice(0, 8),
    shot,
  };
}

function notGraded(u) {
  return { grade: null, score: null, karats: null, cappedBy: null, notGraded: u, checks: [], counts: {}, topFixes: [], findings: [] };
}

// Say plainly how much was seen, so a grade never looks wider than the check behind it.
export function coverageOf(pages, screens, clicks) {
  screens = Math.max(screens, pages);
  const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  const said = screens > pages ? `${n(pages, 'page')}, ${n(screens, 'screen')} and ${n(clicks, 'tap')}` : `${n(pages, 'page')} and ${n(clicks, 'tap')}`;
  const warning =
    screens === 1
      ? 'Ungilt saw only the first screen: no link or button led anywhere new. If the rest of the app sits behind a sign-in or a form, it was not checked, so this grade covers the first screen only.'
      : null;
  return { pages, screens, clicks, said, warning };
}

async function launch() {
  try {
    return await chromium.launch();
  } catch (e) {
    if (/Executable doesn't exist|playwright install/i.test(e.message)) {
      throw new Error('Ungilt needs a headless Chromium. Run this once, then try again:\n\n  npx playwright install chromium\n');
    }
    throw e;
  }
}

async function captureBody(res, state) {
  try {
    const req = res.request();
    const type = req.resourceType();
    if (!['document', 'script', 'xhr', 'fetch'].includes(type)) return;
    const status = res.status();
    if (status >= 300 && status < 400) return;
    const ct = (res.headers()['content-type'] || '').toLowerCase();
    if (ct && !/(javascript|ecmascript|json|html|text\/plain)/.test(ct)) return;
    const url = res.url();
    if (state.bodies.has(url) || /ungilt-404-check-/.test(url)) return;
    const buf = await res.body();
    if (buf.length > 6_000_000) return;
    let pageUrl = null;
    try {
      pageUrl = res.frame().page().url();
    } catch {}
    state.bodies.set(url, { type, status, text: buf.toString('utf8'), pageUrl });
  } catch {}
}

function watchPage(page, state, pageUrl) {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/Failed to load resource|ERR_BLOCKED_BY_CLIENT/.test(text)) return;
    noteConsole(state, 'console', text, pageUrl);
  });
  page.on('pageerror', (err) => {
    const text = `${err.name || 'Error'}: ${err.message}`;
    const lastBlock = state.blocked.at(-1);
    if (lastBlock && Date.now() - lastBlock.at < 3000 && /Failed to fetch|NetworkError|Load failed/i.test(text)) return;
    noteConsole(state, 'pageerror', text, pageUrl);
  });
  page.on('response', (res) => {
    const status = res.status();
    if (status < 400) return;
    const type = res.request().resourceType();
    if (type === 'document') return; // pages are judged as links (dead controls)
    // "Sign in first" is the right answer to a visitor who isn't signed in: a 401, or a 403 from an API.
    // If the app then breaks, that shows up as a page error, which still counts.
    if (status === 401 || (status === 403 && (type === 'fetch' || type === 'xhr'))) return;
    noteConsole(state, 'request', `${status} ${res.request().method()} ${res.url()}`, pageUrl, { status, url: res.url() });
  });
  page.on('requestfailed', (req) => {
    const err = req.failure()?.errorText || '';
    if (/ERR_BLOCKED_BY_CLIENT|ERR_ABORTED|ERR_INTERNET_DISCONNECTED/.test(err)) return;
    noteConsole(state, 'request', `${err} ${req.method()} ${req.url()}`, pageUrl, { url: req.url() });
  });
}

function noteConsole(state, kind, text, pageUrl, extra = {}) {
  const key = kind + '|' + text.slice(0, 200);
  const hit = state.consoleSeen.get(key);
  if (hit) {
    hit.count++;
    return;
  }
  state.consoleSeen.set(key, { kind, text, page: pageUrl, count: 1, ...extra });
}

// Fades and slide-ins leave text see-through for a moment: wait for them (up to 3 s) before judging what is hidden.
async function settleAnimations(page) {
  await page
    .evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming?.().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]))
    .catch(() => {});
}

async function settle(page) {
  try {
    await page.waitForLoadState('networkidle', { timeout: 4000 });
  } catch {}
  await sleep(200);
}

function add(state, f) {
  f.fix = f.fix || FIXES[f.rule] || '';
  // The same problem on several pages (common in single-page apps) is one finding, listed once.
  // Small text and small taps are usually the same header or menu on every page: one finding, not one per page.
  if (f.rule === 'small-taps' || f.rule === 'small-text') {
    const prev = state.findings.find((x) => x.check === f.check && x.rule === f.rule);
    if (prev) {
      const n = (x) => parseInt(x.title, 10) || 0;
      const pages = [prev.page, ...(prev.alsoOn || [])];
      if (n(f) > n(prev)) Object.assign(prev, { title: f.title, detail: f.detail, where: f.where, shot: f.shot, severity: f.severity, page: f.page });
      const all = [...new Set([...pages, f.page])].filter((p) => p && p !== prev.page);
      if (all.length) prev.alsoOn = all;
      return;
    }
  }
  // A problem found again on another screen of the same page is the same finding, not a new one.
  const same = f.screen
    ? state.findings.find((x) => x.check === f.check && x.rule === f.rule && (x.root || x.page) === f.root)
    : state.findings.find((x) => x.check === f.check && x.rule === f.rule && x.where === f.where && x.title === f.title);
  if (same) {
    if (f.page && f.page !== same.page) (same.alsoOn ||= []).includes(f.page) || same.alsoOn.push(f.page);
    return;
  }
  state.findings.push(f);
}

async function shotPage(page, state, shotDir, label) {
  const name = `${String(++state.shotCount).padStart(2, '0')}-${label}.png`;
  try {
    await page.screenshot({ path: path.join(shotDir, name), timeout: 8000 });
    return `shots/${name}`;
  } catch {
    return null;
  }
}

async function shotEl(page, state, shotDir, selector, label) {
  if (!selector) return shotPage(page, state, shotDir, label);
  let marked = false;
  try {
    marked = await page.evaluate(inpage.highlight, selector);
    await sleep(120);
  } catch {}
  const shot = await shotPage(page, state, shotDir, label);
  if (marked) await page.evaluate(inpage.unhighlight, selector).catch(() => {});
  return shot;
}

// ---------- checks ----------

async function checkCodeText(page, state, shotDir, where, size) {
  const place = placeOf(where);
  const url = place.page;
  let hits = [];
  try {
    hits = await page.evaluate(inpage.codeText);
  } catch {
    return;
  }
  for (const h of hits.slice(0, 6)) {
    if (state.findings.some((f) => f.check === 'codetext' && f.where === h.sel && f.page === url)) continue;
    const shot = await shotEl(page, state, shotDir, h.sel === 'title' ? null : h.sel, 'code-text');
    const what = { template: 'a ${...} template', mustache: 'a {{...}} template', erb: 'a <% %> template', object: '[object Object]', undefined: 'the word “undefined”', NaN: '“NaN” (not a number)', null: 'the word “null”', attribute: 'template text in an attribute', title: 'code text in the tab title' }[h.rule];
    add(state, {
      check: 'codetext',
      rule: `code-${h.rule}`,
      severity: h.rule === 'null' || h.rule === 'NaN' ? 'medium' : 'high',
      title: `Shows ${what} on screen`,
      detail: `People see “${shorten(h.context, 90)}” (${size} size).`,
      page: url, root: place.root, screen: place.screen,
      where: h.sel,
      shot,
    });
  }
}

async function checkPhone(page, state, shotDir, where) {
  const place = placeOf(where);
  const url = place.page;
  let fit;
  try {
    fit = await page.evaluate(inpage.phoneFit);
  } catch {
    return;
  }
  if (!fit.viewportMeta) {
    const shot = await shotPage(page, state, shotDir, 'phone');
    add(state, { check: 'phone', rule: 'viewport-meta', severity: 'high', title: 'No viewport tag, so phones show a shrunken desktop page', detail: 'The page has no <meta name="viewport">.', page: url, root: place.root, screen: place.screen, where: 'head', shot });
  }
  if (fit.overflow) {
    const shot = await shotEl(page, state, shotDir, fit.culprits[0]?.sel, 'phone');
    add(state, { check: 'phone', rule: 'overflow', severity: 'high', title: 'Scrolls sideways on a phone', detail: `The page is ${fit.overflow}px wide on a ${fit.width}px phone.${fit.culprits.length ? ' Too wide: ' + fit.culprits.map((c) => `\`${c.sel}\` (${c.width}px)`).join(', ') + '.' : ''}`, page: url, root: place.root, screen: place.screen, where: fit.culprits[0]?.sel || url, shot });
  }
  if (fit.smallTextCount) {
    const shot = await shotEl(page, state, shotDir, fit.smallText[0]?.sel, 'phone');
    add(state, { check: 'phone', rule: 'small-text', severity: fit.smallTextCount > 5 ? 'medium' : 'low', title: `${fit.smallTextCount} text ${fit.smallTextCount === 1 ? 'block is' : 'blocks are'} smaller than 12 px`, detail: fit.smallText.map((t) => `\`${t.sel}\` ${t.size}px “${shorten(t.text, 30)}”`).join('; '), page: url, root: place.root, screen: place.screen, where: fit.smallText[0]?.sel, shot });
  }
  if (fit.smallTapCount) {
    const shot = await shotEl(page, state, shotDir, fit.smallTaps[0]?.sel, 'phone');
    add(state, { check: 'phone', rule: 'small-taps', severity: fit.smallTapCount > 5 ? 'medium' : 'low', title: `${fit.smallTapCount} ${fit.smallTapCount === 1 ? 'button is' : 'buttons are'} too small for a thumb`, detail: fit.smallTaps.map((t) => `\`${t.sel}\` ${t.w}×${t.h} “${shorten(t.text, 24)}”`).join('; '), page: url, root: place.root, screen: place.screen, where: fit.smallTaps[0]?.sel, shot });
  }
  let covered = [];
  try {
    covered = await page.evaluate(inpage.coveredByBars);
  } catch {}
  if (covered.length) {
    const c = covered[0];
    if (c.where === 'bottom') await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(150);
    const shot = await shotPage(page, state, shotDir, 'phone');
    add(state, { check: 'phone', rule: 'under-bar', severity: 'high', title: `Content stays hidden under the ${c.where === 'bottom' ? 'bottom' : 'top'} bar`, detail: `Even scrolled all the way, ${covered.map((x) => `\`${x.sel}\`${x.text ? ' “' + shorten(x.text, 30) + '”' : ''}`).join(', ')} ${covered.length === 1 ? 'is' : 'are'} under \`${c.bar}\`.`, page: url, root: place.root, screen: place.screen, where: c.sel, shot });
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  }
}

async function checkPaywallDom(page, state, shotDir, where) {
  const place = placeOf(where);
  const url = place.page;
  let res;
  try {
    res = await page.evaluate(inpage.paywallDom);
  } catch {
    return;
  }
  for (const h of res.hidden) {
    const visibleSel = h.how === 'blurred' || h.how.startsWith('cut off') ? h.sel : res.marker?.sel;
    const shot = await shotEl(page, state, shotDir, visibleSel, 'paywall');
    // Decided at the end: a tab or screen that is only switched off was maybe seen on screen already.
    state.hiddenPaid.push({
      check: 'paywall',
      rule: 'paywall-hidden',
      severity: 'critical',
      title: 'Paid text is in the page, only hidden',
      detail: `${h.chars} characters starting “${shorten(h.start, 80)}” are ${h.how}. Anyone can read them with View Source or by turning off one CSS rule.${res.marker ? ` The page says “${shorten(res.marker.text, 50)}”.` : ''}`,
      page: url, root: place.root, screen: place.screen,
      where: h.sel,
      shot,
      prose: h.start,
      switchedOff: /display:none|visibility:hidden/.test(h.how),
    });
  }
  for (const m of res.media || []) {
    const shot = await shotEl(page, state, shotDir, res.marker?.sel, 'paywall');
    add(state, {
      check: 'paywall',
      rule: 'paywall-media',
      severity: 'critical',
      title: `Paid ${m.kind === 'video' ? 'video' : 'audio'} is in the page, only hidden`,
      detail: `The file ${shorten(m.url, 90)} sits in a part marked as paid that is ${m.how}. Anyone can open that address and listen or watch.`,
      page: url, root: place.root, screen: place.screen,
      where: m.sel,
      target: m.url,
      shot,
    });
  }
}

// Hidden text that Ungilt saw on screen on another screen is a switched-off tab, not a paywall leak.
// (Blurred, cut-off or see-through text still reads as text, so only switched-off text is let go.)
function settleHiddenPaid(state) {
  const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const seen = norm(state.visibleText.join(' \n '));
  for (const f of state.hiddenPaid) {
    const { switchedOff, ...finding } = f;
    if (switchedOff && norm(f.prose).length >= 12 && seen.includes(norm(f.prose))) continue;
    add(state, finding);
  }
}

async function clickThrough(page, pageUrl, ctx) {
  const { state, opts, origin, robots, shotDir, queue, queued, record } = ctx;
  const seen = new Set();
  const screens = new Set();
  try {
    screens.add((await page.evaluate(inpage.screenSig)).key);
  } catch {}
  let clicks = 0;
  let reqCount = 0;
  page.on('request', () => reqCount++);
  let popup = false;
  page.on('popup', (p) => {
    popup = true;
    p.close().catch(() => {});
  });
  let dialog = false;
  page.on('dialog', (d) => {
    dialog = true;
    d.dismiss().catch(() => {});
  });
  const flags = () => popup || dialog;
  const reset = () => {
    popup = false;
    dialog = false;
  };
  for (let guard = 0; guard < 400; guard++) {
    const onePage = state.pages.length === 1 && !queue.some((q) => robots.allowed(new URL(q.url).pathname));
    if (clicks >= (onePage ? opts.maxClicksOnePage : opts.maxClicksPerPage) || state.clicks >= opts.maxClicks || ctx.outOfTime?.()) break;
    let cands;
    try {
      cands = await page.evaluate(inpage.enumerateControls, { origin, danger: DANGER });
    } catch {
      break;
    }
    const next = cands.find((c) => !seen.has(c.sel + '|' + c.text));
    if (!next) break;
    seen.add(next.sel + '|' + next.text);
    if (next.kind === 'external') {
      state.external.add(new URL(next.href).host);
      continue;
    }
    if (next.kind === 'skip') {
      if (next.reason !== 'disabled') state.skipped.push({ page: pageUrl, sel: next.sel, text: next.text, reason: next.reason });
      continue;
    }
    if (next.kind === 'nav') {
      await checkLink(page, next, pageUrl, ctx);
      if (!queued.has(next.href)) {
        queued.add(next.href);
        queue.push({ url: next.href, from: pageUrl });
      }
      continue;
    }
    // A real click test.
    clicks++;
    state.clicks++;
    reset();
    let result = await clickOnce(page, page.locator(next.sel).first(), () => reqCount, flags, next.emptyHref);
    if (result.error) {
      // Maybe a sheet from the last click is in the way: start fresh and try once more.
      await page.goto(pageUrl, { waitUntil: 'load', timeout: opts.timeout }).catch(() => {});
      await settle(page);
      reset();
      result = await clickOnce(page, page.locator(next.sel).first(), () => reqCount, flags, next.emptyHref);
      if (result.error) {
        const cover = (result.error.match(/<([^>]{1,80})> (?:from <[^>]*> subtree )?intercepts pointer events/) || [])[1];
        // Only report a real element on top, not the page itself (that happens when Chrome zooms a too-wide page).
        // A control cut off inside its own card (a collapsed "read more" block) isn't covered by something else.
        const clipped = cover ? await page.evaluate(inpage.clippedByOwnBox, next.sel).catch(() => false) : false;
        if (cover && !clipped && !/^\/?(html|body)\b/i.test(cover)) {
          const shot = await shotEl(page, state, shotDir, next.sel, 'dead-control');
          add(state, { check: 'controls', rule: 'covered', severity: 'medium', title: `“${shorten(next.text || next.tag, 40)}” can’t be tapped: something covers it`, detail: `Another element is on top of it: <${shorten(cover, 70)}>.`, page: pageUrl, where: next.sel, shot });
        }
        continue;
      }
    }
    if (result.navigated) {
      const to = normalizeUrl(result.url);
      if (sameOrigin(to, origin) && !queued.has(to) && robots.allowed(new URL(to).pathname)) {
        queued.add(to);
        queue.push({ url: to, from: pageUrl });
      }
      await page.goto(pageUrl, { waitUntil: 'load', timeout: opts.timeout }).catch(() => {});
      await settle(page);
      continue;
    }
    if (!result.did && !next.samePage) {
      const shot = await shotEl(page, state, shotDir, next.sel, 'dead-control');
      add(state, {
        check: 'controls',
        rule: 'dead',
        severity: 'high',
        title: `“${shorten(next.text || next.tag, 40)}” does nothing when tapped`,
        detail: 'Ungilt tapped it and waited: no new page, no change on screen, no request to a server.',
        page: pageUrl,
        where: next.sel,
        shot,
      });
    } else if (screens.size < opts.maxScreensPerPage) {
      // A tap that changed the screen without a new address: check the new screen like a page.
      let sig = null;
      try {
        sig = await page.evaluate(inpage.screenSig);
      } catch {}
      if (sig && sig.key && !screens.has(sig.key)) {
        screens.add(sig.key);
        state.screens++;
        if (record) record.screens++;
        state.visibleText.push(sig.text);
        if (sig.label !== ctx.lastScreenLabel) ctx.log?.(`Checking the “${shorten(sig.label || 'new', 40)}” screen`);
        ctx.lastScreenLabel = sig.label;
        await settleAnimations(page);
        const where = { url: pageUrl, screen: sig.label || `screen ${screens.size}` };
        await checkCodeText(page, state, shotDir, where, 'phone');
        await checkPhone(page, state, shotDir, where);
        await checkPaywallDom(page, state, shotDir, where);
      }
    }
  }
  return clicks;
}

// Page checks take a page address, or { url, screen } for a screen reached by a tap.
function placeOf(where) {
  if (typeof where === 'string') return { page: where };
  return { page: `${where.url} (“${shorten(where.screen, 40)}” screen)`, root: where.url, screen: true };
}

// emptyHref: a link to "#" or javascript:void(0). Jumping to the top of the page is not "doing something".
async function clickOnce(page, loc, reqs, flags, emptyHref = false) {
  const beforeUrl = page.url();
  try {
    await loc.hover({ timeout: 3000 });
    await sleep(150);
    const beforeShot = hash(await page.screenshot());
    await page.evaluate(inpage.startWatch);
    const r0 = reqs();
    await loc.click({ timeout: 3000 });
    await sleep(700);
    const url = page.url();
    if (normalizeUrl(url) !== normalizeUrl(beforeUrl)) return { navigated: true, did: true, url };
    let mut = 1;
    try {
      mut = await page.evaluate(inpage.readWatch);
    } catch {}
    const afterShot = hash(await page.screenshot());
    const did = mut > 0 || reqs() > r0 || flags() || (!emptyHref && afterShot !== beforeShot);
    return { did, url };
  } catch (e) {
    if (normalizeUrl(page.url()) !== normalizeUrl(beforeUrl)) return { navigated: true, did: true, url: page.url() };
    return { error: e.message };
  }
}

async function checkLink(page, link, pageUrl, { state, opts, robots, phone, shotDir }) {
  const target = link.href;
  if (!robots.allowed(new URL(target).pathname)) return;
  let status = state.linkChecks.get(target);
  if (status === undefined) {
    if (state.linkChecks.size >= opts.maxLinkChecks) return;
    try {
      const res = await phone.request.get(target, { timeout: 10000, failOnStatusCode: false, maxRedirects: 5 });
      status = res.status();
    } catch {
      status = 0;
    }
    state.linkChecks.set(target, status);
  }
  if (status >= 400 || status === 0) {
    if (state.findings.some((f) => f.rule === 'broken-link' && f.target === target)) return;
    const shot = await shotEl(page, state, shotDir, link.sel, 'broken-link');
    add(state, {
      check: 'controls',
      rule: 'broken-link',
      severity: 'high',
      title: `“${shorten(link.text || 'A link', 40)}” goes to a missing page (${status || 'no answer'})`,
      detail: `The link points to ${target}, which answered ${status || 'nothing'}.`,
      page: pageUrl,
      where: link.sel,
      target,
      shot,
    });
  }
}

async function checkInstallable(ctx, state, shotDir, startUrl, facts) {
  const page = await ctx.newPage();
  try {
    await page.goto(startUrl, { waitUntil: 'load', timeout: 20000 });
    await settle(page);
    const where = normalizeUrl(startUrl);
    const shot = state.pageShots.get(where) || (await shotPage(page, state, shotDir, 'install'));
    let manifest = null;
    if (!facts.manifest) {
      add(state, { check: 'install', rule: 'no-manifest', severity: 'high', title: 'No web manifest, so it can’t be added to a home screen as an app', detail: 'There is no <link rel="manifest"> on the start page.', page: where, where: 'head', shot });
    } else {
      try {
        const res = await ctx.request.get(facts.manifest, { timeout: 10000, failOnStatusCode: false });
        if (res.status() >= 400) throw new Error(`answered ${res.status()}`);
        manifest = JSON.parse(await res.text());
      } catch (e) {
        add(state, { check: 'install', rule: 'bad-manifest', severity: 'high', title: 'The web manifest is broken', detail: `${facts.manifest} could not be read: ${shorten(e.message, 80)}.`, page: where, where: facts.manifest, shot });
      }
    }
    if (manifest) {
      const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
      const sizes = (s) => String(s || '').toLowerCase().split(/\s+/);
      for (const want of ['192x192', '512x512']) {
        const icon = icons.find((i) => sizes(i.sizes).includes(want) || (sizes(i.sizes).includes('any') && /svg/.test(i.type || i.src)));
        if (!icon) {
          add(state, { check: 'install', rule: `icon-${want.split('x')[0]}`, severity: 'medium', title: `No ${want.replace('x', '×')} icon in the manifest`, detail: `The manifest lists ${icons.length} icon(s): ${icons.map((i) => i.sizes || '?').join(', ') || 'none'}.`, page: where, where: facts.manifest, shot });
          continue;
        }
        const iconUrl = new URL(icon.src, facts.manifest).href;
        const res = await ctx.request.get(iconUrl, { timeout: 10000, failOnStatusCode: false }).catch(() => null);
        if (!res || res.status() >= 400 || !/image/.test(res.headers()['content-type'] || '')) {
          add(state, { check: 'install', rule: `icon-${want.split('x')[0]}`, severity: 'medium', title: `The ${want.replace('x', '×')} icon is missing`, detail: `${iconUrl} answered ${res ? res.status() : 'nothing'}.`, page: where, where: iconUrl, shot });
        }
      }
      if (!manifest.name && !manifest.short_name) add(state, { check: 'install', rule: 'manifest-name', severity: 'low', title: 'The manifest has no name', detail: 'Add "name" and "short_name".', page: where, where: facts.manifest, shot });
      if (!['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].includes(manifest.display)) add(state, { check: 'install', rule: 'manifest-display', severity: 'low', title: 'It opens in a browser tab, not as an app', detail: `The manifest's "display" is ${manifest.display ? `"${manifest.display}"` : 'missing'}.`, page: where, where: facts.manifest, shot });
    }
    if (!facts.themeColor && !manifest?.theme_color) add(state, { check: 'install', rule: 'theme-color', severity: 'low', title: 'No theme color', detail: 'Neither <meta name="theme-color"> nor the manifest sets one, so the phone’s bars stay plain.', page: where, where: 'head', shot });

    const hasSw = await page.evaluate(() => (navigator.serviceWorker ? Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 5000))]) : false)).catch(() => false);
    if (!hasSw) {
      add(state, { check: 'install', rule: 'no-sw', severity: 'medium', title: 'No service worker, so it can’t open offline', detail: 'No service worker became active within 5 seconds, so there is nothing to show without a connection.', page: where, where: 'navigator.serviceWorker', shot });
    } else {
      await page.reload({ waitUntil: 'load' }).catch(() => {});
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 5000 }).catch(() => {});
      await ctx.setOffline(true);
      let ok = false;
      let offShot = null;
      try {
        await page.reload({ waitUntil: 'load', timeout: 10000 });
        const len = await page.evaluate(() => (document.body ? document.body.innerText.trim().length : 0));
        ok = len > 20;
      } catch {}
      if (!ok) offShot = await shotPage(page, state, shotDir, 'offline');
      await ctx.setOffline(false);
      if (!ok) add(state, { check: 'install', rule: 'offline', severity: 'medium', title: 'Doesn’t open without a connection', detail: 'Ungilt turned the connection off and reloaded: the page did not come back.', page: where, where, shot: offShot || shot });
      else state.notes.push('Opened offline: the service worker served the start page with the connection off.');
    }
  } catch (e) {
    state.notes.push(`Install check stopped early: ${shorten(e.message, 100)}`);
  } finally {
    await ctx.setOffline(false).catch(() => {});
    await page.close().catch(() => {});
  }
}

async function checkBasics(ctx, state, shotDir, start, facts) {
  const where = normalizeUrl(start.href);
  const shot = state.pageShots.get(where) || null;
  if (!facts) return;
  if (!facts.title) add(state, { check: 'basics', rule: 'title', severity: 'high', title: 'No page title', detail: 'The browser tab and search results show the bare address.', page: where, where: 'title', shot });
  else if (GENERIC_TITLES.test(facts.title)) add(state, { check: 'basics', rule: 'title-generic', severity: 'medium', title: `Still has the starter title “${facts.title}”`, detail: 'This is the title the project template came with.', page: where, where: 'title', shot });
  if (!facts.description) add(state, { check: 'basics', rule: 'description', severity: 'medium', title: 'No description', detail: 'There is no <meta name="description">, so search engines and chat apps guess.', page: where, where: 'head', shot });
  if (!facts.ogImage) add(state, { check: 'basics', rule: 'og-image', severity: 'medium', title: 'No social preview image', detail: 'There is no og:image, so links to the app show up as plain text on X, WhatsApp and Slack.', page: where, where: 'head', shot });
  else {
    const imgUrl = new URL(facts.ogImage, start.href).href;
    const res = await ctx.request.get(imgUrl, { timeout: 10000, failOnStatusCode: false }).catch(() => null);
    if (!res) state.notes.push(`The social preview image (${shorten(imgUrl, 80)}) could not be reached from this computer, so it was not checked.`);
    else if (res.status() >= 400) add(state, { check: 'basics', rule: 'og-image-broken', severity: 'medium', title: 'The social preview image is missing', detail: `${imgUrl} answered ${res ? res.status() : 'nothing'}.`, page: where, where: imgUrl, shot });
  }
  if (start.protocol !== 'https:') {
    if (isLocalHost(start.hostname)) state.notes.push('https was not checked: this is a local address.');
    else add(state, { check: 'basics', rule: 'https', severity: 'high', title: 'Not served over https', detail: `${start.origin} uses plain http, so passwords and payments travel in the clear and browsers mark it “Not secure”.`, page: where, where: start.origin, shot });
  }
  // A real 404 page
  const probe = `${start.origin}/ungilt-404-check-${Math.random().toString(36).slice(2, 8)}`;
  const page = await ctx.newPage();
  try {
    const res = await page.goto(probe, { waitUntil: 'load', timeout: 15000 });
    await settle(page);
    const status = res ? res.status() : 0;
    const text = await page.evaluate(() => (document.body ? document.body.innerText : ''));
    const saysNotFound = /(not found|404|doesn.t exist|does not exist|can.t (?:be )?find|cannot (?:be )?find|no such page|page is gone)/i.test(text);
    if (status !== 404 && !saysNotFound) {
      const pshot = await shotPage(page, state, shotDir, 'not-found');
      add(state, { check: 'basics', rule: 'no-404', severity: 'medium', title: 'Wrong addresses don’t show a “not found” page', detail: `A made-up address answered ${status} and shows ${text.trim() ? `“${shorten(text, 60)}”` : 'a blank page'}.`, page: probe, where: probe, shot: pshot });
    } else if (status !== 404) {
      const pshot = await shotPage(page, state, shotDir, 'not-found');
      add(state, { check: 'basics', rule: 'soft-404', severity: 'low', title: 'The “not found” page answers 200, not 404', detail: 'A made-up address shows a not-found message, but tells search engines it is a normal page.', page: probe, where: probe, shot: pshot });
    }
  } catch (e) {
    state.notes.push(`404 check could not run: ${shorten(e.message, 80)}`);
  } finally {
    await page.close().catch(() => {});
  }
  const privacy = state.links.find((l) => /privacy|datenschutz|confidentialit/i.test(l.text + ' ' + l.href));
  if (!privacy) add(state, { check: 'basics', rule: 'privacy', severity: 'medium', title: 'No privacy link', detail: `None of the ${state.pages.length} page(s) Ungilt opened links to a privacy policy.`, page: where, where: 'a[href*=privacy]', shot });
}

function checkSecrets(state) {
  const seen = new Set();
  for (const [url, body] of state.bodies) {
    for (const s of scanSecrets(body.text, url)) {
      if (seen.has(s.fingerprint)) continue;
      seen.add(s.fingerprint);
      add(state, {
        check: 'secrets',
        rule: 'secret',
        severity: s.severity,
        title: `${s.type} is visible to everyone`,
        detail: `Found ${s.masked} in ${body.type === 'document' ? 'the page source' : body.type === 'script' ? 'a script' : 'an API answer'}. The full value is not shown here.`,
        page: body.pageUrl || url,
        where: s.where,
        shot: state.pageShots.get(normalizeUrl(body.pageUrl || url)) || [...state.pageShots.values()][0] || null,
        fix: s.fix,
      });
    }
  }
}

function checkPaywallData(state) {
  const visible = clean(state.visibleText.join(' ')).toLowerCase();
  const already = state.findings.filter((f) => f.rule === 'paywall-hidden').map((f) => clean(f.prose || '').toLowerCase().slice(0, 40));
  const seen = new Set();
  for (const [url, body] of state.bodies) {
    for (const hit of scanPaidContent(body.text, url)) {
      const key = hit.prose.toLowerCase().slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      if (visible.includes(hit.prose.toLowerCase().slice(0, 80))) continue; // already shown to every visitor: not hidden
      if (already.some((a) => a && hit.prose.toLowerCase().startsWith(a))) continue;
      const kind = body.type === 'document' ? 'the page source' : body.type === 'script' ? 'a script every visitor downloads' : 'an API answer every visitor gets';
      add(state, {
        check: 'paywall',
        rule: body.type === 'script' ? 'paywall-bundle' : body.type === 'document' ? 'paywall-source' : 'paywall-api',
        severity: 'critical',
        title: body.type === 'script' ? 'Paid content ships inside the app’s code' : body.type === 'document' ? 'Paid content is in the page source' : 'The server sends paid content to anyone',
        detail: `${hit.chars} characters marked \`${hit.flag}\` are in ${kind}, starting “${firstWords(hit.prose, 10)}”. No sign-in or payment is needed to read them.`,
        page: body.pageUrl || url,
        where: hit.where,
        shot: state.pageShots.get(normalizeUrl(body.pageUrl || url)) || [...state.pageShots.values()][0] || null,
      });
    }
  }
}

function finishConsole(state) {
  const items = [...state.consoleSeen.values()];
  const by = { pageerror: [], console: [], request: [] };
  for (const i of items) by[i.kind].push(i);
  const limit = 6;
  const shotFor = (i) => state.pageShots.get(normalizeUrl(i.page)) || null;
  for (const i of by.pageerror.slice(0, limit)) add(state, { check: 'console', rule: 'pageerror', severity: 'high', title: 'The app crashes with an error', detail: `\`${shorten(i.text, 160)}\`${i.count > 1 ? ` (seen ${i.count} times while checking)` : ''}`, page: i.page, where: i.page, shot: shotFor(i) });
  for (const i of by.console.slice(0, limit)) add(state, { check: 'console', rule: 'console-error', severity: 'medium', title: 'An error is logged in the console', detail: `\`${shorten(i.text, 160)}\`${i.count > 1 ? ` (seen ${i.count} times while checking)` : ''}`, page: i.page, where: i.page, shot: shotFor(i) });
  // Another site that this computer couldn't connect to (its network, a blocker, a hiccup) says nothing
  // about the app. Only an answer from the server (a 404, a 500, a blocked response) or a failure on the
  // app's own site counts. The rest goes in the notes.
  const netOnly = /ERR_(CONNECTION_(CLOSED|RESET|REFUSED|TIMED_OUT|FAILED)|NAME_NOT_RESOLVED|TIMED_OUT|ADDRESS_UNREACHABLE|INTERNET_DISCONNECTED|NETWORK_CHANGED|CERT_[A-Z_]+|SSL_[A-Z_]+|QUIC_PROTOCOL_ERROR|HTTP2_PROTOCOL_ERROR|EMPTY_RESPONSE|PROXY_[A-Z_]+|TUNNEL_CONNECTION_FAILED)/;
  const unreachable = by.request.filter((i) => !i.status && netOnly.test(i.text) && i.url && !sameOrigin(i.url, state.origin));
  by.request = by.request.filter((i) => !unreachable.includes(i));
  const hosts = [...new Set(unreachable.map((i) => new URL(i.url).host))];
  if (hosts.length) state.notes.push(`This computer couldn't connect to ${hosts.join(', ')} while checking, so ${hosts.length === 1 ? 'that request was' : 'those requests were'} not counted as the app's fault.`);
  for (const i of by.request.slice(0, limit)) {
    const minor = /favicon|apple-touch-icon/i.test(i.url || '');
    add(state, { check: 'console', rule: 'failed-request', severity: minor ? 'low' : i.status >= 500 ? 'high' : 'medium', title: i.status ? `A request fails with ${i.status}` : 'A request fails', detail: `\`${shorten(i.text, 160)}\`${i.count > 1 ? ` (seen ${i.count} times while checking)` : ''}`, page: i.page, where: i.url || i.page, shot: shotFor(i) });
  }
  const more = Math.max(0, by.pageerror.length - limit) + Math.max(0, by.console.length - limit) + Math.max(0, by.request.length - limit);
  if (more) state.notes.push(`${more} more console errors or failed requests were seen and not listed.`);
}

function dedupeSkipped(list) {
  const map = new Map();
  for (const s of list) {
    const k = s.text + '|' + s.reason;
    if (!map.has(k)) map.set(k, s);
  }
  return [...map.values()].slice(0, 30);
}
