# Ungilt

**Most AI-built apps are gilt. Ungilt shows what's underneath.**

Point it at a web app made with Lovable, Bolt, Replit, v0, Cursor or anything else. Ungilt opens it in a real browser at phone and computer size, taps every button and link it can reach, reads what the app sends to every visitor, and grades it like gold.

```
npx ungilt https://your-app.example.com
```

![Ungilt checking a test app](docs/demo.gif)

No AI calls, no account, nothing to pay. It runs on your machine.

Until it is on npm, run it straight from GitHub:

```
npx github:GAMAL-79AI/ungilt https://your-app.example.com
```

## Why gilt?

Gilt is a thin layer of gold over cheap metal. Many apps built from a prompt are like that: a polished first screen over a paywall that anyone can read in the page source, buttons wired to nothing, and a secret key shipped to every visitor. It looks finished until someone taps the wrong thing. Ungilt strips the gold layer and shows you the metal, with a screenshot and a plain-English fix for every problem, so you can find out before your members do.

## The grade

Your score (0 to 100) is turned into karats, the parts of gold in 24:

| Grade | Karats | Score | Means |
|---|---|---|---|
| **24k** | 23 or more | 96+ | Solid gold, all the way through. |
| **22k** | 22 or more | 92+ | Finished, a couple of small things left. |
| **18k** | 18 or more | 75+ | Finished, with a few rough edges. |
| **14k** | 14 or more | 59+ | Works, but people will hit problems. |
| **9k** | 9 or more | 38+ | More base metal than gold. |
| **gilt** | under 9 | under 38 | A thin gold layer over unfinished work. |

A paywall leak or an exposed secret makes it **gilt**, whatever else is right: those are the two problems that cost real money.

| 24k | 14k | gilt |
|---|---|---|
| ![24k card](docs/card-24k.png) | ![14k card](docs/card-14k.png) | ![gilt card](docs/card-gilt.png) |

All three cards come from the test apps in [`fixtures/`](fixtures).

## The eight checks

| Check | Weight | What it looks for |
|---|---:|---|
| Paywall leaks | 20 | Paid or members-only text that is already in the page (blurred, hidden, cut off), in the app's scripts, or in API answers sent to visitors who haven't paid. |
| Leaked code text | 10 | `${...}`, `{{ }}`, `undefined`, `NaN`, `null` and `[object Object]` on screen. |
| Dead controls | 15 | Buttons, tabs and links that do nothing when tapped (no new page, no change on screen, no request), controls covered by something else, and links to missing pages. |
| Console errors | 10 | Crashes, errors in the console, and requests that fail while Ungilt taps around. |
| Phone fit | 12 | Sideways scrolling, a missing viewport tag, text under 12 px, buttons too small for a thumb (icons under 44 px, anything under 24 px), and content stuck under a fixed bar. |
| Installable | 8 | Web manifest, 192 and 512 icons, a service worker, opening offline, theme color. |
| Exposed secrets | 15 | Stripe secret keys, OpenAI and Anthropic keys, Supabase service-role and secret keys, AWS keys, GitHub tokens, private keys. Masked: the full value is never printed. |
| Basics | 10 | Title, description, social preview image, https, a real “not found” page, a privacy link. |

Each check starts at 100 and loses points per finding: critical 100, high 25, medium 10, low 4. The score is the weighted average.

## What you get

In `./ungilt-report/` (change it with `--out`):

- `report.md`: the grade, scores, the three fixes to do first, and every finding with the page, the selector or file, a fix and a screenshot.
- `report.json`: the same, for scripts and CI.
- `card.png`: a 1200×675 card to share.
- `shots/`: one screenshot per finding, with the problem outlined.

## Options

```
--out <folder>        Where to write the report (default: ./ungilt-report)
--name <text>         The app's name on the card
--max-pages <n>       Pages to open (default: 12)
--max-clicks <n>      Taps in all (default: 150)
--fail-under <grade>  Exit with code 1 below this grade, for CI (24k, 22k, 18k, 14k, 9k)
--json                Print the JSON report
--no-card             Skip the PNG card
--quiet               Print only the grade line
```

If the app never shows anything, Ungilt doesn't grade it. It waits up to 20 seconds, reloads once and waits up to 45 more. If the page still shows only a spinner, the report says "Not graded", shows a screenshot of the page and lists any requests that failed, and Ungilt exits with code 3. A slow app that does show up is graded as usual, and so is a sign-in page.

The first time, install the headless browser Ungilt uses: `npx playwright install chromium`.

## In Claude Code, Cursor or Claude Desktop

Ungilt is also an MCP server. Add it, then ask “ungilt my app at https://...”.

```json
{
  "mcpServers": {
    "ungilt": { "command": "npx", "args": ["-y", "-p", "ungilt", "ungilt-mcp"] }
  }
}
```

In Claude Code: `claude mcp add ungilt -- npx -y -p ungilt ungilt-mcp`

The tool returns the grade, the scores, the top three fixes and the card image.

## What Ungilt will and won't do

- It opens only the public address you give it and stays on that site. Links to other sites are listed, not followed.
- It reads `robots.txt` and follows it.
- It never submits forms and never taps controls named like pay, buy, subscribe, delete, post, send or log out.
- Every POST, PUT, PATCH and DELETE is stopped inside the browser before it leaves, so nothing can change your data. The report lists what was stopped.
- It has limits on pages, taps and link checks.
- It never makes AI calls and never sends your app anywhere.
- It never invents a result: every finding comes with the page, the selector or file, and a screenshot. If it couldn't open any page, it says so instead of grading.

Checks are heuristics. A wrong finding is a bug: please open an issue with the report.

## Use it in code

```js
import { ungilt } from 'ungilt';
const { report, files } = await ungilt('https://your-app.example.com', { out: 'ungilt-report' });
console.log(report.grade, report.score);
```

## Develop

```
npm install
npx playwright install chromium
npm test              # unit tests plus a real browser run on the three test apps
npm run fixtures      # serve the test apps on ports 4791 to 4793
```

## Made by 79 Elements

Ungilt grew out of a habit at [79 Elements](https://79elements.com), a product studio that turns a creator's words or book into a complete, tested member app with payments and paid content kept on the server. Before an app ships, we check that it is finished. Ungilt is that habit, free for any app. Gold is element 79.

MIT License.
