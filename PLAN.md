# Ungilt: build plan (16 Dec 2026)

Ungilt checks whether a web app built with AI tools is really finished, or only gilt.
It is a free, MIT-licensed marketing repo for 79 Elements. Written fresh; it shares no code
or design with the 79 Elements studio.

## Shape

- `npx ungilt <url>`: Playwright, headless Chromium, phone (390×844) and computer (1280×800).
- Output folder (default `./ungilt-report/`): `report.md`, `report.json`, `card.png` (1200×675), `shots/`.
- `ungilt-mcp`: an MCP server over stdio with one tool, `ungilt`, for Claude Code, Cursor and Claude Desktop.
- No AI calls, no account, no network calls except to the site being checked.

## Crawl rules

- Same origin only. robots.txt is read first and followed (`*` and `ungilt` groups).
- Limits: 12 pages, 30 clicks a page, 150 clicks in all, 60 link checks (all changeable).
- Never sends POST, PUT, PATCH or DELETE (they are blocked at the network level and listed).
- Never clicks controls named like pay, buy, checkout, subscribe, delete, remove, post, publish,
  send, log out; never clicks a submit button inside a form; never follows outside links.

## Eight checks (weight in the score)

1. Paywall leaks (20): paid text hidden in the page (blurred, display:none, clipped) or sent in
   scripts and API answers next to a paid flag (`premium: true`, `locked: true`...).
2. Leaked code text (10): `${...}`, `{{ }}`, `undefined`, `NaN`, `[object Object]`, `null` on screen.
3. Dead controls (15): clicks that change nothing (no navigation, no DOM change, no request, no
   visible change), controls that can't be tapped, and same-site links that answer 400 or more.
4. Console errors and failed requests (10).
5. Phone fit (12): sideways scrolling, viewport tag, text under 12 px, tap targets under 44 px,
   content left under fixed bars at the end of the scroll.
6. Installable (8): manifest, 192 and 512 icons, service worker, opens offline, theme color.
7. Exposed secrets (15): Stripe secret and restricted keys, OpenAI and Anthropic keys, Supabase
   service-role keys, AWS, GitHub tokens, private keys. Masked; the full value is never printed.
8. Basics (10): title, description, social image, https, a real 404 page, a privacy link.

Each finding has a severity (critical 100, high 25, medium 10, low 4 points off that check),
the page URL, a selector or file URL, a fix in plain English, and a screenshot.

## Grade

Score 0–100 is turned into karats (score × 24 ÷ 100), like the purity of gold:
24k (23+ karats), 18k, 14k, 9k, or gilt (under 9 karats). A paywall leak or an exposed
secret caps the grade at gilt, whatever else is right.

## Fixtures

- `fixtures/golden`: a clean course app (should be 24k).
- `fixtures/gilt-members`: paywall leaks, secrets, code text, weak basics.
- `fixtures/gilt-broken`: dead controls, broken link, console errors, failed requests, phone
  fit, not installable.
Fake keys are put together by the fixture server at run time, so no key-shaped text is in the repo.

## Not now (owner's call)

- `--explain` with the user's own AI key: left out of 0.1 so the tool makes no AI calls at all.
- No GitHub repo, no npm publish, no posts until the owner says yes.
