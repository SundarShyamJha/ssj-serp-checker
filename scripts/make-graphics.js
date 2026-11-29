// Renders the README graphics (docs/banner.png, docs/how-it-works.png) from the HTML in
// docs/graphics with the extension's own fonts and styles. Dev-only; needs Playwright.
'use strict';
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
(async () => {
  const root = path.join(__dirname, '..');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  for (const [file, out, w, h] of [['banner.html', 'banner.png', 1280, 640], ['how.html', 'how-it-works.png', 1600, 540]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    await page.goto(`file://${path.join(root, 'docs', 'graphics', file)}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(root, 'docs', out) });
    await page.close();
    console.log(`docs/${out}`);
  }
  await browser.close();
})();
