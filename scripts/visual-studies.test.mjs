// Use the production bundle on a synthetic secure origin. Fulfill every
// request in memory, and fail on any unexpected connection, method or path.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';

const origin = 'https://study.invalid';
const plans = '/api/v1/research/plans';
const dist = new URL('../dist/', import.meta.url);
const assets = new Map([
  [
    '/strategies',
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
    assets.set('/assets/' + name, {
      body: readFileSync(new URL('assets/' + name, dist)),
      contentType: type,
    });
}

function preview(source) {
  const spec = JSON.parse(source);
  const canonical = JSON.stringify(spec, Object.keys(spec).sort());
  return {
    canonical,
    digest: createHash('sha256').update(canonical).digest('hex'),
    rounds: Math.ceil(spec.trials / spec.batch_size),
    max_attempts: spec.trials + 1 + spec.retries,
    research_id: spec.research_id,
    version: spec.version,
  };
}

async function fit(page) {
  const overflow = await page.locator('.studies').evaluate((root) => ({
    page:
      root.ownerDocument.documentElement.scrollWidth -
      root.ownerDocument.defaultView.innerWidth,
    content: root.scrollWidth - root.clientWidth,
    buttons: [...root.querySelectorAll('button')]
      .filter((b) => b.scrollWidth > b.clientWidth + 1)
      .map((b) => b.textContent),
  }));
  assert.ok(
    overflow.page <= 1 && overflow.content <= 1,
    JSON.stringify(overflow),
  );
  assert.deepEqual(overflow.buttons, []);
}

test('study drafts and their readback fit a phone and desktop, with keyboard-only confirmation', async () => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    for (const width of [320, 1280]) {
      const context = await browser.newContext({
        viewport: { width, height: 880 },
        locale: 'zh-CN',
        timezoneId: 'UTC',
        serviceWorkers: 'block',
        acceptDownloads: false,
      });
      const problems = [];
      let saved;
      let sent = 0;
      try {
        await context.routeWebSocket('**/*', async (socket) => {
          problems.push('socket');
          await socket.close();
        });
        await context.route('**/*', async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          const path = url.pathname;
          if (url.origin === origin && request.method() === 'GET') {
            if (assets.has(path)) return route.fulfill(assets.get(path));
            if (path === '/api/v1/me/capabilities')
              return route.fulfill({
                json: {
                  subject: 'admin',
                  products: ['strategy_research'],
                  csrf_token: 'synthetic',
                },
              });
            if (path === plans)
              return route.fulfill({ json: { items: saved ? [saved] : [] } });
            if (
              [
                '/favicon.ico',
                '/api/v1/system/status',
                '/api/v1/backtests/sample',
              ].includes(path)
            )
              return route.fulfill({ status: 404 });
          }
          if (
            url.origin === origin &&
            request.method() === 'POST' &&
            request.headers()['x-csrf-token'] === 'synthetic'
          ) {
            if (path === plans + '/preview')
              return route.fulfill({
                json: preview(request.postDataJSON().content),
              });
            if (path === plans) {
              const plan = preview(request.postDataJSON().content);
              sent++;
              saved = {
                plan,
                state: 'active',
                actions: [],
                attempt_limit: plan.max_attempts,
                revision: 0,
                priority: 1,
              };
              return route.fulfill({ json: saved });
            }
          }
          problems.push(request.method() + ' ' + path);
          return route.abort('blockedbyclient');
        });
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        page.on('pageerror', () => problems.push('pageerror'));
        await page.goto(origin + '/strategies?library=studies');
        const button = (name) =>
          page.getByRole('button', { name, exact: true });
        async function enter(name) {
          await button(name).waitFor();
          await button(name).focus();
          await page.keyboard.press('Enter');
        }
        await enter('创建合成示例');
        await page
          .getByLabel('研究代号', { exact: true })
          .fill('synthetic-' + 'a'.repeat(38));
        await fit(page);
        await enter('校验并预览');
        await button('确认登记此版本').waitFor();
        assert.equal(sent, 0);
        await fit(page);
        await enter('确认登记此版本');
        await page.getByText(/已按摘要回读/).waitFor();
        assert.equal(sent, 1);
        await enter('取消计划');
        await button('确认取消').waitFor();
        await fit(page);
        await enter('返回');
        assert.equal(await button('确认取消').count(), 0);
        assert.equal(
          await page.evaluate(
            () => sessionStorage.length + localStorage.length,
          ),
          0,
        );
      } finally {
        await context.close();
        assert.deepEqual(problems, []);
      }
    }
  } finally {
    await browser.close();
  }
});
