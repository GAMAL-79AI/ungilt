// A small robots.txt reader: groups for "*" and "ungilt", Allow/Disallow with * and $.

export function parseRobots(text, agent = 'ungilt') {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!current) continue;
      if (key === 'allow' || key === 'disallow') current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules).filter((r) => r.path !== '' || r.allow === false);
  return {
    allowed(pathname) {
      let best = null;
      for (const r of rules) {
        if (r.path === '') continue; // "Disallow:" with nothing means allow all
        if (matches(r.path, pathname)) {
          if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
        }
      }
      return best ? best.allow : true;
    },
  };
}

function matches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp('^' + body.split('*').map(escape).join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}

function escape(s) {
  return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

export async function loadRobots(request, origin) {
  try {
    const res = await request.get(origin + '/robots.txt', { timeout: 8000, failOnStatusCode: false });
    if (res.status() >= 400) return { found: false, allowed: () => true };
    const text = await res.text();
    return { found: true, ...parseRobots(text) };
  } catch {
    return { found: false, allowed: () => true };
  }
}
