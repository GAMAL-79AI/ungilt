// One plain-English fix per rule. Short enough to paste into an AI builder as a prompt.

export const FIXES = {
  'paywall-hidden': 'Don’t send paid text to the page and hide it. Keep it on the server and send it only after the server has checked that this person paid (a server function or a database rule such as Supabase Row Level Security).',
  'paywall-media': 'Don’t put paid recordings in the page. Give the file only to members who paid, through an address that checks who is asking and runs out (a signed, short-lived link).',
  'paywall-bundle': 'Take paid content out of the app’s code. Store it in a database table that only paying members can read, and load it after sign-in.',
  'paywall-source': 'Remove paid content from the page source. Render it only for signed-in members who paid, on the server.',
  'paywall-api': 'Make this API check who is asking. Anyone without a paid membership should get the title and a teaser, never the full text (for Supabase: turn on Row Level Security with a rule for paid members).',

  'code-template': 'A template was printed as text instead of being filled in. Look for backticks that became plain quotes, or a value that was never passed in.',
  'code-mustache': 'A {{placeholder}} was never filled in. Check that the data for it arrives before the page is drawn.',
  'code-erb': 'A server template tag was printed as text. Check the template engine runs on this page.',
  'code-object': 'An object was printed where a word was meant. Show one of its fields (like item.name), not the whole object.',
  'code-undefined': 'A value is missing, so the page prints “undefined”. Give it a fallback, or hide the line until the data has loaded.',
  'code-NaN': 'Math ran on something that isn’t a number. Check the value exists and convert it with Number() before using it.',
  'code-null': 'A missing value prints as “null”. Hide the line or show a friendly fallback until the data is there.',
  'code-attribute': 'An attribute (placeholder, alt or label) shows template text. Fill it in or remove it.',
  'code-title': 'The tab title shows code text. Set the title after the data has loaded, with a fallback.',

  dead: 'Wire this control to what it promises, or remove it. A button that does nothing tells people the app isn’t finished.',
  covered: 'Something sits on top of this control (often an invisible overlay or a fixed bar). Move it, or give the overlay pointer-events: none.',
  'broken-link': 'Point the link at a page that exists, or add the missing page. If this is a single-page app, set up the host to send every path to index.html.',

  pageerror: 'Fix this error first: an uncaught error often stops the rest of the screen from working. Open the browser console on this page to see the line.',
  'console-error': 'Read the console on this page and fix what it reports; errors here often mean a feature quietly failed.',
  'failed-request': 'This request fails for every visitor. Check the address, the server function behind it, and its permissions.',

  'viewport-meta': 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the <head>.',
  overflow: 'Something is wider than the phone. Give it max-width: 100%, let long words wrap, and put wide tables in a box with overflow-x: auto.',
  'overflow-computer': 'Something is wider than the window. Give it max-width: 100% or let it wrap.',
  'small-text': 'Make body text at least 16 px and small print at least 12 px, so it can be read on a phone without zooming.',
  'small-taps': 'Make icons and small buttons at least 44×44 px, and nothing tappable under 24 px in either direction (padding counts), so a thumb can hit it.',
  'under-bar': 'Add bottom padding to the page equal to the bar’s height (plus env(safe-area-inset-bottom)), so the last items can scroll clear of it.',

  'no-manifest': 'Add a web manifest (manifest.webmanifest) with name, short_name, icons (192 and 512), start_url, display: standalone and theme_color, and link it in the <head>.',
  'bad-manifest': 'Fix the web manifest so it loads and is valid JSON.',
  'icon-192': 'Add a 192×192 PNG icon to the manifest and make sure the file is there.',
  'icon-512': 'Add a 512×512 PNG icon to the manifest and make sure the file is there.',
  'manifest-name': 'Give the manifest a name and a short_name.',
  'manifest-display': 'Set "display": "standalone" in the manifest so it opens like an app.',
  'theme-color': 'Add <meta name="theme-color" content="#yourcolor"> and theme_color in the manifest.',
  'no-sw': 'Add a small service worker that caches the app shell (HTML, CSS, JS, icons), and register it on load.',
  offline: 'Cache the start page and its files in the service worker, and serve them when the network fails.',

  title: 'Give every page a clear <title>: the app’s name and what the page is.',
  'title-generic': 'Replace the starter title with your app’s real name.',
  description: 'Add <meta name="description" content="..."> with one plain sentence about the app.',
  'og-image': 'Add a 1200×630 social image and <meta property="og:image" content="https://..."> so shared links show a picture.',
  'og-image-broken': 'The social image address is wrong or the file is gone. Use a full https address to an image that loads.',
  https: 'Serve the app over https only, and send http visitors to the https address.',
  'no-404': 'Add a “not found” page for unknown addresses, with a link back home, and answer them with status 404.',
  'soft-404': 'Answer unknown addresses with status 404 (not 200), so search engines don’t index them.',
  privacy: 'Add a privacy page and link it from the footer or the account screen. App stores and payment providers ask for one.',
};
