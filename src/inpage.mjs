// Functions that run inside the page (passed to page.evaluate). They must not use outside variables.
// window.__ungiltSelector is installed by an init script (see util.mjs).

export function enumerateControls(args) {
  const { origin, danger } = args;
  const dangerRe = new RegExp(danger, 'i');
  const sel = window.__ungiltSelector;
  const q = 'a[href], button, [role=button], [role=tab], [role=menuitem], [role=link], summary, [onclick], input[type=button], input[type=submit], input[type=reset]';
  // The back of a flip card, turned away, is not on screen even though it has a size.
  const facingAway = (el) => {
    let a = el;
    while (a && a !== document.documentElement && getComputedStyle(a).backfaceVisibility !== 'hidden') a = a.parentElement;
    if (!a || a === document.documentElement) return false;
    let sign = 1;
    for (let b = a; b && b !== document.documentElement; b = b.parentElement) {
      const t = getComputedStyle(b).transform;
      if (!t || t === 'none') continue;
      const m = t.match(/matrix(3d)?\(([^)]+)\)/);
      if (m && parseFloat(m[2].split(',')[0]) < 0) sign = -sign;
    }
    return sign < 0;
  };
  const out = [];
  const seenEls = new Set();
  for (const el of document.querySelectorAll(q)) {
    if (seenEls.has(el)) continue;
    // Skip a control nested inside another control: the outer one is the one people tap.
    const outer = el.parentElement && el.parentElement.closest(q);
    if (outer) continue;
    seenEls.add(el);
    const r = el.getBoundingClientRect();
    const visible = r.width > 0 && r.height > 0 && (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
    if (!visible || facingAway(el)) continue;
    const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.value || el.querySelector('img[alt]')?.alt || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const rawHref = el.tagName === 'A' ? (el.getAttribute('href') || '').trim() : '';
    const emptyHref = el.tagName === 'A' && /^(#|javascript:\s*(void\(0\))?;?)?$/i.test(rawHref);
    const item = { sel: sel(el), text: label, tag: el.tagName.toLowerCase(), kind: 'click', reason: '', emptyHref };
    const disabled = el.disabled || el.getAttribute('aria-disabled') === 'true';
    if (disabled) {
      item.kind = 'skip';
      item.reason = 'disabled';
    } else if (dangerRe.test(label) || dangerRe.test(el.getAttribute('aria-label') || '')) {
      item.kind = 'skip';
      item.reason = 'could pay, post, send or delete';
    } else if (el.closest('form') && ((el.tagName === 'BUTTON' && (el.getAttribute('type') || 'submit').toLowerCase() === 'submit') || (el.tagName === 'INPUT' && el.type === 'submit'))) {
      item.kind = 'skip';
      item.reason = 'submits a form';
    } else if (el.tagName === 'A' && el.hasAttribute('href')) {
      const raw = el.getAttribute('href').trim();
      if (/^(mailto|tel|sms):/i.test(raw)) {
        item.kind = 'skip';
        item.reason = 'opens email or phone';
      } else if (/^javascript:/i.test(raw) || raw === '' || raw.startsWith('#')) {
        item.kind = 'click';
      } else {
        let url;
        try {
          url = new URL(raw, location.href);
        } catch {
          url = null;
        }
        if (!url || !/^https?:$/.test(url.protocol)) {
          item.kind = 'skip';
          item.reason = 'not a web link';
        } else if (url.origin !== origin) {
          item.kind = 'external';
          item.href = url.href;
        } else if (url.pathname === location.pathname && url.search === location.search) {
          // A link to the page you are on (the logo on the home page): nothing to do is the right answer.
          item.kind = 'click';
          item.samePage = true;
        } else if (el.hasAttribute('download')) {
          item.kind = 'skip';
          item.reason = 'downloads a file';
        } else {
          url.hash = '';
          item.kind = 'nav';
          item.href = url.href;
        }
      }
    }
    out.push(item);
  }
  return out;
}

export function allLinks(origin) {
  const out = [];
  for (const a of document.querySelectorAll('a[href]')) {
    let url;
    try {
      url = new URL(a.getAttribute('href'), location.href);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    url.hash = '';
    out.push({ href: url.href, sameSite: url.origin === origin, text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80), sel: window.__ungiltSelector(a) });
  }
  return out;
}

export function startWatch() {
  window.__ungiltMut = 0;
  if (window.__ungiltObs) window.__ungiltObs.disconnect();
  window.__ungiltObs = new MutationObserver((m) => {
    window.__ungiltMut += m.length;
  });
  window.__ungiltObs.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
}

export function readWatch() {
  return window.__ungiltMut || 0;
}

export function codeText() {
  const sel = window.__ungiltSelector;
  const patterns = [
    ['template', /\$\{[^}\n]{0,60}\}/],
    ['mustache', /\{\{[^}\n]{0,60}\}\}/],
    ['erb', /<%=?[^%\n]{0,60}%>/],
    ['object', /\[object (?:Object|Promise|Array|HTMLElement|HTML\w*Element)\]/],
    ['undefined', /(?:^|[^\w$-])undefined(?:[^\w$-]|$)/],
    ['NaN', /(?:^|[^\w$])NaN(?:[^\w$]|$)/],
    ['null', /^\s*null\s*$/],
  ];
  const out = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const el = n.parentElement;
    if (!el || el.closest('code,pre,script,style,noscript,textarea,kbd,samp,template,var')) continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const text = n.textContent;
    for (const [rule, re] of patterns) {
      const m = text.match(re);
      if (!m) continue;
      const s = sel(el);
      const key = rule + '|' + s;
      if (seen.has(key)) continue;
      seen.add(key);
      const at = m.index;
      out.push({ rule, sel: s, match: m[0].trim(), context: text.slice(Math.max(0, at - 30), at + m[0].length + 30).replace(/\s+/g, ' ').trim() });
    }
  }
  for (const el of document.querySelectorAll('input[placeholder], input[value], img[alt], [aria-label]')) {
    for (const attr of ['placeholder', 'value', 'alt', 'aria-label']) {
      const v = el.getAttribute(attr);
      if (v && /(\$\{[^}]*\}|\{\{[^}]*\}\}|\[object Object\]|^undefined$|^NaN$)/.test(v)) {
        if (el.checkVisibility && !el.checkVisibility()) continue;
        out.push({ rule: 'attribute', sel: sel(el), match: v.slice(0, 60), context: attr + '="' + v.slice(0, 80) + '"' });
      }
    }
  }
  if (/(\$\{|\{\{|undefined|\[object Object\]|NaN)/.test(document.title)) out.push({ rule: 'title', sel: 'title', match: document.title, context: 'Tab title: ' + document.title });
  return out;
}

export function phoneFit() {
  const sel = window.__ungiltSelector;
  // clientWidth is the phone's width even when Chrome zooms out to fit a too-wide page.
  const W = document.documentElement.clientWidth || window.innerWidth;
  const res = { viewportMeta: !!document.querySelector('meta[name="viewport"]'), width: W, overflow: 0, culprits: [], smallText: [], smallTextCount: 0, smallTaps: [], smallTapCount: 0 };
  const docW = Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0);
  const clipped = [document.documentElement, document.body].some((el) => el && /hidden|clip/.test(getComputedStyle(el).overflowX));
  const canScrollX = !clipped;
  if (docW > W + 2 && canScrollX) {
    res.overflow = docW;
    const all = Array.from(document.body.querySelectorAll('*'));
    const over = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > W + 2;
    };
    for (const el of all) {
      if (!over(el)) continue;
      const p = el.parentElement;
      if (p && p !== document.body && over(p)) continue;
      // inside its own scroll box is fine
      let scroller = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') {
          scroller = true;
          break;
        }
      }
      if (scroller) continue;
      res.culprits.push({ sel: sel(el), width: Math.round(el.getBoundingClientRect().width) });
      if (res.culprits.length >= 3) break;
    }
  }
  const small = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || el.closest('script,style,noscript,template,svg')) continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < 12 && !small.has(el)) small.set(el, size);
  }
  res.smallTextCount = small.size;
  res.smallText = Array.from(small.entries()).slice(0, 5).map(([el, size]) => ({ sel: sel(el), size: Math.round(size * 10) / 10, text: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) }));
  const taps = [];
  const q = 'a[href], button, [role=button], [role=tab], [role=menuitem], summary, input:not([type=hidden]), select, textarea';
  for (const el of document.querySelectorAll(q)) {
    if (el.parentElement && el.parentElement.closest(q)) continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') {
      // A link inside a sentence is exempt (WCAG 2.5.8 inline exception).
      const p = el.parentElement;
      const hasText = p && Array.from(p.childNodes).some((c) => c !== el && c.nodeType === 3 && c.textContent.trim().length > 1);
      if (hasText) continue;
    }
    // Too small for a thumb: under 24 px either way (the WCAG 2.2 minimum), or under 44 px both ways
    // (a small icon). A wide text link 24-43 px tall is easy to hit, so it is not counted.
    if (r.width < 24 || r.height < 24 || (r.width < 44 && r.height < 44)) taps.push({ sel: sel(el), w: Math.round(r.width), h: Math.round(r.height), text: (el.innerText || el.getAttribute('aria-label') || el.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 30) });
  }
  res.smallTapCount = taps.length;
  res.smallTaps = taps.slice(0, 5);
  return res;
}

export async function coveredByBars() {
  const sel = window.__ungiltSelector;
  const H = window.innerHeight;
  const W = window.innerWidth;
  const findBars = () =>
    Array.from(document.body.querySelectorAll('*'))
      .filter((el) => {
        const cs = getComputedStyle(el);
        return cs.position === 'fixed' || cs.position === 'sticky';
      })
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter((b) => b.r.height > 0 && b.r.height < H * 0.4 && b.r.width > W * 0.5 && (!b.el.checkVisibility || b.el.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
  const wait = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 250)));
  const out = [];
  const scan = (bars, where) => {
    for (const el of document.body.querySelectorAll('*')) {
      if (bars.some((b) => b.el.contains(el) || el.contains(b.el))) continue;
      const own = Array.from(el.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim().length > 1);
      const interactive = el.matches('a[href], button, input, select, textarea, [role=button]');
      if (!own && !interactive) continue;
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > H) continue;
      const cx = Math.min(W - 1, Math.max(0, r.left + r.width / 2));
      const cy = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top) && bars.some((b) => b.el.contains(top))) {
        out.push({ where, sel: sel(el), bar: sel(bars.find((b) => b.el.contains(top)).el), text: (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40) });
        if (out.length >= 3) return;
      }
    }
  };
  window.scrollTo(0, document.documentElement.scrollHeight);
  await wait();
  const bottomBars = findBars().filter((b) => b.r.bottom >= H - 2 && b.r.top > H / 2);
  if (bottomBars.length) scan(bottomBars, 'bottom');
  window.scrollTo(0, 0);
  await wait();
  const topBars = findBars().filter((b) => b.r.top <= 2 && b.r.bottom < H / 2);
  if (topBars.length && out.length < 3) scan(topBars, 'top');
  return out;
}

export function paywallDom() {
  const sel = window.__ungiltSelector;
  const markerRe = /(members?[ -]only|subscribers?[ -]only|for (?:paid )?members|premium|unlock|upgrade to (?:read|continue|unlock|access)|subscribe to (?:read|continue|unlock|access)|become a (?:member|subscriber)|join to (?:read|unlock|continue)|paid (?:members|subscribers|plan)|is locked|🔒)/i;
  const attrRe = /(premium|paywall|locked|members?[-_]?only|paid|gated|subscriber|vip)/i;
  let marker = null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const el = n.parentElement;
    if (!el || el.closest('script,style,noscript,template')) continue;
    if (!markerRe.test(n.textContent)) continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    marker = { sel: sel(el), text: n.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) };
    break;
  }
  const hiddenHow = (el) => {
    // A switched-off screen first: a fade inside it is stuck at its start, which is not a hiding trick.
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.display === 'none') return 'hidden with display:none';
      if (cs.visibility === 'hidden') return 'hidden with visibility:hidden';
    }
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (parseFloat(cs.opacity) < 0.15) return 'made see-through (opacity)';
      if (/blur\(/.test(cs.filter)) return 'blurred';
      if (cs.color && /rgba\(.*,\s*0\)$/.test(cs.color) && a === el) return 'see-through text';
    }
    const cs = getComputedStyle(el);
    if ((cs.overflow === 'hidden' || cs.overflowY === 'hidden' || cs.overflow === 'clip') && el.scrollHeight - el.clientHeight > 80 && el.clientHeight < el.scrollHeight * 0.6) return 'cut off with a short height';
    const r = el.getBoundingClientRect();
    if (r.right < -500 || r.left > window.innerWidth + 2000) return 'moved off screen';
    return null;
  };
  const flagged = (el) => {
    for (let a = el, i = 0; a && a !== document.body && i < 6; a = a.parentElement, i++) {
      const bits = [a.id, typeof a.className === 'string' ? a.className : '', ...Array.from(a.attributes).filter((x) => x.name.startsWith('data-') || x.name.startsWith('aria-')).map((x) => x.name + '=' + x.value)].join(' ');
      if (attrRe.test(bits)) return true;
    }
    return false;
  };
  // A locked feature's sales note ("Your plan is private to you. Join to begin. See membership") is not
  // paid content. Take away headings, buttons, links and sentences that sell; what is left is the content.
  const salesRe = /\b(join|sign ?up|sign ?in|log ?in|subscribe|subscription|membership|members?\b|member[- ]only|unlock|upgrade|premium|vip|plans?\b|pricing|price|trial|buy|purchase|get access|private to you|only for|available (?:to|for|on)|held for|is locked|locked|see (?:the )?(?:plans?|membership|pricing))\b/i;
  const contentLeft = (el) => {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('h1,h2,h3,h4,h5,h6,button,a,[role=button],label,small').forEach((x) => x.remove());
    clone.querySelectorAll('p,li,div,blockquote,dd,dt,td,section,article,span').forEach((b) => b.append('\n'));
    return (clone.textContent || '')
      .split(/(?<=[.!?])\s+|\n+/)
      .map((t) => t.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .filter((s) => !salesRe.test(s))
      .join(' ')
      .trim();
  };
  const isTeaser = (el, text) => text.length < 900 && salesRe.test(text) && contentLeft(el).length < 160;
  const cands = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('script,style,noscript,template,svg,nav,header,footer,dialog,[role=dialog],[aria-modal=true]')) continue;
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (text.length < 140 || text.split(' ').length < 20) continue;
    const linkText = Array.from(el.querySelectorAll('a')).reduce((s, a) => s + a.textContent.length, 0);
    if (linkText > text.length * 0.5) continue;
    const how = hiddenHow(el);
    if (!how) continue;
    if (!marker && !flagged(el)) continue;
    if (isTeaser(el, text)) continue;
    cands.push({ el, sel: sel(el), how, chars: text.length, start: text.split(' ').slice(0, 9).join(' ') });
  }
  // keep the innermost: drop candidates that contain another candidate with most of the text
  const keep = cands.filter((c) => !cands.some((d) => d !== c && c.el.contains(d.el) && d.chars > c.chars * 0.7));
  // Paid audio or video: a recording whose file address sits in the page inside a hidden part marked as paid.
  // (A free recording in a switched-off tab is not this: the part must be marked paid, locked, premium or the like.)
  const media = [];
  for (const m of document.body.querySelectorAll('audio, video, source')) {
    const src = m.getAttribute('src') || m.getAttribute('data-src') || '';
    if (!src || /^(blob:|data:)/.test(src)) continue;
    const owner = m.tagName === 'SOURCE' ? m.parentElement : m;
    const how = hiddenHow(owner);
    if (!how || !flagged(owner)) continue;
    let url = src;
    try {
      url = new URL(src, location.href).href;
    } catch {}
    if (media.some((x) => x.url === url)) continue;
    media.push({ sel: sel(owner), how, url, kind: (owner.tagName || 'audio').toLowerCase() });
  }
  return { marker, hidden: keep.slice(0, 5).map(({ el, ...rest }) => rest), media: media.slice(0, 5) };
}

export function pageFacts() {
  const meta = (q) => document.querySelector(q)?.getAttribute('content') || null;
  return {
    title: document.title.trim(),
    description: meta('meta[name="description"]'),
    ogImage: meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]') || meta('meta[property="twitter:image"]'),
    ogTitle: meta('meta[property="og:title"]'),
    manifest: document.querySelector('link[rel~="manifest"]')?.href || null,
    themeColor: meta('meta[name="theme-color"]'),
    lang: document.documentElement.getAttribute('lang'),
    text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim(),
  };
}

export function highlight(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  el.setAttribute('data-ungilt-outline', el.style.outline || '');
  el.style.outline = '3px solid #ff3b5c';
  el.style.outlineOffset = '2px';
  return true;
}

export function unhighlight(selector) {
  const el = document.querySelector(selector);
  if (!el) return;
  el.style.outline = el.getAttribute('data-ungilt-outline') || '';
  el.style.outlineOffset = '';
  el.removeAttribute('data-ungilt-outline');
}

// What screen is showing? Apps that switch screens with buttons keep the same address,
// so the screen is told apart by its headings (or, without headings, by its opening text).
// Bars, menus and open sheets are left out, so the same screen gives the same answer.
export function screenSig() {
  const skip = 'nav, header, footer, [role="navigation"], [role="tablist"], [role="dialog"], [aria-modal="true"], dialog';
  const shown = (el) => {
    if (el.closest(skip)) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const heads = [...document.querySelectorAll('h1, h2, [role="heading"]')].filter(shown).map((h) => h.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4);
  let label = heads[0] || '';
  let key = heads.join(' | ');
  if (!key) {
    const root = document.querySelector('main') || document.body;
    const clone = root.cloneNode(true);
    clone.querySelectorAll(skip).forEach((n) => n.remove());
    const text = (clone.innerText || clone.textContent || '').replace(/\s+/g, ' ').trim();
    key = text.slice(0, 160);
    label = text.slice(0, 40);
  }
  return { key, label, text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim() };
}

// Is the control hidden by one of its own containers (cut off by a collapsed card), not by an overlay?
export function clippedByOwnBox(selector) {
  // The back of a flip card, turned away, is not on screen even though it has a size.
  const facingAway = (el) => {
    let a = el;
    while (a && a !== document.documentElement && getComputedStyle(a).backfaceVisibility !== 'hidden') a = a.parentElement;
    if (!a || a === document.documentElement) return false;
    let sign = 1;
    for (let b = a; b && b !== document.documentElement; b = b.parentElement) {
      const t = getComputedStyle(b).transform;
      if (!t || t === 'none') continue;
      const m = t.match(/matrix(3d)?\(([^)]+)\)/);
      if (m && parseFloat(m[2].split(',')[0]) < 0) sign = -sign;
    }
    return sign < 0;
  };
  const el = document.querySelector(selector);
  if (!el) return false;
  if (facingAway(el)) return true;
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (hit && hit !== el && !el.contains(hit) && hit.contains(el)) return true;
  for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (!/hidden|clip|auto|scroll/.test(cs.overflow + cs.overflowY)) continue;
    const b = a.getBoundingClientRect();
    if (r.top >= b.bottom - 2 || r.bottom <= b.top + 2) return true;
  }
  return false;
}

// Has the page shown anything yet? Counted from the page itself: readable text, headings, form fields,
// buttons and large pictures outside pop-ups, banners and anything pinned to the screen (a cookie bar or
// a "Share your feedback" box is not the app). A sign-in wall counts as loaded: it has a form and a button.
export function loadState() {
  const overlay = 'dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[class*=cookie i],[id*=cookie i],[class*=consent i],[id*=consent i],[class*=toast i],[class*=feedback i],[id*=feedback i]';
  const spinnerSel = '[role=progressbar],[aria-busy=true],[class*=spinner i],[class*=spin i],[class*=loader i],[class*=loading i],[class*=skeleton i]';
  const pinned = new Map();
  const isPinned = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      if (pinned.has(a)) return pinned.get(a);
      const p = getComputedStyle(a).position;
      if (p === 'fixed' || p === 'sticky') {
        pinned.set(a, true);
        return true;
      }
    }
    return false;
  };
  const shown = (el) => {
    if (!el || el.closest(overlay) || el.closest(spinnerSel) || isPinned(el)) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    // Judged on the first screen: a loaded app shows something there. Text parked off screen
    // (a widget's labels, measuring boxes) is not the app showing up.
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  };
  let text = 0;
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode()) && text < 400) {
    const t = n.textContent.replace(/\s+/g, ' ').trim();
    if (!t || n.parentElement?.closest('script,style,noscript,template')) continue;
    if (shown(n.parentElement)) text += t.length;
  }
  const count = (q, f = () => true) => [...document.querySelectorAll(q)].filter((el) => shown(el) && f(el)).length;
  const headings = count('h1,h2,h3,[role=heading]', (h) => h.innerText.trim().length > 1);
  const fields = count('input:not([type=hidden]),select,textarea');
  const controls = count('a[href],button,[role=button]', (b) => (b.innerText || b.getAttribute('aria-label') || '').trim().length > 0);
  const media = count('img,video,canvas,svg', (m) => {
    const r = m.getBoundingClientRect();
    return r.width >= 200 && r.height >= 150;
  });
  const spinner = [...document.querySelectorAll(spinnerSel)].some((s) => {
    if (s.checkVisibility && !s.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = s.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  const loaded = text >= 60 || headings >= 1 || fields >= 1 || controls >= 3 || media >= 1;
  return { blank: !loaded, spinner, text, headings, fields, controls, media };
}
