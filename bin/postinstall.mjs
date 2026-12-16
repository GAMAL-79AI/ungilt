// After install: tell people about the one extra step, without downloading anything ourselves.
import { chromium } from 'playwright';
import fs from 'node:fs';
try {
  if (!fs.existsSync(chromium.executablePath())) {
    console.log('\nUngilt: one more step. Install the headless browser it uses:\n\n  npx playwright install chromium\n');
  }
} catch {}
