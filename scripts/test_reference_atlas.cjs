// Browser regression checks. Requires the Playwright npm package and Chromium.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ headless: true });
  const url = process.argv[2] || 'http://127.0.0.1:4173/references/';
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' });
    const errors = [];
    let separateDataRequests = 0;
    page.on('pageerror', (error) => errors.push(error.message));
    // A stale independent JSON response must never override the page's records.
    await page.route('**/assets/data/references.json*', (route) => {
      separateDataRequests += 1;
      return route.fulfill({ json: { version: 1, entries: [] } });
    });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.locator('.globe-toolbar').waitFor({ state: 'visible' });
    const entries = await page.evaluate(() => {
      const snapshot = JSON.parse(document.querySelector('[data-reference-data]').textContent);
      return snapshot.entries.map((entry) => {
        const card = [...document.querySelectorAll('[data-reference-id]')].find((element) => element.dataset.referenceId === entry.id);
        return { ...entry, location: { country_code: card.dataset.country, origin: card.dataset.locationOrigin } };
      });
    });
    const visibleCount = () => page.locator('.reference-card:visible').count();
    const counts = (records) => {
      const result = new Map([['all', records.length]]);
      records.forEach((entry) => {
        const code = entry.location.country_code;
        result.set(code, (result.get(code) || 0) + 1);
      });
      return result;
    };
    async function expectCounts(records) {
      const expected = counts(records);
      const controls = await page.locator('.country-filters button').evaluateAll((buttons) => buttons.map((button) => ({
        code: button.dataset.country, count: Number(button.dataset.count), text: button.textContent
      })));
      controls.forEach((button) => {
        assert.equal(button.count, expected.get(button.code) || 0, `country count: ${button.code}`);
        assert.ok(button.text.endsWith(String(button.count).padStart(2, '0')));
      });
      const markers = await page.locator('.globe-marker').evaluateAll((buttons) => buttons.map((button) => ({
        code: button.dataset.country, count: Number(button.dataset.count), hidden: button.hidden, text: button.textContent
      })));
      markers.forEach((marker) => {
        assert.equal(marker.count, expected.get(marker.code) || 0, `marker count: ${marker.code}`);
        assert.ok(marker.text.endsWith(String(marker.count).padStart(2, '0')));
        if (marker.count === 0) assert.equal(marker.hidden, true, `zero-result marker: ${marker.code}`);
      });
      const recorded = records.filter((entry) => entry.location.origin === 'recorded').length;
      const domain = records.filter((entry) => entry.location.origin === 'domain').length;
      const defaults = records.filter((entry) => entry.location.origin === 'default').length;
      assert.match(await page.locator('[data-map-coverage]').textContent(), new RegExp(`^${recorded} recorded / ${domain} domain estimates? / ${defaults} USA defaults?$`));
      assert.equal(await page.locator('[data-globe-empty]').isVisible(), records.length === 0);
    }
    async function reset() {
      const button = page.locator('.reference-results-line [data-reference-clear]');
      if (await button.isVisible()) await button.click();
    }

    assert.equal(await visibleCount(), entries.length);
    assert.equal(separateDataRequests, 0);
    await expectCounts(entries);
    for (const category of ['cve', 'recognition', 'mention', 'research']) {
      await page.locator(`.reference-types [data-category="${category}"]`).click();
      const expected = entries.filter((entry) => entry.category === category);
      assert.equal(await visibleCount(), expected.length);
      await expectCounts(expected);
    }

    await reset();
    const newsletters = entries.filter((entry) => entry.tags.includes('Newsletter'));
    if (newsletters.length) {
      await page.locator('[data-reference-search]').fill('Newsletter');
      assert.equal(await visibleCount(), newsletters.length);
      await expectCounts(newsletters);
    }
    await reset();
    entries.filter((entry) => entry.location.origin === 'default').forEach((entry) => assert.equal(entry.location.country_code, 'US'));
    const multiSourceCountry = entries.find((entry) => entry.location && new Set(entries
      .filter((other) => other.location?.country_code === entry.location.country_code).map((other) => other.publisher)).size > 1)?.location.country_code;
    if (multiSourceCountry) {
      const expected = entries.filter((entry) => entry.location?.country_code === multiSourceCountry);
      const publishers = new Set(expected.map((entry) => entry.publisher)).size;
      await page.locator(`.country-filters [data-country="${multiSourceCountry}"]`).click();
      assert.equal(await visibleCount(), expected.length);
      assert.match(await page.locator('[data-signal-description]').textContent(), new RegExp(`${publishers} publishing sources`));
      await reset();
    }
    await page.locator('[data-reference-search]').fill('no-reference-matches-this-query');
    assert.equal(await visibleCount(), 0);
    await expectCounts([]);
    assert.equal(await page.locator('[data-reference-empty]').isVisible(), true);
    await reset();

    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1050 });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 2000 });
      const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        overflow: [...document.querySelectorAll('body *')].filter((element) => element.getBoundingClientRect().right > innerWidth + 1)
          .map((element) => ({ tag: element.tagName, class: element.className, right: element.getBoundingClientRect().right })) }));
      assert.ok(layout.scrollWidth <= layout.width, `overflow at ${width}px: ${JSON.stringify(layout)}`);
    }
    assert.match(await page.locator('script[src*="references.js"]').getAttribute('src'), /\?v=\d+/);
    assert.match(await page.locator('link[href*="references.css"]').getAttribute('href'), /\?v=\d+/);
    const noJS = await browser.newContext({ javaScriptEnabled: false });
    const plain = await noJS.newPage();
    await plain.goto(url);
    assert.equal(await plain.locator('.reference-card:visible').count(), entries.length);
    const fallback = await browser.newPage();
    await fallback.route('**/globe-land.json', (route) => route.abort());
    await fallback.goto(url);
    await fallback.waitForFunction(() => document.querySelector('[data-globe-loading]').textContent.includes('temporarily unavailable'));
    await fallback.locator('.reference-types [data-category="research"]').click();
    assert.equal(await fallback.locator('.reference-card:visible').count(), entries.filter((entry) => entry.category === 'research').length);
    assert.deepEqual(errors, []);
    console.log(`PASS: ${entries.length} records; matching marker/country counts; recorded, inferred and default origins; category, tag and country filters; same-build data; responsive layout; no-JavaScript and map-loading fallbacks.`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
