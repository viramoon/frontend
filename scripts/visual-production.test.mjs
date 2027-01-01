// Load the real production bundle without reaching the host setup service or a provider.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('production status keeps the coverage table local and the setup form off the page', async () => {
  const site = 'https://production.invalid';
  const route = '/settings/integrations';
  const dist = new URL('../dist/', import.meta.url);
  const files = new Map([
    [
      route,
      {
        body: readFileSync(new URL('index.html', dist)),
        contentType: 'text/html',
      },
    ],
  ]);
  for (const name of readdirSync(new URL('assets/', dist))) {
    const type = { js: 'text/javascript', css: 'text/css' }[
      name.split('.').at(-1)
    ];
    if (type)
      files.set('/assets/' + name, {
        body: readFileSync(new URL('assets/' + name, dist)),
        contentType: type,
      });
  }
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    for (const width of [320, 1280]) {
      const context = await browser.newContext({
        viewport: { width, height: 890 },
        serviceWorkers: 'block',
        acceptDownloads: false,
      });
      const problems = [];
      let stale = false;
      await context.routeWebSocket('**/*', async (socket) => {
        problems.push('socket');
        await socket.close();
      });
      await context.route('**/*', async (route) => {
        const req = route.request();
        const { origin, pathname } = new URL(req.url());
        if (origin === site && req.method() === 'GET') {
          if (files.has(pathname)) return route.fulfill(files.get(pathname));
          if (pathname === '/api/v1/me/capabilities')
            return route.fulfill({
              json: {
                subject: 'admin',
                products: ['integrations'],
                csrf_token: 'synthetic',
              },
            });
          if (
            pathname === '/api/v1/integrations' ||
            pathname === '/api/v1/integrations/catalog'
          )
            return route.fulfill({ json: [] });
          if (pathname === '/api/v1/system/production')
            return route.fulfill({
              json: {
                state: stale ? 'stale' : 'current',
                observed_at: '2000-01-05T11:12:13Z',
                detail: {
                  symbols: 13526,
                  services: [
                    'gateway',
                    'terminal',
                    'drive',
                    'universe',
                    'radar',
                    'ibkr',
                    'theta',
                    'options',
                    'macro',
                    'archive',
                    'research',
                  ].map((component, index) => ({
                    component,
                    state: [
                      'unconfigured',
                      'starting',
                      'running',
                      'waiting',
                      'running',
                      'retrying',
                      'recovering',
                      'running',
                      'attention',
                      'running',
                      'running',
                    ][index],
                  })),
                  storage: {
                    budget_mib: 65536,
                    used_mib: 12592,
                    free_mib: 15856,
                    total_mib: 125604,
                  },
                  coverage: ['ibkr', 'theta', 'flow', 'macro'].map(
                    (product) => ({
                      product,
                      first_day: '2000-01-03',
                      last_day: '2000-01-05',
                      completed: 113102,
                      pending: 140,
                      gaps: 4,
                      blocked: 2,
                      archived: 12006,
                    }),
                  ),
                },
              },
            });
          if (
            [
              '/favicon.ico',
              '/api/v1/system/status',
              '/api/v1/backtests/sample',
            ].includes(pathname)
          )
            return route.fulfill({ status: 404, json: {} });
        }
        problems.push(req.method() + ' ' + pathname);
        return route.abort();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', (error) => problems.push(error.name));
      await page.goto(site + route);
      const panel = page.getByRole('region', { name: '生产机', exact: true });
      await panel.getByText('Theta Terminal').waitFor();
      await panel
        .locator('.production-posture-bar > [data-posture="running"]')
        .waitFor();
      await panel
        .locator(
          '.production-watermark-card .production-cov-bar > [data-part="completed"]',
        )
        .first()
        .waitFor();
      assert.equal(await panel.locator('tbody tr').count(), 4);
      assert.equal(await panel.locator('input').count(), 0);
      assert.equal(
        await panel
          .getByRole('link', { name: '打开本机配置' })
          .getAttribute('href'),
        'http://127.0.0.1:8091/',
      );
      assert.equal(
        await page
          .locator('html')
          .evaluate((root) => root.scrollWidth <= root.clientWidth),
        true,
      );
      const bounds = await panel
        .locator('.production-scroll')
        .evaluate((node) => ({
          width: node.clientWidth,
          content: node.scrollWidth,
        }));
      if (width === 320) assert.ok(bounds.content > bounds.width);
      else assert.equal(bounds.content, bounds.width);
      stale = true;
      await panel.getByRole('button', { name: '刷新状态' }).click();
      await panel.getByText(/状态已过期/).waitFor();
      assert.equal(await panel.locator('[data-state=running]').count(), 0);
      assert.equal(
        await panel
          .locator('.production-posture-bar > [data-posture="running"]')
          .count(),
        0,
      );
      assert.deepEqual(problems, []);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});
