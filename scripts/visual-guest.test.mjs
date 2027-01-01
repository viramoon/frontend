import { chromium } from 'playwright';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('managed direct guest links use only the public board across narrow and desktop screens', async () => {
  const site = 'https://product.invalid';
  // Match the marker added to the production HTML by Web, including deep links.
  const html = readFileSync('dist/index.html', 'utf8').replace(
    '<head>',
    '<head><meta name="fertile-guest-board" content="v1">',
  );
  const bundle = new Map(
    readdirSync('dist/assets').map((name) => [
      '/assets/' + name,
      {
        body: readFileSync('dist/assets/' + name),
        contentType: name.endsWith('.js') ? 'text/javascript' : 'text/css',
      },
    ]),
  );
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    for (const width of [320, 1280, 1728]) {
      const ctx = await browser.newContext({
        viewport: { width, height: 860 },
        serviceWorkers: 'block',
        acceptDownloads: false,
      });
      const problems = [];
      const reqs = [];
      const page = await ctx.newPage();
      page.on('pageerror', (e) => problems.push(e.message));
      await page.routeWebSocket('**/*', (socket) => {
        problems.push('socket');
        return socket.close();
      });
      await page.route('**/*', async (route) => {
        const request = route.request();
        const { origin, pathname } = new URL(request.url());
        if (origin === site && request.method() === 'GET') {
          if (request.resourceType() === 'document')
            return route.fulfill({ contentType: 'text/html', body: html });
          if (bundle.has(pathname)) return route.fulfill(bundle.get(pathname));
          if (pathname === '/favicon.ico')
            return route.fulfill({ status: 204 });
          reqs.push(pathname);
          if (pathname === '/api/v1/me/capabilities')
            return route.fulfill({
              json: { subject: 'anonymous', products: [] },
            });
          if (pathname === '/public/board')
            return route.fulfill({
              json: {
                accounts: [
                  {
                    currency: 'USD',
                    equity: '1125.00',
                    valued_at: '2026-12-01T00:00:00Z',
                    days: [
                      { day: '2026-12-01', pnl: '0', percent: '0' },
                      { day: '2026-12-02', pnl: null, percent: null },
                    ],
                  },
                ],
                kol: ['公开信息'],
                events: [],
                strategies: [
                  [
                    {
                      opened: '2026-11-29',
                      closed: '2026-12-01',
                      percent: '2.15',
                    },
                  ],
                ],
              },
            });
        }
        problems.push(pathname);
        return route.abort();
      });
      for (const target of [
        '/market/radar?market=replay',
        '/portfolio',
        '/settings/publication',
      ]) {
        await page.goto(site + target);
        await page.getByText('1125.00').waitFor({ timeout: 5000 });
        const card = page.locator('.guest-card').first();
        const beforeHeight = (await card.boundingBox())?.height ?? 0;
        await page.locator('[data-heat-cell="true"]').first().click();
        await page
          .getByText('检视日期：2026-12-01（日收益 0%）')
          .waitFor({ timeout: 5000 });
        const afterHeight = (await card.boundingBox())?.height ?? 0;
        assert.ok(
          Math.abs(afterHeight - beforeHeight) <= 1,
          `CLS=0 heatmap readout height delta: ${beforeHeight} -> ${afterHeight}`,
        );
        const manageBtn = page.getByRole('button', { name: '管理' });
        if (width === 320) {
          const manageBox = await manageBtn.boundingBox();
          assert.ok(
            manageBox && manageBox.height >= 44,
            `320px guest manage button >= 44px: ${manageBox?.height}`,
          );
          const barPct = await page
            .locator('.guest-card details .guest-ledger-row')
            .first()
            .evaluate((el) => el.style.getPropertyValue('--bar-pct'));
          assert.equal(barPct.trim(), '100%');
        }
        await manageBtn.click();
        await page.getByLabel('生产机管理密钥').waitFor({ timeout: 5000 });
        if (width === 320) {
          const loginBox = await page
            .getByRole('button', { name: '登录' })
            .boundingBox();
          assert.ok(
            loginBox && loginBox.height >= 44,
            `320px guest login button >= 44px: ${loginBox?.height}`,
          );
        }
        assert.equal(await page.getByText(/行情|自选|回放|选股/).count(), 0);
        assert.equal(
          await page
            .locator('html')
            .evaluate((node) => node.scrollWidth > node.clientWidth),
          false,
        );
        assert.deepEqual(problems, []);
        assert.deepEqual(
          new Set(reqs),
          new Set(['/api/v1/me/capabilities', '/public/board']),
        );
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
});
