# Ungilt launch: draft for the owner

Nothing here is posted or published. Every number below comes from Ungilt's own runs on the three test apps in `fixtures/` (16 Dec 2026). None comes from real customers or real apps, and the thread says so.

## Before posting (owner decides)

1. Reserve the name: npm package `ungilt`, a GitHub org or repo (for example `79elements/ungilt`), maybe the X handle. All three were free on 16 Dec 2026.
2. Fill in the GitHub link in the README's MCP and npm instructions once the repo exists, and publish to npm (`npm publish`). Until then `npx ungilt` and `npx -p ungilt ungilt-mcp` will not work for anyone else.
3. Optional: run it on two or three apps whose owners say yes, to have real (named, approved) examples. The thread below doesn't need them.
4. The tagline “Most AI-built apps are gilt” is a claim we have no count for. Keep it as a tagline (it reads as an opinion), or use “A lot of AI-built apps are gilt” until there is data.
5. Attach `docs/demo.gif` to post 1 and the three cards (`docs/card-24k.png`, `docs/card-14k.png`, `docs/card-gilt.png`) to post 3.

## Draft X thread

**1/**
Most AI-built apps are gilt: a thin layer of gold over unfinished work.

Today we're open-sourcing Ungilt, a free tool that shows what's underneath.

`npx ungilt your-app.com`

[demo.gif]

**2/**
It opens your app in a real browser at phone and computer size, taps every button and link it can reach, and reads what your app sends to every visitor.

Then it grades it like gold: 24k, 22k, 18k, 14k, 9k, or gilt.

**3/**
We built three test apps to prove it works.

A clean course app: 24k, 100 of 100.
A habit tracker with dead buttons and a crash: 14k, 68.
A polished membership app: gilt, 51. It looks finished. It isn't.

[3 cards]

**4/**
The headline check: paywall leaks.

On the membership test app, Ungilt found the “members only” lesson sitting in the page under a blur, three paid lessons inside the app's code, and an API handing two more to anyone who asked.

No sign-in needed to read any of it.

**5/**
It also looks for secret keys shipped to the browser: Stripe secret keys, OpenAI and Anthropic keys, Supabase service-role keys and more.

It found three in that test app. It reports the type and where it is, masked. It never prints the key.

**6/**
And the things that make an app feel unfinished:

- buttons that do nothing (4 on the habit tracker)
- links to missing pages
- `${user.name}`, `undefined`, `NaN`, `[object Object]` on screen
- content stuck under the bottom bar
- console crashes and failed requests

**7/**
Every finding comes with the page, the exact element or file, a screenshot, and a fix in plain English you can paste back into your builder.

The card is ready to share. The report is Markdown and JSON, so it drops into CI with `--fail-under 18k`.

**8/**
It's safe to point at a live app: it follows robots.txt, stays on your site, never submits forms, and blocks every POST, PUT, PATCH and DELETE before it leaves the browser.

No AI calls. No account. Free and MIT.

**9/**
Using Claude Code, Cursor or Claude Desktop? Ungilt is also an MCP server. Ask “ungilt my app” and you get the grade, the fixes and the card in the chat.

**10/**
Ungilt comes from a habit at 79 Elements: before an app ships, we check that it is really finished. Now that check is free for any app.

Gold is element 79.

github.com/GAMAL-79AI/ungilt · 79elements.com

## Real numbers used above (from `npm test`, 17 Dec 2026)

| Test app | Grade | Score | Pages | Taps | Findings |
|---|---|---:|---:|---:|---|
| `golden` (Slow Bread) | 24k | 100 | 4 | 8 | none |
| `gilt-broken` (Habitly) | 14k | 68 | 3 | 7 | 4 dead controls, 1 broken link, 1 crash, 2 failed requests, 1 console error, sideways scrolling, content under the bottom bar, small text, small tap targets, 4 install findings, broken social image |
| `gilt-members` (Stillwater) | gilt (capped by a paywall leak) | 51 | 3 | 4 | 8 paywall leaks (2 hidden in the page, 1 hidden paid recording, 3 in the app's code, 2 in an API answer), 3 secret keys, 4 kinds of code text on screen, 5 basics, no service worker |

The secret keys in the test app are fake, put together by the test server at run time.
