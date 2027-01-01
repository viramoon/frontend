// Use the production bundle on a synthetic secure origin. Fulfill every
// request in memory, and fail on any unexpected connection, method or path.
import assert from 'node:assert/strict';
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
  const bounds = await page.locator('.study-layout').evaluate((layout) => {
    const [list, detail] = [...layout.children].map((c) =>
      c.getBoundingClientRect(),
    );
    return {
      overlap:
        Math.min(list.right, detail.right) > Math.max(list.left, detail.left) &&
        Math.min(list.bottom, detail.bottom) > Math.max(list.top, detail.top),
      clipped: [
        ...layout.querySelectorAll('button, input, progress, summary, h3, dd'),
      ].some((el) => {
        if (!el.getClientRects().length) return false;
        const rect = el.getBoundingClientRect();
        return (
          rect.left < 0 ||
          rect.right > layout.ownerDocument.defaultView.innerWidth + 1 ||
          (el.tagName !== 'INPUT' && el.scrollWidth > el.clientWidth + 1)
        );
      }),
    };
  });
  assert.deepEqual(bounds, { overlap: false, clipped: false });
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

test('Drive status, provider coverage and read-only refresh fit a phone and desktop with keyboard navigation', async () => {
  const { driveEntry, driveSpec, matrixEntry } = await import(
    '../src/testing/studyFixture.ts'
  );
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    for (const width of [320, 375, 1280]) {
      const context = await browser.newContext({
        viewport: { width, height: 880 },
        locale: 'zh-CN',
        timezoneId: 'UTC',
        serviceWorkers: 'block',
        acceptDownloads: false,
      });
      const problems = [];
      let admin = true;
      const task = driveEntry('PULLING_BOTH', 'none', '3/8/0', {
        ...driveSpec,
        task_id: 'SYNTHETIC_' + 'x'.repeat(54),
        hardware: 'A100',
        timeout_seconds: 3600,
      });
      const options = driveEntry('PULLING_THETADATA', 'resources', '0/24/0', {
        ...driveSpec,
        task_id: 'SYNTHETIC_Options',
        symbol_count: 0,
        option_count: 6,
        manifest_sha256: 'b'.repeat(64),
      });
      const blocked = driveEntry('BLOCKED', 'not_entitled', '2/4/0', {
        ...driveSpec,
        task_id: 'SYNTHETIC_Index',
        symbol_count: 2,
        option_count: 0,
        manifest_sha256: 'c'.repeat(64),
      });
      const running = driveEntry('RUNNING_COLAB', 'none', '6/6/0', {
        ...driveSpec,
        task_id: 'SYNTHETIC_Colab',
        manifest_sha256: 'd'.repeat(64),
      });
      const matrix = matrixEntry();
      const stocks = driveEntry('PULLING_DATABENTO', 'none', '1/3/0', {
        ...driveSpec,
        task_id: 'SYNTHETIC_Stocks',
        option_count: 0,
        manifest_sha256: 'f'.repeat(64),
      });
      const tasks = [matrix, task, options, blocked, running, stocks];
      let capacityReads = 0;
      let reads = 0;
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
                json: admin
                  ? {
                      subject: 'admin',
                      products: ['strategy_research'],
                      csrf_token: 'synthetic',
                    }
                  : { subject: 'anonymous', products: [] },
              });
            if (path === '/api/v1/research/capacity') {
              capacityReads++;
              assert.ok(admin);
              return route.fulfill({
                json: {
                  state: 'current',
                  observed_at: new Date().toISOString(),
                  dispatcher: {
                    status: 'running',
                    active_colab_sessions: 1,
                    max_colab_sessions: 3,
                    available_tiers: ['T4', 'L4', 'A100', 'H100'],
                    low_cu_alert: false,
                    reaped_orphans: 0,
                    online_research_nodes: 0,
                  },
                  nodes: [],
                },
              });
            }
            if (path === plans) {
              if (!admin) return route.fulfill({ status: 403 });
              reads++;
              return route.fulfill({ json: { items: tasks } });
            }
            if (
              [
                '/favicon.ico',
                '/api/v1/system/status',
                '/api/v1/backtests/sample',
              ].includes(path)
            )
              return route.fulfill({ status: 404 });
          }
          problems.push(request.method() + ' ' + path);
          return route.abort('blockedbyclient');
        });
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        page.on('pageerror', () => problems.push('pageerror'));
        await page.clock.install();
        await page.goto(origin + '/strategies?library=studies');
        const button = (name) =>
          page.getByRole('button', {
            name,
            exact: typeof name === 'string',
            disabled: false,
          });
        async function enter(name) {
          await button(name).waitFor();
          await button(name).focus();
          await page.keyboard.press('Enter');
        }
        const panel = page.getByRole('region', { name: '只读研究任务' });
        const detail = page.getByRole('article', { name: '任务详情' });
        await panel.getByText(/有 1 条 research.v4 历史记录/).waitFor();
        assert.equal(await panel.getByText(matrix.plan.research_id).count(), 0);
        await detail.getByText('多来源补数中').waitFor();
        assert.equal(
          await detail.getByText(/IBKR|ThetaData|Databento/).count(),
          0,
        );
        await detail.getByText(/尚有 5 个分区待核验/).waitFor();
        assert.equal(
          await panel
            .locator('form,textarea,select,input:not([type=search])')
            .count(),
          0,
        );
        assert.equal(
          await panel
            .getByRole('button', {
              name: /新建|登记|预览|暂停计划|恢复计划|取消计划|收紧预算|调整优先级/,
            })
            .count(),
          0,
        );
        await fit(page);
        await detail.getByText('核对任务摘要').press('Enter');
        await detail.getByText(task.plan.digest).waitFor();
        await fit(page);
        await enter(/SYNTHETIC_Stocks/);
        await detail.getByText('拉取 Databento 数据中').waitFor();
        await enter('算力面板');
        await panel.getByText('策略允许申请的 GPU 档位').waitFor();
        await panel.getByText(/Colab 实时库存未知/).waitFor();
        await fit(page);
        await enter(/SYNTHETIC_Index/);
        await detail.getByText(/行情订阅未授权/).waitFor();
        await fit(page);
        await enter(/SYNTHETIC_Options/);
        await detail.getByText('等待低负载补数').waitFor();
        options.progress.reason = 'none';
        await enter('刷新列表');
        await detail.getByText('拉取 ThetaData 数据中').waitFor();
        await fit(page);
        const search = page.getByLabel('查找任务');
        await search.fill('colab');
        await detail.getByText('运行 Colab', { exact: true }).waitFor();
        await fit(page);
        assert.ok(reads >= 2);
        const refreshed = page.waitForResponse(
          (response) => response.url() === origin + plans,
        );
        await page.clock.fastForward(310000);
        await refreshed;
        await detail.getByText(/进度超过 5 分钟未更新/).waitFor();
        await panel.getByText(/算力快照已过期/).waitFor();
        assert.equal(
          await panel.getByText('策略允许申请的 GPU 档位').count(),
          0,
        );
        assert.ok(reads >= 3);
        running.state = running.progress.status = 'COMPLETED';
        running.progress.report = 'e'.repeat(64);
        await enter('刷新列表');
        await detail.getByText(running.progress.report).waitFor();
        await fit(page);
        admin = false;
        await page.clock.fastForward(31000);
        await page.getByText('此页面需要 web 管理员会话。').waitFor();
        assert.equal(await panel.count(), 0);
        assert.equal(await page.getByText(running.progress.report).count(), 0);
        const prior = reads;
        await page.reload();
        await page.getByLabel('管理令牌').waitFor();
        assert.equal(reads, prior);
        assert.equal(capacityReads, 1);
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

test('versioned reading, exact evidence, read-only backlinks and sign-out stay private across sizes', async () => {
  const { reading, marker, observation, pairedRate, eventStudy, projection } =
    await import('../src/testing/studyFixture.ts');
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    for (const width of [320, 375, 1280]) {
      const context = await browser.newContext({
        viewport: { width, height: 880 },
        locale: 'zh-CN',
        timezoneId: 'UTC',
        serviceWorkers: 'block',
        acceptDownloads: false,
      });
      const problems = [];
      let admin = true;
      const spec = eventStudy();
      const saved = {
        plan: {
          ...projection(spec),
          research_id: spec.research_id,
          version: spec.version,
          rounds: 2,
          max_attempts: 6,
        },
        state: 'active',
        actions: [],
        attempt_limit: 6,
        revision: 0,
        priority: 1,
      };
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
              return route.fulfill({ json: { items: [saved] } });
          }
          if (admin && req.headers()['x-csrf-token'] === 'synthetic') {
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
        if (width >= 1280) {
          const articleMaxPx = await page
            .locator('.lib-article')
            .evaluate((el) =>
              Number.parseFloat(
                el.ownerDocument.defaultView.getComputedStyle(el).maxWidth,
              ),
            );
          assert.ok(
            articleMaxPx > 480 && articleMaxPx < 840,
            `expected 74ch golden measure, got ${articleMaxPx}px`,
          );
        }
        await page.getByLabel('检索正文与文内表').fill('文内样例');
        await page.getByText('文内样例', { exact: true }).waitFor();
        await fits();
        await enter(/原表 · 合成原表/);
        await page.getByLabel('原表行号').fill('5');
        await enter('展开全部列');
        await enter('展开原表第 5 行');
        await page.getByText(marker, { exact: true }).first().waitFor();
        await fits();
        assert.equal(await page.getByText(/预填/).count(), 0);
        await enter('查看关联计划与报告');
        const detail = page.getByRole('article', { name: '计划详情' });
        await detail.getByText('版本证据与规范内容').press('Enter');
        await detail
          .getByText('1704067200000000001', { exact: true })
          .waitFor();
        await detail.getByText('0.0500', { exact: true }).waitFor();
        assert.equal(Object.keys(JSON.parse(saved.plan.canonical)).length, 30);
        assert.equal(
          await page.getByText(/确认登记|预览|取消计划|收紧预算/).count(),
          0,
        );
        await fit(page);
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

test('research containers follow the available 4K canvas and same-session DPR changes without refetching', async () => {
  const { driveEntry } = await import('../src/testing/studyFixture.ts');
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 3840, height: 2160 },
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    const reads = [];
    const problems = [];
    await context.routeWebSocket('**/*', async (socket) => {
      problems.push('socket');
      await socket.close();
    });
    await context.route('**/*', async (route) => {
      const request = route.request();
      const { origin: host, pathname } = new URL(request.url());
      if (host === origin && request.method() === 'GET') {
        if (pathname === '/portfolio')
          return route.fulfill(assets.get('/strategies'));
        if (assets.has(pathname)) return route.fulfill(assets.get(pathname));
        if (pathname === '/api/v1/me/capabilities')
          return route.fulfill({
            json: {
              subject: 'admin',
              products: ['strategy_research'],
              csrf_token: 'synthetic',
            },
          });
        if (pathname === plans) {
          reads.push('plans');
          return route.fulfill({ json: { items: [driveEntry()] } });
        }
        if (pathname === '/api/v1/research/capacity') {
          reads.push('capacity');
          return route.fulfill({
            json: {
              state: 'current',
              observed_at: new Date().toISOString(),
              dispatcher: {
                status: 'running',
                active_colab_sessions: 1,
                max_colab_sessions: 3,
                available_tiers: ['L4'],
                low_cu_alert: false,
                reaped_orphans: 0,
                online_research_nodes: 0,
              },
              nodes: [],
            },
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
      problems.push(request.method() + ' ' + pathname);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(origin + '/strategies?library=studies&capacity=1');
    const session = await context.newCDPSession(page);
    const workspace = page.locator('main#workspace');
    const capacity = page.getByRole('region', { name: 'Colab 与研究节点算力' });
    await capacity.getByText('策略允许申请的 GPU 档位').waitFor();
    assert.equal(
      await capacity.evaluate(
        (el) => el.ownerDocument.defaultView.getComputedStyle(el).containerType,
      ),
      'inline-size',
    );
    assert.equal(
      await page
        .locator('.studies')
        .evaluate(
          (el) =>
            el.ownerDocument.defaultView.getComputedStyle(el).containerType,
        ),
      'inline-size',
    );
    assert.equal(
      await page
        .locator('.study-content')
        .evaluate(
          (el) =>
            el.ownerDocument.defaultView.getComputedStyle(el).containerType,
        ),
      'inline-size',
    );
    assert.ok(
      await page.evaluate(() =>
        globalThis
          .getComputedStyle(globalThis.document.documentElement)
          .getPropertyValue('--line-gold')
          .trim()
          .includes('214'),
      ),
    );
    await page.locator('.study-pipeline').waitFor();
    await page.locator('.study-posture-bar > [data-group]').waitFor();
    assert.equal(
      await page.locator('.studies').locator('form,select,textarea').count(),
      0,
    );
    // Verify narrow container inside a 3840px 4K viewport collapses .study-layout to 1 column instead of misfiring viewport @media
    const narrowColsAt4k = await page.locator('.studies').evaluate((el) => {
      const prev = el.style.maxWidth;
      el.style.maxWidth = '720px';
      const layout = el.querySelector('.study-layout');
      const cols = layout
        ? el.ownerDocument.defaultView
            .getComputedStyle(layout)
            .gridTemplateColumns.trim()
            .split(/\s+/).length
        : 0;
      el.style.maxWidth = prev;
      return cols;
    });
    assert.equal(narrowColsAt4k, 1);
    const check = async (width, ratio, tier, dpr) => {
      await session.send('Emulation.setDeviceMetricsOverride', {
        width,
        // Chromium headless only emits a native resolution change when
        // the emulated display geometry changes along with the scale.
        height: width === 3840 ? 2160 : Math.round(1080 / ratio),
        deviceScaleFactor: ratio,
        mobile: false,
      });
      const attr = `[data-viewport-tier="${tier}"][data-dpr-tier="${dpr}"]`;
      await page.locator('main#workspace' + attr).waitFor();
      await page.locator('.studies' + attr).waitFor();
      await page
        .locator('.study-pipeline[data-dpr-tier="' + dpr + '"]')
        .waitFor();
      assert.equal(await capacity.getAttribute('data-dpr-tier'), dpr);
      assert.equal(
        await page.evaluate(() => globalThis.devicePixelRatio),
        ratio,
      );
      await fit(page);
      return workspace.evaluate((node) => node.clientWidth);
    };
    assert.equal(await check(3840, 1, '4k', 'standard'), 3560);
    assert.equal(await check(2528, 1, 'ultrawide', 'standard'), 2440);
    await check(2528, 1.25, 'ultrawide', 'scaled');
    await check(2528, 1.5, 'ultrawide', 'scaled');
    await check(2528, 2, 'ultrawide', 'high');
    await check(375, 3, 'compact', 'ultra');
    await check(3840, 1, '4k', 'standard');
    assert.deepEqual(reads.sort(), ['capacity', 'plans']);
    assert.equal(
      await page.evaluate(() => sessionStorage.length + localStorage.length),
      0,
    );
    await page.goto(origin + '/portfolio?portfolio=replay');
    const chart = page.locator(
      '.portfolio-panel[data-viewport-tier="4k"] .portfolio-chart',
    );
    await chart.locator('canvas').first().waitFor();
    const chartWidth = await chart.evaluate((node) => node.clientWidth);
    assert.ok(chartWidth >= 2440 && chartWidth <= 3560, String(chartWidth));
    await page.getByText('净权益历史明细').click();
    const replayTableRegion = page.getByRole('region', {
      name: '净权益历史表',
    });
    await replayTableRegion.getByText('200000.000000000000000001').waitFor();
    const compactMaxH = await replayTableRegion.evaluate((el) =>
      Number.parseFloat(
        el.ownerDocument.defaultView.getComputedStyle(el).maxHeight,
      ),
    );
    const expandBtn = page.getByRole('button', { name: '展开台账' });
    if ((await expandBtn.count()) > 0) {
      await expandBtn.click();
      const expandedMaxH = await replayTableRegion.evaluate((el) =>
        Number.parseFloat(
          el.ownerDocument.defaultView.getComputedStyle(el).maxHeight,
        ),
      );
      assert.ok(
        expandedMaxH > compactMaxH,
        `expected expanded maxHeight (${expandedMaxH}) > compact (${compactMaxH})`,
      );
      assert.equal(
        await page.evaluate(() => sessionStorage.length + localStorage.length),
        0,
      );
    }
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 760,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await page
      .locator(
        '.portfolio-panel[data-viewport-tier="compact"][data-dpr-tier="high"] .portfolio-chart',
      )
      .waitFor();
    assert.ok(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth + 1,
      ),
    );
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
  }
});

test('keeps server filters keyboard accessible on a phone and 1500 private portfolio valuations intact at 4K', async () => {
  const { driveEntry, driveSpec } = await import(
    '../src/testing/studyFixture.ts'
  );
  const task = driveEntry('PULLING_BOTH', 'none', '3/6/0');
  Object.assign(task.progress, {
    frequency: driveSpec.frequency,
    start_date: driveSpec.start_date,
    end_date: driveSpec.end_date,
    instrument_count: driveSpec.symbol_count + driveSpec.option_count,
    source_coverage: [
      {
        source: 'databento',
        required: 2,
        verified: 2,
        state: 'ready',
        code: 'verified',
      },
      {
        source: 'thetadata',
        required: 2,
        verified: 1,
        state: 'partial',
        code: 'syncing',
      },
      {
        source: 'drive_macro',
        required: 1,
        verified: 0,
        state: 'blocked',
        code: 'permission',
      },
    ],
  });
  const cursor = 'b'.repeat(64);
  const rows = Array.from({ length: 17 }, (_, i) =>
    driveEntry('DISCOVERED', 'none', '0/0/0', {
      ...driveSpec,
      task_id: 'batch-' + (i + 1),
      manifest_sha256: (i + 1).toString(16).padStart(64, '0'),
    }),
  );
  const history = Array.from({ length: 1500 }, (_, i) => ({
    at: new Date(Date.UTC(2020, 0, i + 1)).toISOString(),
    equity: String(10000 + i) + '.000000000000000001',
    net_cash_flow: i === 1499 ? '-1.000000000000000009' : '0.00',
    twr_return_pct: i === 4 ? null : '0.' + String(i).padStart(20, '0'),
  }));
  const last = history.at(-1);
  const planQueries = [];
  let portfolioReads = 0;
  const problems = [];
  const browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 375, height: 760 },
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    await context.routeWebSocket('**/*', async (socket) => {
      problems.push('socket');
      await socket.close();
    });
    await context.route('**/*', async (route) => {
      const request = route.request();
      const { origin: host, pathname, searchParams } = new URL(request.url());
      if (host === origin && request.method() === 'GET') {
        if (pathname === '/portfolio')
          return route.fulfill(assets.get('/strategies'));
        if (assets.has(pathname)) return route.fulfill(assets.get(pathname));
        if (pathname === '/api/v1/me/capabilities')
          return route.fulfill({
            json: {
              subject: 'admin',
              products: ['strategy_research', 'portfolio'],
              csrf_token: 'synthetic',
            },
          });
        if (pathname === plans) {
          planQueries.push(Object.fromEntries(searchParams));
          if (!searchParams.size)
            return route.fulfill({ json: { items: [task] } });
          return route.fulfill({
            json: searchParams.has('after')
              ? { items: rows.slice(16) }
              : { items: rows.slice(0, 16), next_cursor: cursor },
          });
        }
        if (pathname === '/api/v1/portfolio') {
          portfolioReads++;
          return route.fulfill({
            json: {
              state: 'available',
              snapshot: {
                as_of: last.at,
                session_date: last.at.slice(0, 10),
                currency: 'USD',
                equity: last.equity,
                balances: {
                  cash: last.equity,
                  margin_used: null,
                  margin_available: null,
                },
                daily_pnl: { realized: null, unrealized: null },
                cumulative_pnl: { realized: null, unrealized: null },
                equity_history: history,
                positions: [],
                exposure: { asset_classes: [], sectors: [] },
              },
            },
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
      problems.push(request.method() + ' ' + pathname);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(origin + '/strategies?library=studies');
    const section = page.getByRole('region', { name: '只读研究任务' });
    await section.locator('.study-pipeline').waitFor();
    const sources = section.getByRole('region', { name: '分源分区进度明细' });
    await sources.getByText('等待归档或同步核验').waitFor();
    await sources.press('ArrowRight');
    await page.waitForFunction(() => {
      const focused = globalThis.document.activeElement;
      return (
        focused?.getAttribute('aria-label') === '分源分区进度明细' &&
        focused.scrollLeft > 0
      );
    });
    await fit(page);
    const enter = async (name) =>
      section.getByRole('button', { name, exact: true }).press('Enter');
    await enter('筛选服务端列表');
    await enter('Drive 补数');
    await enter('排队中 · DISCOVERED');
    await enter('16');
    await fit(page);
    await enter('应用筛选');
    await enter('加载更多任务');
    await section.getByRole('button', { name: /batch-17/ }).press('Enter');
    await section
      .getByRole('article', { name: '任务详情' })
      .getByText(/batch-17/)
      .first()
      .waitFor();
    await fit(page);
    const filters = {
      schema: 'colab-task.v1',
      state: 'DISCOVERED',
      limit: '16',
    };
    assert.deepEqual(planQueries, [{}, filters, { ...filters, after: cursor }]);
    assert.equal(await section.locator('form,select,textarea').count(), 0);
    assert.equal(
      await page.evaluate(() => sessionStorage.length + localStorage.length),
      0,
    );

    await page.setViewportSize({ width: 3840, height: 2160 });
    await page.goto(origin + '/portfolio');
    const panel = page.locator(
      '.portfolio-panel[data-point-count="1500"][data-viewport-tier="4k"]',
    );
    await panel.locator('canvas').first().waitFor();
    await panel.locator('.portfolio-human-badge').waitFor();
    const equityBox4k = await panel.locator('.portfolio-chart').boundingBox();
    await panel.getByRole('button', { name: 'TWR 收益率' }).press('Enter');
    const plot = panel.locator(
      'figure[data-point-count="1500"] .analysis-chart-plot svg',
    );
    await plot.waitFor();
    const twrBox4k = await panel.locator('.analysis-chart-plot').boundingBox();
    assert.ok(twrBox4k.width >= 2440);
    assert.ok(
      Math.abs(equityBox4k.height - twrBox4k.height) <= 1,
      `expected CLS = 0 equal height at 4K, got equity=${equityBox4k.height} vs twr=${twrBox4k.height}`,
    );
    await panel.getByText('净权益历史明细').click();
    const table = panel.getByRole('region', { name: '净权益历史表' });
    await table.getByText(history[0].equity, { exact: true }).waitFor();
    await panel.getByRole('button', { name: '末页' }).press('Enter');
    for (const value of [last.equity, last.net_cash_flow, last.twr_return_pct])
      await table.getByText(value, { exact: true }).waitFor();
    await page.setViewportSize({ width: 375, height: 760 });
    await panel.locator('svg').first().waitFor({ state: 'detached' });
    await page
      .locator(
        '.portfolio-panel[data-viewport-tier="compact"] figure[data-point-count="1500"] svg',
      )
      .waitFor();
    const twrBoxCompact = await page
      .locator(
        '.portfolio-panel[data-viewport-tier="compact"] .analysis-chart-plot',
      )
      .boundingBox();
    await page
      .locator('.portfolio-panel[data-viewport-tier="compact"]')
      .getByRole('button', { name: '原币净值' })
      .press('Enter');
    await page
      .locator(
        '.portfolio-panel[data-viewport-tier="compact"] .portfolio-chart canvas',
      )
      .first()
      .waitFor();
    const equityBoxCompact = await page
      .locator(
        '.portfolio-panel[data-viewport-tier="compact"] .portfolio-chart',
      )
      .boundingBox();
    assert.ok(
      Math.abs(equityBoxCompact.height - twrBoxCompact.height) <= 1,
      `expected CLS = 0 equal height on phone, got equity=${equityBoxCompact.height} vs twr=${twrBoxCompact.height}`,
    );
    assert.ok(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth + 1,
      ),
    );
    assert.equal(portfolioReads, 1);
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
  }
});
