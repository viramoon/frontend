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

test('literal table choices survive keyboard navigation and same-second replacements reset obsolete filters', async () => {
  const { literalTable } = await import('../src/testing/studyFixture.ts');
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    for (const [width, version] of [
      [320, 1],
      [320, 2],
      [1280, 1],
      [1280, 2],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height: 880 },
        serviceWorkers: 'block',
        acceptDownloads: false,
      });
      const problems = [];
      let data = literalTable();
      await context.routeWebSocket('**/*', async (s) => {
        problems.push('socket');
        await s.close();
      });
      await context.route('**/*', async (route) => {
        const request = route.request();
        const { origin: host, pathname } = new URL(request.url());
        if (host === origin && request.method() === 'GET') {
          if (assets.has(pathname) || pathname === '/research-library')
            return route.fulfill(
              assets.get(pathname) ?? assets.get('/strategies'),
            );
          if (pathname === '/api/v1/me/capabilities')
            return route.fulfill({
              json: {
                subject: 'admin',
                products: ['strategy_research'],
                csrf_token: 'synthetic',
              },
            });
          if (pathname === '/api/v1/research/library') {
            const { tables, as_of, published_at } = data;
            return route.fulfill({
              json:
                version === 1
                  ? { version, tables, as_of, published_at, documents: [] }
                  : data,
            });
          }
          if (
            [
              '/favicon.ico',
              '/api/v1/system/status',
              '/api/v1/backtests/sample',
            ].includes(pathname)
          )
            return route.fulfill({ status: 404 });
        }
        problems.push('unexpected');
        return route.abort();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on('pageerror', () => problems.push('pageerror'));
      await page.goto(origin + '/research-library?view=records');
      const category = page.getByRole('combobox', {
        name: '类别',
        exact: true,
      });
      const metric = page.getByLabel('走势指标');
      const slider = page.getByRole('slider');
      const shown = () => slider.getAttribute('aria-valuetext');
      await category.press('ArrowDown');
      assert.equal(await shown(), '2024-03-04 99%');
      await category.press('ArrowDown');
      assert.equal(await category.inputValue(), 'Beta ');
      assert.equal(await shown(), '2024-03-04 23%');
      await metric.press('ArrowDown');
      assert.equal(await metric.inputValue(), '近月  覆盖率');
      assert.equal(await shown(), '2024-03-04 37%');
      await metric.press('ArrowDown');
      assert.equal(await metric.inputValue(), '近月 覆盖率');
      assert.equal(await shown(), '2024-03-04 47%');
      await metric.selectOption({ index: 1 });
      assert.equal(await shown(), '2024-03-04 37%');
      await page.getByLabel('日期起').fill('2024-03-02');
      await page.getByText('2 / 8 条记录').waitFor();
      const reread = page.getByRole('button', { name: '重新读取' });
      data = literalTable();
      data.tables[0].date_column = null;
      data.tables[0].category_column = null;
      data.sources[1].revision = 'r13';
      data.sources[1].digest = 'a'.repeat(64);
      data.cards[0].version++;
      data.cards[0].card_digest = 'b'.repeat(64);
      await reread.click();
      await page.getByText('8 / 8 条记录').waitFor();
      assert.equal(await category.count(), 0);
      assert.equal(await slider.count(), 0);
      data = literalTable();
      await reread.click();
      await category.waitFor();
      assert.equal(await category.inputValue(), '');
      assert.equal(await page.getByLabel('日期起').inputValue(), '');
      assert.equal(await metric.inputValue(), '命中率');
      data = literalTable();
      data.sources[1].locator = 'B5:I10@4';
      data.tables[0].rows.length = 6;
      data.tables[0].rows.forEach((row) => {
        row[1] = 'Beta ';
      });
      data.tables[0].rows[3][0] += 'T23:15:00-05:00';
      data.tables[0].rows[4][0] = '2024-02-30';
      data.tables[0].rows[5][0] = '2024-03-05备注';
      await reread.click();
      await page.getByText('6 / 6 条记录').waitFor();
      await category.press('ArrowDown');
      assert.equal(await category.inputValue(), 'Beta ');
      await page.getByText('6 / 6 条记录').waitFor();
      await page.getByLabel('日期起').fill('2024-02-29');
      await page.getByLabel('日期止').fill('2024-03-04');
      await page.getByText('4 / 6 条记录').waitFor();
      assert.equal(await slider.getAttribute('max'), '3');
      await page.getByLabel('日期止').fill('2024-03-05');
      await page.getByLabel('日期起').fill('2024-03-05');
      await page.getByText('没有匹配记录。').waitFor();
      await page.getByRole('button', { name: '重置', exact: true }).click();
      await page.getByText('6 / 6 条记录').waitFor();
      assert.equal(
        await page
          .locator('html')
          .evaluate(
            (root) =>
              root.scrollWidth <= root.ownerDocument.defaultView.innerWidth + 1,
          ),
        true,
      );
      assert.deepEqual(problems, []);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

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

test('versioned reading, exact evidence, explicit registration and sign-out stay private at both sizes', async () => {
  const { reading, marker, observation, pairedRate } = await import(
    '../src/testing/studyFixture.ts'
  );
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
      let admin = true,
        sent = 0,
        approved = '',
        saved;
      try {
        await context.routeWebSocket('**/*', async (s) => {
          problems.push('socket');
          await s.close();
        });
        await context.route('**/*', async (route) => {
          const req = route.request();
          const { origin: host, pathname: path } = new URL(req.url());
          if (host !== origin) {
            problems.push('external');
            return route.abort();
          }
          if (req.method() === 'GET') {
            if (assets.has(path) || path === '/research-library')
              return route.fulfill(
                assets.get(path) ?? assets.get('/strategies'),
              );
            if (path === '/api/v1/me/capabilities')
              return route.fulfill({
                json: admin
                  ? {
                      subject: 'admin',
                      products: ['strategy_research'],
                      csrf_token: 'synthetic',
                    }
                  : { subject: 'anonymous', products: [] },
              });
            if (
              [
                '/favicon.ico',
                '/api/v1/system/status',
                '/api/v1/backtests/sample',
              ].includes(path)
            )
              return route.fulfill({ status: 404 });
            if (admin && path === '/api/v1/research/library')
              return route.fulfill({ json: reading() });
            if (admin && path === plans)
              return route.fulfill({ json: { items: saved ? [saved] : [] } });
          }
          if (admin && req.headers()['x-csrf-token'] === 'synthetic') {
            if (req.method() === 'POST' && path === plans + '/preview') {
              approved = req.postDataJSON().content;
              return route.fulfill({ json: preview(approved) });
            }
            if (req.method() === 'POST' && path === plans) {
              const content = req.postDataJSON().content;
              if (approved !== content) problems.push('changed');
              sent++;
              const plan = preview(content);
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
            if (req.method() === 'DELETE' && path === '/api/v1/admin/session') {
              admin = false;
              return route.fulfill({ status: 204 });
            }
          }
          problems.push('unexpected ' + req.method());
          return route.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        page.on('pageerror', () => problems.push('pageerror'));
        const enter = async (name) => {
          const b = page.getByRole('button', {
            name,
            exact: typeof name === 'string',
          });
          await b.focus();
          await page.keyboard.press('Enter');
        };
        const fits = async () => {
          assert.ok(
            await page
              .locator('html')
              .evaluate(
                (root) =>
                  root.scrollWidth <=
                  root.ownerDocument.defaultView.innerWidth + 1,
              ),
          );
        };
        await page.goto(origin + '/research-library');
        await page
          .getByText('<script>仅作文本</script>', { exact: true })
          .waitFor();
        await page.getByLabel('检索正文与文内表').fill('文内样例');
        await page.getByText('文内样例', { exact: true }).waitFor();
        await fits();
        await enter(/原表 · 合成原表/);
        await page.getByLabel('原表行号').fill('5');
        await enter('展开全部列');
        await enter('展开原表第 5 行');
        await page.getByText(marker, { exact: true }).first().waitFor();
        await fits();
        await enter('预填合成模拟');
        await page
          .getByText(/研究卡摘要/)
          .first()
          .waitFor();
        await fit(page);
        await enter('校验并预览');
        const checkbox = page.getByRole('checkbox', { name: /本人已核对/ });
        await checkbox.focus();
        assert.equal(sent, 0);
        assert.equal(
          await page
            .getByRole('button', { name: '确认登记此版本' })
            .isDisabled(),
          true,
        );
        assert.equal(JSON.parse(approved).as_of_ns, '1704067200000000001');
        assert.equal(JSON.parse(approved).cost_bps, '0.0500');
        assert.equal(Object.keys(JSON.parse(approved)).length, 30);
        await page.keyboard.press('Space');
        await fit(page);
        await enter('确认登记此版本');
        await page.getByText(/已按摘要回读/).waitFor();
        assert.equal(sent, 1);
        await fit(page);
        const spec = JSON.parse(saved.plan.canonical);
        saved.progress = {
          revision: saved.revision,
          status: 'complete',
          reason: 'none',
          synced_at: 1704067201,
          accepted: spec.lookbacks.slice(0, spec.trials),
          pending: [],
          attempts: spec.trials + 1,
          failures: 0,
          duplicates: 0,
          conflicts: 0,
          sessions: [],
          permission: 'generated',
          report: 'a'.repeat(64),
          verdict: 'simulation',
          resource_trend: 'unknown',
          paper: 'unknown',
          coverage: 'unknown',
          event_finding: observation(),
        };
        await enter('刷新列表');
        const report = page.getByRole('region', { name: '事件验收报告' });
        await report.getByText(pairedRate, { exact: true }).waitFor();
        await report.getByText(/合成模拟只验证流程/).waitFor();
        await report.getByText('核对输入、留出和代码').focus();
        await page.keyboard.press('Enter');
        await report.getByText('开发', { exact: true }).waitFor();
        await fit(page);
        await enter(/回到原表/);
        await page.getByLabel('原表行号').waitFor();
        await enter('退出管理员会话');
        await page.getByText('管理员会话已退出。', { exact: true }).waitFor();
        await page.goBack();
        await page
          .getByText('此页面需要 web 管理员会话。', { exact: true })
          .waitFor();
        assert.equal(admin, false);
        assert.equal(await page.getByText(/合成假设是否成立/).count(), 0);
        assert.equal(await report.count(), 0);
        await page.reload();
        await page.getByLabel('管理令牌').waitFor();
        assert.equal(await report.count(), 0);
        assert.equal(await page.getByText(/合成假设是否成立/).count(), 0);
        assert.equal(sent, 1);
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

test(
  'an interrupted sign-out in a closed tab leaves other tabs locked with a bounded retry',
  { timeout: 20000 },
  async () => {
    const { reading } = await import('../src/testing/studyFixture.ts');
    const browser = await chromium.launch({
      ...(process.env.CHROME_BIN
        ? { executablePath: process.env.CHROME_BIN }
        : { channel: 'chrome' }),
      args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
    });
    const context = await browser.newContext({
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    const problems = [];
    const interrupt = Promise.withResolvers();
    const intercepted = Promise.withResolvers();
    let admin = true,
      deletes = 0,
      reads = 0;
    try {
      await context.routeWebSocket('**/*', async (socket) => {
        problems.push('socket');
        await socket.close();
      });
      await context.route('**/*', async (route) => {
        const request = route.request();
        const { origin: host, pathname } = new URL(request.url());
        if (host === origin && request.method() === 'GET') {
          if (assets.has(pathname) || pathname === '/research-library')
            return route.fulfill(
              assets.get(pathname) ?? assets.get('/strategies'),
            );
          if (pathname === '/api/v1/me/capabilities')
            return route.fulfill({
              json: admin
                ? {
                    subject: 'admin',
                    products: ['strategy_research'],
                    csrf_token: 'synthetic',
                  }
                : { subject: 'anonymous', products: [] },
            });
          if (admin && pathname === '/api/v1/research/library') {
            reads++;
            return route.fulfill({ json: reading() });
          }
          if (
            [
              '/favicon.ico',
              '/api/v1/system/status',
              '/api/v1/backtests/sample',
            ].includes(pathname)
          )
            return route.fulfill({ status: 404 });
        }
        if (
          host === origin &&
          admin &&
          pathname === '/api/v1/admin/session' &&
          request.method() === 'DELETE' &&
          request.headers()['x-csrf-token'] === 'synthetic'
        ) {
          if (++deletes === 1) {
            intercepted.resolve();
            await interrupt.promise;
            return route.abort().catch(() => {});
          }
          admin = false;
          return route.fulfill({ status: 204 });
        }
        problems.push('unexpected');
        return route.abort();
      });
      const owner = await context.newPage();
      const reader = await context.newPage();
      await reader.clock.install();
      for (const page of [owner, reader]) {
        page.setDefaultTimeout(5000);
        page.on('pageerror', () => problems.push('pageerror'));
        await page.goto(origin + '/research-library');
        await page.getByText('第一段', { exact: true }).waitFor();
      }
      await reader.evaluate(() => {
        globalThis.oldAttempt = new Promise((resolve) => {
          const channel = new BroadcastChannel('fertile.admin.logout');
          channel.onmessage = ({ data }) => {
            resolve(data);
            channel.close();
          };
        });
      });
      await owner.getByRole('button', { name: '退出管理员会话' }).click();
      await reader.getByText(/正在核对退出结果/).waitFor();
      await intercepted.promise;
      await owner.close();
      interrupt.resolve();
      assert.equal(
        await reader.getByText('第一段', { exact: true }).count(),
        0,
      );
      await reader.clock.fastForward(11000);
      const retry = reader.getByRole('button', { name: '重试退出' });
      await retry.waitFor();
      await reader.evaluate(async () => {
        const channel = new BroadcastChannel('fertile.admin.logout');
        channel.postMessage({
          ...(await globalThis.oldAttempt),
          status: 'closed',
        });
        channel.close();
      });
      await reader.clock.fastForward(30000);
      await reader.getByText(/无法确认服务端/).waitFor();
      assert.equal(await reader.getByText(/管理员会话已退出/).count(), 0);
      assert.equal(reads, 2);
      assert.equal(deletes, 1);
      await retry.click();
      await reader.getByText('管理员会话已退出。', { exact: true }).waitFor();
      assert.equal(deletes, 2);
      assert.equal(admin, false);
      assert.equal(
        await reader.evaluate(
          () => sessionStorage.length + localStorage.length,
        ),
        0,
      );
      assert.deepEqual(problems, []);
    } finally {
      interrupt.resolve();
      await browser.close();
    }
  },
);
