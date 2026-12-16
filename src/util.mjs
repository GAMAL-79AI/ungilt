import crypto from 'node:crypto';

export function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

export function normalizeUrl(u) {
  const url = new URL(u);
  url.hash = '';
  return url.toString();
}

export function isLocalHost(hostname) {
  return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1|0\.0\.0\.0)$/i.test(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.test');
}

export function hash(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

export function shorten(text, max = 80) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

export function firstWords(text, n = 8) {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ');
  return words.slice(0, n).join(' ') + (words.length > n ? ' …' : '');
}

// Mask a secret: keep a short, well-known prefix and the length. Never the full value.
export function maskSecret(value, prefixLen = 8) {
  const v = String(value);
  const keep = Math.min(prefixLen, Math.max(3, Math.floor(v.length / 6)));
  return `${v.slice(0, keep)}${'•'.repeat(8)} (${v.length} characters)`;
}

export function lineCol(text, index) {
  let line = 1;
  let last = -1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      last = i;
    }
  }
  return { line, col: index - last };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs inside the page: a short, stable CSS selector for an element.
export const SELECTOR_FN = `
window.__ungiltSelector = function (el) {
  if (!(el instanceof Element)) return '';
  if (el.id && /^[A-Za-z][\\w-]*$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) return '#' + el.id;
  const parts = [];
  let node = el;
  while (node && node.nodeType === 1 && node !== document.documentElement) {
    let part = node.tagName.toLowerCase();
    if (node.id && /^[A-Za-z][\\w-]*$/.test(node.id) && document.querySelectorAll('#' + node.id).length === 1) {
      parts.unshift('#' + node.id);
      break;
    }
    const parent = node.parentElement;
    if (parent) {
      const same = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
      if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')';
    }
    parts.unshift(part);
    node = parent;
  }
  return parts.join(' > ');
};
`;
