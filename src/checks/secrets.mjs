import { lineCol, maskSecret } from '../util.mjs';

// Each rule: what it is, how bad, how many characters of the start are safe to show.
const RULES = [
  { type: 'Stripe secret key', re: /\b(sk_live_[0-9a-zA-Z]{20,})\b/g, severity: 'critical', keep: 8, fix: 'Roll this key now in the Stripe dashboard (Developers → API keys), then move every call that uses it to your server or a server function. The browser should only ever see the publishable key (pk_live_...).' },
  { type: 'Stripe test secret key', re: /\b(sk_test_[0-9a-zA-Z]{20,})\b/g, severity: 'high', keep: 8, fix: 'Roll this test key in the Stripe dashboard and keep secret keys on the server, even in test mode: the same code will ship with the live key later.' },
  { type: 'Stripe restricted key', re: /\b(rk_(?:live|test)_[0-9a-zA-Z]{20,})\b/g, severity: 'critical', keep: 8, fix: 'Roll this restricted key in the Stripe dashboard and call Stripe from your server instead of the browser.' },
  { type: 'Anthropic API key', re: /\b(sk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{20,})/g, severity: 'critical', keep: 10, fix: 'Delete this key in the Anthropic Console now (anyone can spend on it), make a new one, and call the API only from your server.' },
  { type: 'OpenAI API key', re: /\b(sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,})/g, severity: 'critical', keep: 8, fix: 'Revoke this key on the OpenAI platform now (anyone can spend on it), make a new one, and call the API only from your server.' },
  { type: 'OpenAI API key', re: /\b(sk-[A-Za-z0-9]{40,})\b/g, severity: 'critical', keep: 3, fix: 'Revoke this key on the OpenAI platform now (anyone can spend on it), make a new one, and call the API only from your server.' },
  { type: 'Supabase secret key', re: /\b(sb_secret_[A-Za-z0-9_-]{20,})/g, severity: 'critical', keep: 10, fix: 'Rotate this key in Supabase (Project Settings → API keys). The browser should only use the publishable key, with Row Level Security on every table.' },
  { type: 'Supabase service-role key', re: /\b(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g, severity: 'critical', keep: 6, jwtRole: 'service_role', fix: 'This key skips every Row Level Security rule: anyone can read and change your whole database. Roll the JWT secret in Supabase now and use the anon key in the browser.' },
  { type: 'AWS access key', re: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g, severity: 'high', keep: 4, fix: 'Deactivate this access key in AWS IAM, check CloudTrail for use you did not make, and give the browser short-lived, narrow credentials instead.' },
  { type: 'GitHub token', re: /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/g, severity: 'critical', keep: 4, fix: 'Revoke this token in GitHub (Settings → Developer settings) and keep tokens on the server.' },
  { type: 'SendGrid API key', re: /\b(SG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{40,})\b/g, severity: 'critical', keep: 3, fix: 'Delete this key in SendGrid now (anyone can send mail as you) and send email only from your server.' },
  { type: 'Private key', re: /(-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----)/g, severity: 'critical', keep: 0, fix: 'Treat this private key as public now: replace it everywhere it is used and never ship key files with the app.' },
];

function jwtRole(token) {
  try {
    const payload = token.split('.')[1];
    const json = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return json.role || null;
  } catch {
    return null;
  }
}

// Returns findings without ever keeping the full value.
export function scanSecrets(text, source) {
  const out = [];
  const seen = new Set();
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(text))) {
      const value = m[1];
      if (rule.jwtRole && jwtRole(value) !== rule.jwtRole) continue;
      if (rule.type === 'OpenAI API key' && value.startsWith('sk-ant')) continue;
      const key = rule.type + value.length + value.slice(0, rule.keep) + value.slice(-3);
      if (seen.has(key)) continue;
      seen.add(key);
      const { line, col } = lineCol(text, m.index);
      out.push({
        type: rule.type,
        severity: rule.severity,
        masked: rule.keep ? maskSecret(value, rule.keep) : '-----BEGIN … PRIVATE KEY-----',
        where: `${source} (line ${line}, column ${col})`,
        fix: rule.fix,
        fingerprint: key.replace(value.slice(-3), ''),
      });
    }
  }
  return out;
}
