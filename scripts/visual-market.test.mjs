import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import {
  denseSeries,
  sample as syntheticSeries,
} from '../src/testing/syntheticSeries.ts';

const origin = 'http://frontend.invalid';
const dist = new URL('../dist/', import.meta.url);
const contentTypes = { js: 'text/javascript', css: 'text/css' };
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
let responses;
let browser;

before(async () => {
  const index = {
    body: readFileSync(new URL('index.html', dist)),
    contentType: 'text/html',
  };
  responses = new Map([
    ['/dashboard', index],
    ['/review-journal', index],
    ['/research-library', index],
    ['/calendar', index],
    ['/workspace', index],
    ['/trading', index],
    ['/strategies', index],
    ['/blog', index],
    ['/blog/synthetic-visual', index],
    ['/portfolio', index],
    ['/alerts', index],
    ['/settings/notifications', index],
    ['/options/flow', index],
    ['/options/exposure', index],
    ['/options/interest', index],
    ['/options/heatmap', index],
    ['/market/coverage', index],
    ['/market/radar', index],
    ['/backtests', index],
    ['/factors', index],
    ['/api/v1/system/status', { status: 503 }],
    ['/api/v1/backtests/sample', { status: 404 }],
    ['/favicon.ico', { status: 404 }],
  ]);
  for (const name of readdirSync(new URL('assets/', dist))) {
    const contentType = contentTypes[name.split('.').at(-1)];
    if (contentType) {
      responses.set(`/assets/${name}`, {
        body: readFileSync(new URL(`assets/${name}`, dist)),
        contentType,
      });
    }
  }
  browser = await chromium.launch({
    ...(process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: 'chrome' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
});

after(async () => browser?.close());

async function withOfflinePage(
  viewport,
  path,
  exercise,
  {
    search = '?market=replay',
    api = new Map(),
    deviceScaleFactor = 1,
    reducedMotion = 'no-preference',
  } = {},
) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    reducedMotion,
    locale: 'zh-CN',
    timezoneId: 'UTC',
    serviceWorkers: 'block',
    acceptDownloads: false,
  });
  let unexpectedRequests = 0;
  const scripts = new Set();
  try {
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const response = api.get(url.pathname) ?? responses.get(url.pathname);
      if (url.origin === origin && request.method() === 'GET' && response) {
        if (response.contentType === 'text/javascript')
          scripts.add(url.pathname);
        await route.fulfill(response);
      } else {
        unexpectedRequests += 1;
        await route.abort('blockedbyclient');
      }
    });
    await context.routeWebSocket('**/*', async (socket) => {
      unexpectedRequests += 1;
      await socket.close();
    });

    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(origin + path + search);
    await exercise(page, scripts);
  } finally {
    await context.close();
    assert.equal(
      unexpectedRequests,
      0,
      'Visual test attempted an unapproved HTTP or WebSocket request',
    );
  }
}

function scriptsContaining(marker) {
  const matches = [...responses]
    .filter(
      ([, response]) =>
        response.contentType === 'text/javascript' &&
        response.body.includes(marker),
    )
    .map(([path]) => path);
  assert.ok(matches.length > 0, `Missing build marker ${marker}`);
  return matches;
}

test('portfolio mode selection keeps anonymous access, live code and replay separate', async () => {
  const viewport = { width: 1280, height: 820 };
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'anonymous', products: [] } },
    ],
  ]);
  const replay = scriptsContaining('account-dashboard-synthetic-v1');
  const live = scriptsContaining('账户数据源尚未接入');
  await withOfflinePage(
    viewport,
    '/portfolio',
    async (page, scripts) => {
      await page.getByLabel('管理令牌').waitFor();
      assert.ok(![...live, ...replay].some((path) => scripts.has(path)));
      await page.goto(origin + '/portfolio?portfolio=replay&view=accounts');
      await page.getByRole('region', { name: '账户对比' }).waitFor();
      assert.ok(replay.some((path) => scripts.has(path)));
      await page.goBack();
      await page.getByLabel('管理令牌').waitFor();
      assert.equal(await page.getByText('合成回放 · 示例数据').count(), 0);
    },
    { search: '', api },
  );
});

test('production routes defer non-entry pages and fetch fixtures only for replay', async () => {
  const viewport = { width: 1440, height: 900 };
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'anonymous', products: [] } },
    ],
    ['/api/v1/blog/posts', { json: { items: [], next_offset: null } }],
  ]);
  const adminApi = new Map([
    [
      '/api/v1/me/capabilities',
      {
        json: {
          subject: 'admin',
          products: [
            'restricted_market_data',
            'strategy_research',
            'portfolio',
          ],
        },
      },
    ],
    ['/api/v1/strategies', { json: { items: [] } }],
    [
      '/api/v1/options/open-interest',
      {
        status: 503,
        json: {
          error: { code: 'finance_unavailable', message: 'synthetic offline' },
        },
      },
    ],
    [
      '/api/v1/portfolio',
      {
        json: {
          state: 'disconnected',
          reason: 'account_source_unconfigured',
        },
      },
    ],
  ]);
  const fixtureScripts = [
    'market-terminal-v1',
    'options-terminal-v1',
    'fertile.fixture-strategy-runs.v1',
    'account-portfolio-synthetic-v1',
  ].map(scriptsContaining);
  const analysisScripts = [...responses.keys()].filter((path) =>
    /^\/assets\/(?:analysisChartRenderer|zrender)-.*\.js$/.test(path),
  );
  assert.equal(analysisScripts.length, 2);
  const marketCharts = [...responses.keys()].filter((path) =>
    /^\/assets\/lightweight-charts-.*\.js$/.test(path),
  );
  assert.equal(marketCharts.length, 1);
  const blogScript = scriptsContaining('暂无文章');
  const otherResearchPages = [
    ...scriptsContaining('因子视图'),
    ...scriptsContaining('历史均线回测'),
  ];
  const loaded = (scripts, assets) => assets.some((path) => scripts.has(path));

  await withOfflinePage(
    viewport,
    '/dashboard',
    async (page, scripts) => {
      await page.getByRole('button', { name: '建立管理员会话' }).waitFor();
      assert.ok(!loaded(scripts, blogScript));
      assert.ok(!loaded(scripts, marketCharts));
      assert.ok(!loaded(scripts, analysisScripts));
      const nav = page.getByRole('navigation', { name: '主导航' });
      await nav.getByRole('button', { name: '数据链路与运维' }).click();
      const { promise: blogReady, resolve: releaseBlog } =
        Promise.withResolvers();
      try {
        for (const asset of blogScript) {
          await page.route(origin + asset, async (route) => {
            await blogReady;
            await route.fallback();
          });
        }
        await nav.getByRole('link', { name: '博客' }).click();
        await page
          .getByRole('status')
          .filter({ hasText: '正在加载页面…' })
          .waitFor();
      } finally {
        releaseBlog();
      }
      await page.getByRole('heading', { name: '博客' }).waitFor();
      await page.getByText('暂无文章', { exact: true }).waitFor();
      assert.ok(loaded(scripts, blogScript));
      assert.ok(!loaded(scripts, marketCharts));
      assert.ok(!loaded(scripts, analysisScripts));
      assert.ok(!fixtureScripts.some((assets) => loaded(scripts, assets)));
    },
    { search: '', api },
  );

  for (const [path, expected] of [
    ['/options/flow', '流水合约 IBKR ConId'],
    ['/options/interest', '回到今日 0DTE'],
    ['/strategies', '暂无登记的策略版本。'],
    ['/portfolio', '账户数据源尚未接入'],
  ]) {
    await withOfflinePage(
      viewport,
      path,
      async (page, scripts) => {
        await page.getByText(expected, { exact: true }).waitFor();
        assert.ok(!loaded(scripts, marketCharts), path);
        assert.ok(!loaded(scripts, otherResearchPages), path);
        assert.ok(!loaded(scripts, analysisScripts), path);
        assert.ok(
          !fixtureScripts.some((assets) => loaded(scripts, assets)),
          path,
        );
      },
      { search: '', api: adminApi },
    );
  }

  for (const [index, path, search, expected] of [
    [0, '/dashboard', '?market=replay', 'Fixture · 示例数据'],
    [1, '/options/flow', '?market=replay', 'Fixture · 示例数据'],
    [2, '/strategies', '?research=replay', '查看示例策略详情'],
    [3, '/portfolio', '?portfolio=replay', '合成回放 · 示例数据'],
  ]) {
    await withOfflinePage(
      viewport,
      path,
      async (page, scripts) => {
        await page.getByText(expected, { exact: true }).waitFor();
        if (path === '/dashboard') assert.ok(loaded(scripts, marketCharts));
        if (path !== '/dashboard' && path !== '/portfolio')
          assert.ok(!loaded(scripts, marketCharts), path);
        assert.ok(!loaded(scripts, otherResearchPages), path);
        assert.deepEqual(
          fixtureScripts.map((assets) => loaded(scripts, assets)),
          fixtureScripts.map((_assets, fixture) => fixture === index),
          path,
        );
      },
      { search, api },
    );
  }
});

for (const [name, target, marker, expected] of [
  ['blog', '/blog?offset=0#workspace', '暂无文章', '暂无文章'],
  [
    'research replay',
    '/strategies?research=replay#workspace',
    'fertile.fixture-strategy-runs.v1',
    '查看示例策略详情',
  ],
]) {
  test(`missing ${name} module recovers on explicit retry at the same URL`, async () => {
    const api = new Map([
      [
        '/api/v1/me/capabilities',
        { json: { subject: 'anonymous', products: [] } },
      ],
      ['/api/v1/blog/posts', { json: { items: [], next_offset: null } }],
    ]);
    await withOfflinePage(
      { width: 1440, height: 900 },
      '/dashboard',
      async (page) => {
        const assets = scriptsContaining(marker);
        assert.equal(assets.length, 1);
        const asset = origin + assets[0];
        await page.route(asset, (route) => route.fulfill({ status: 404 }));
        let documents = 0;
        page.on('request', (request) => {
          if (request.isNavigationRequest()) documents++;
        });
        await page.goto(origin + target);
        const card = page.getByRole('region', { name: '页面错误' });
        await card.waitFor();
        await page.getByRole('navigation', { name: '主导航' }).waitFor();
        assert.equal(documents, 1);
        await page.unroute(asset);
        await card.getByRole('button').click();
        await page.getByText(expected, { exact: true }).waitFor();
        assert.equal(documents, 2);
        assert.equal(page.url(), origin + target);
      },
      { search: '', api },
    );
  });
}

async function withTerminal(viewport, exercise) {
  await withOfflinePage(viewport, '/dashboard', async (page) => {
    const terminal = page.getByRole('region', { name: '行情终端' });
    await terminal.getByRole('heading', { name: 'BTC-USD' }).waitFor();
    assert.equal(
      await terminal.getAttribute('data-fixture-seed'),
      'market-terminal-v1',
    );
    const chart = terminal.getByRole('region', { name: '主 K 线与成交量' });
    await chart.getByText('Fixture · 示例数据').waitFor();
    await chart.locator('canvas').first().waitFor();
    await exercise(page, terminal, chart);
  });
}

async function assertRendered(locator) {
  // Keep the render in memory regardless of the test outcome.
  const png = await locator.screenshot({ animations: 'disabled' });
  assert.ok(png.subarray(0, pngSignature.length).equals(pngSignature));
  assert.ok(png.readUInt32BE(16) > 0);
  assert.ok(png.readUInt32BE(20) > 0);
}

test('mobile dashboard keeps the seven benchmark slots in a scrollable strip', async () => {
  await withTerminal({ width: 390, height: 844 }, async (page) => {
    const strip = page.getByRole('region', { name: '宏观基准' });
    const list = strip.getByRole('list');
    const cells = list.getByRole('listitem');
    assert.deepEqual(await cells.locator('strong').allTextContents(), [
      'SPX',
      'NDX',
      'VIX',
      'US10Y',
      'DXY',
      'BTC',
      'ETH',
    ]);
    assert.equal(await cells.nth(3).getByText('未接入').count(), 1);
    assert.equal(
      await cells.nth(5).getByText('67529.712500', { exact: false }).count(),
      1,
    );
    assert.equal(await cells.nth(5).getByText(/延迟/).count(), 1);
    assert.ok(
      await list.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      ),
    );
    assert.ok(
      await page.evaluate(() => {
        const root = globalThis.document.documentElement;
        return root.scrollWidth <= root.clientWidth;
      }),
    );
  });
});

test('desktop navigation stays sticky and opens its business groups on hover', async () => {
  await withOfflinePage(
    { width: 1440, height: 900 },
    '/dashboard',
    async (page) => {
      const header = page.getByRole('banner');
      const market = header.getByRole('button', { name: '态势与看盘' });
      await market.hover();
      const dashboard = header.getByRole('link', { name: '仪表盘' });
      await dashboard.waitFor();
      assert.equal(await dashboard.getAttribute('aria-current'), 'page');
      assert.equal(
        await dashboard.getAttribute('href'),
        '/dashboard?market=replay&research=replay',
      );
      assert.equal(
        await header.evaluate(
          (element) =>
            element.ownerDocument.defaultView.getComputedStyle(element)
              .position,
        ),
        'sticky',
      );
      const box = await header.boundingBox();
      assert.ok(box && box.height <= 56);
    },
    { search: '?market=replay&research=replay' },
  );
});

test('tablet navigation uses a single row and its drawer closes on Escape or selection', async () => {
  await withOfflinePage(
    { width: 820, height: 1180 },
    '/dashboard',
    async (page) => {
      const header = page.getByRole('banner');
      const menu = header.getByRole('button', { name: '打开导航菜单' });
      await menu.waitFor();
      assert.equal((await header.boundingBox())?.height, 52);
      await menu.click();
      const drawer = page.getByRole('dialog', { name: '导航菜单' });
      await drawer.waitFor();
      assert.equal(
        await drawer
          .getByRole('link', { name: '仪表盘' })
          .getAttribute('aria-current'),
        'page',
      );
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      assert.ok(
        await menu.evaluate(
          (element) => element === element.ownerDocument.activeElement,
        ),
      );
      await menu.click();
      await drawer.getByRole('link', { name: '交易' }).click();
      await drawer.waitFor({ state: 'hidden' });
      await page.waitForURL('**/trading?market=replay&research=replay');
      await menu.click();
      await drawer.waitFor();
      await page.goBack();
      await page.waitForURL('**/dashboard?market=replay&research=replay');
      await drawer.waitFor({ state: 'hidden' });
      await page.getByRole('region', { name: '行情终端' }).waitFor();
    },
    { search: '?market=replay&research=replay' },
  );
});

test('four-domain panels, the session capsule and the header fit every breakpoint without overflow', async () => {
  for (const width of [320, 390, 820, 1079, 1080, 1279, 1440]) {
    await withOfflinePage(
      { width, height: 900 },
      '/dashboard',
      async (page) => {
        const header = page.getByRole('banner');
        const capsule = header.getByRole('button', { name: /^会话与权限 · / });
        await capsule.waitFor();
        const box = await header.boundingBox();
        assert.ok(box);
        if (width >= 1080)
          assert.ok(box.height <= 56, `${width}: ${box.height}`);
        else assert.equal(box.height, 52, `${width}px header`);
        const fits = () =>
          page.evaluate(() => {
            const root = globalThis.document.documentElement;
            return root.scrollWidth <= root.clientWidth;
          });
        assert.ok(await fits(), `${width}px overflows`);
        if (width >= 1080) {
          for (const domain of [
            '态势与看盘',
            '期权与组合风控',
            '量化研究与回测',
            '数据链路与运维',
          ]) {
            await header.getByRole('button', { name: domain }).click();
            const panel = header.locator('.nav-panel:not([hidden])');
            await panel.waitFor();
            const rect = await panel.boundingBox();
            assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width);
            assert.equal(
              await panel.locator('[role="group"]').count(),
              2,
              `${domain} has core and deep columns`,
            );
            await page.keyboard.press('Escape');
            await panel.waitFor({ state: 'hidden' });
          }
        }
        await capsule.click();
        const details = page.getByRole('group', { name: '会话与权限详情' });
        await details.waitFor();
        const rect = await details.boundingBox();
        assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width);
        assert.ok(await fits(), `${width}px capsule overflows`);
        await page.keyboard.press('Escape');
        await details.waitFor({ state: 'hidden' });
      },
      { search: '?market=replay&research=replay' },
    );
  }
});

test('private library reads the article and precise evidence on mobile and desktop', async () => {
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'admin', products: ['strategy_research'] } },
    ],
    [
      '/api/v1/research/library',
      {
        json: {
          version: 1,
          as_of: '2025-02-02',
          published_at: '2025-02-03T00:01:00Z',
          documents: [
            {
              id: 'analysis',
              title: '合成研究报告',
              kind: 'strategy',
              source_url: 'https://docs.google.com/document/d/sample/edit',
              sections: [
                {
                  heading: '估计方法',
                  body: '合成研究的说明。',
                  table: [
                    ['窗口', '可用样本'],
                    ['首个窗口', '200'],
                  ],
                },
              ],
            },
          ],
          tables: [
            {
              id: 'log',
              kind: 'kol',
              title: '合成记录',
              source_url:
                'https://docs.google.com/spreadsheets/d/sample/edit#gid=10',
              description: '虚构数据',
              date_column: '日期',
              category_column: '类别',
              columns: [
                '日期',
                '类别',
                '结果',
                '胜率',
                '价位',
                '条件',
                '原始编号',
              ],
              rows: [1, 2, 3, 4].map((k) => [
                '2025-01-0' + k,
                '示例',
                '待核对',
                k * 10 + '%',
                '1234.500',
                '示例条件',
                '9007199254740993' + k,
              ]),
            },
          ],
        },
      },
    ],
  ]);
  for (const width of [320, 1280]) {
    await withOfflinePage(
      { width, height: 850 },
      '/research-library',
      async (page) => {
        await page.getByRole('heading', { name: '估计方法' }).waitFor();
        await page.getByRole('button', { name: '放大正文' }).click();
        const fits = () =>
          page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.document.documentElement.clientWidth,
          );
        assert.ok(await fits());
        if (width < 900) await page.getByLabel('阅读内容').selectOption('log');
        else await page.getByRole('button', { name: /合成记录/ }).click();
        await page.getByRole('slider').press('ArrowLeft');
        assert.match(
          await page.getByRole('slider').getAttribute('aria-valuetext'),
          /2025-01-03 30%/,
        );
        await page.getByRole('button', { name: '展开第 1 条' }).click();
        await page.getByText('90071992547409934').waitFor();
        assert.match(page.url(), /view=log/);
        assert.ok(await fits());
      },
      { search: '', api },
    );
  }
});

test('private review journal persists a synthetic run note in the mobile layout', async () => {
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'admin', products: ['strategy_research'] } },
    ],
  ]);
  await withOfflinePage(
    { width: 390, height: 844 },
    '/review-journal',
    async (page) => {
      const form = page.getByRole('form', { name: '新增复盘' });
      await form.getByLabel('标题').fill('合成复盘');
      await form.getByLabel('复盘内容').fill('离线合成记录');
      await form.getByLabel('关联类型').selectOption('run');
      await form
        .getByRole('textbox', { name: '回测 Run ID' })
        .fill('9007199254740993');
      await form.getByRole('button', { name: '保存复盘' }).click();
      await page.getByRole('status').getByText('已保存复盘。').waitFor();
      await page.reload();
      await page.getByRole('heading', { name: '合成复盘' }).waitFor();
      assert.equal(
        await page
          .getByRole('link', { name: '9007199254740993' })
          .getAttribute('href'),
        '/backtests?run=9007199254740993',
      );
      const storageCountBefore = await page.evaluate(
        () => localStorage.length + sessionStorage.length,
      );
      const filterGroup = page.getByRole('group', {
        name: '按引用类型筛选复盘',
      });
      await filterGroup.getByRole('button', { name: '行情' }).click();
      await page.getByText('没有符合当前筛选条件的复盘记录。').waitFor();
      await filterGroup.getByRole('button', { name: '回测 Run' }).click();
      await page.getByRole('heading', { name: '合成复盘' }).waitFor();
      await page.getByLabel('检索已保存复盘').fill('9007199254740993');
      await page.getByRole('heading', { name: '合成复盘' }).waitFor();
      assert.equal(
        await page.evaluate(() => localStorage.length + sessionStorage.length),
        storageCountBefore,
      );
      assert.ok(
        await page.evaluate(() => {
          const root = globalThis.document.documentElement;
          return root.scrollWidth <= root.clientWidth;
        }),
      );
      api.set('/api/v1/me/capabilities', {
        json: { subject: 'public', products: [] },
      });
      await page.goto(`${origin}/review-journal?research=replay`);
      await page.getByText('此页面需要 web 管理员会话。').waitFor();
      assert.equal(await form.count(), 0);
      assert.equal(
        await page.getByRole('heading', { name: '合成复盘' }).count(),
        0,
      );
    },
    { search: '', api },
  );
});

test('replay Next Up and chart time markers stay usable on a narrow dashboard', async () => {
  await withOfflinePage(
    { width: 390, height: 844 },
    '/dashboard',
    async (page) => {
      const next = page.getByRole('region', { name: 'Next Up' });
      await next.getByText('合成高冲击事件', { exact: true }).waitFor();
      assert.equal(await next.getByText('合成中冲击事件').count(), 0);
      await next.getByRole('combobox').selectOption('24');
      assert.equal(await next.getByText('合成稍后事件').count(), 0);
      const timeline = page.getByRole('list', { name: 'K 线时间轴事件' });
      await timeline.getByText(/合成高冲击事件/).waitFor();
      assert.equal(await timeline.getByText(/图表时段之后/).count(), 1);
      assert.ok(
        await page.evaluate(() => {
          const root = globalThis.document.documentElement;
          return root.scrollWidth <= root.clientWidth;
        }),
      );
      const calendar = next.getByRole('link', { name: '事件日历' });
      assert.equal(
        await calendar.getAttribute('href'),
        '/calendar?market=replay&research=replay&calendar=replay',
      );
      await calendar.click();
      await page.getByRole('heading', { name: '事件日历' }).waitFor();
    },
    { search: '?market=replay&research=replay&calendar=replay' },
  );
});

test('mobile public blog reads a synthetic article and returns by keyboard', async () => {
  const article = {
    slug: 'synthetic-visual',
    title: '合成博客标题',
    summary: '合成博客摘要',
    author: '合成作者',
    published_at: '2026-01-02T03:04:05Z',
  };
  const body = `合成第一段。\n\n<em>此行保留字面标记</em>\n${'sample'.repeat(28)}\n合成末行。`;
  const json = (data) => ({
    contentType: 'application/json',
    body: JSON.stringify(data),
  });
  await withOfflinePage(
    { width: 390, height: 844 },
    '/blog',
    async (page, scripts) => {
      const link = page.getByRole('link', { name: article.title });
      await link.waitFor();
      await page.getByText(article.summary).waitFor();
      assert.equal(
        await page.getByRole('button', { name: '搜索标的' }).count(),
        0,
      );
      assert.equal(
        await page.locator('html').evaluate((element) => element.scrollWidth),
        390,
      );
      await link.focus();
      await page.keyboard.press('Enter');
      await page
        .getByRole('heading', { level: 1, name: article.title })
        .waitFor();
      const content = page.getByRole('article').locator('.blog-body');
      assert.equal(await content.textContent(), body);
      assert.equal(await content.locator('em').count(), 0);
      assert.equal(
        await content.evaluate(
          (element) => globalThis.getComputedStyle(element).whiteSpace,
        ),
        'pre-wrap',
      );
      assert.equal(
        await page.locator('html').evaluate((element) => element.scrollWidth),
        390,
      );
      await page.getByRole('link', { name: '返回博客' }).focus();
      await page.keyboard.press('Enter');
      await link.waitFor();
      assert.ok(
        !scriptsContaining('fertile.fixture-strategy-runs.v1').some((asset) =>
          scripts.has(asset),
        ),
      );
    },
    {
      search: '?market=replay&research=replay&calendar=replay',
      api: new Map([
        ['/api/v1/blog/posts', json({ items: [article], next_offset: null })],
        ['/api/v1/blog/posts/synthetic-visual', json({ ...article, body })],
      ]),
    },
  );
});

test('desktop chart captures only the seeded synthetic replay', async () => {
  await withTerminal(
    { width: 1440, height: 900 },
    async (_page, terminal, chart) => {
      const quote = terminal.getByRole('complementary', { name: '报价与来源' });
      await quote.getByText('67529.712500', { exact: true }).waitFor();
      await quote
        .getByText('数据延迟 15 分钟（模拟）', { exact: true })
        .waitFor();
      assert.equal(await terminal.getByText('Fixture · 示例数据').count(), 1);
      await chart.getByRole('button', { name: '4 小时' }).click();
      assert.equal(
        await chart
          .getByRole('button', { name: '4 小时' })
          .getAttribute('aria-pressed'),
        'true',
      );
      await assertRendered(terminal);
    },
  );
});

test('mobile chart and exact quote are visible before scrolling', async () => {
  const viewport = { width: 390, height: 844 };
  await withTerminal(viewport, async (page, terminal, chart) => {
    const canvas = await chart.locator('canvas').first().boundingBox();
    assert.ok(canvas && canvas.y >= 0 && canvas.y < viewport.height);
    const quote = chart
      .locator('.market-compact-quote')
      .getByText('67529.712500', { exact: true });
    await quote.waitFor();
    const quoteBox = await quote.boundingBox();
    assert.ok(
      quoteBox &&
        quoteBox.y >= 0 &&
        quoteBox.y + quoteBox.height <= viewport.height,
    );
    const details = terminal.getByRole('button', { name: '筛选/详情' });
    assert.equal(await details.getAttribute('aria-expanded'), 'false');
    assert.equal(await terminal.getByLabel('起始日期').isVisible(), false);
    assert.equal(
      await page.locator('html').evaluate((element) => element.scrollWidth),
      viewport.width,
    );
  });
});

test('first-screen health deck defaults collapsed on mobile replay and shows public health above unlock on anonymous desktop', async () => {
  await withTerminal(
    { width: 390, height: 844 },
    async (page, _terminal, chart) => {
      const expand = page.getByRole('button', { name: '展开态势舱' });
      await expand.waitFor();
      assert.equal(await expand.getAttribute('aria-expanded'), 'false');
      const coverageQuick = page.getByRole('link', { name: '分钟空洞图' });
      assert.ok(await coverageQuick.isVisible());
      const canvas = await chart.locator('canvas').first().boundingBox();
      assert.ok(canvas && canvas.y >= 0 && canvas.y < 844);
    },
  );

  const anonApi = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'anonymous', products: [] } },
    ],
    [
      '/api/v1/system/status',
      {
        json: {
          web: {
            version: '1.2.0',
            commit: 'a1b2c3d4e5f6',
            started_at: '2026-11-02T14:00:00Z',
          },
          database: { ok: true, latency_ms: 11 },
          finance: { ok: true, latency_ms: 19, circuit: 'closed' },
          market: {
            state: 'ready',
            source: 'synthetic',
            fresh: true,
            instrument_count: 8,
            stale_count: 0,
            updated_at: '2026-11-02T15:30:00Z',
          },
          notifications: { state: 'idle' },
        },
      },
    ],
  ]);
  await withOfflinePage(
    { width: 1280, height: 900 },
    '/dashboard',
    async (page) => {
      await page
        .getByRole('heading', { name: '全局健康与态势总览舱' })
        .waitFor();
      const collapse = page.getByRole('button', { name: '收起态势舱' });
      assert.equal(await collapse.getAttribute('aria-expanded'), 'true');
      await page
        .getByRole('heading', { name: '解锁受限行情与全域管理员态势' })
        .waitFor();
      const webCard = await page
        .getByRole('heading', { name: 'Web 服务' })
        .boundingBox();
      const unlockCard = await page
        .getByRole('heading', { name: '解锁受限行情与全域管理员态势' })
        .boundingBox();
      assert.ok(webCard && unlockCard && webCard.y < unlockCard.y);
    },
    { search: '', api: anonApi },
  );
});

test('a mobile dashboard links directly to the selected US instrument minute map', async () => {
  await withOfflinePage(
    { width: 390, height: 844 },
    '/dashboard',
    async (page) => {
      const link = page.getByRole('link', { name: /AAPL 分钟空洞图/ });
      await link.waitFor();
      assert.ok(await link.isVisible());
      await link.click();
      await page.getByLabel('交易日分钟空洞图').waitFor();
      assert.equal(
        await page.getByLabel('标的代码', { exact: true }).inputValue(),
        'AAPL',
      );
      assert.equal(new URL(page.url()).searchParams.get('symbol'), 'AAPL');
    },
    { search: '?market=replay&instrument=AAPL.XNAS' },
  );
});

test('keyboard symbol search opens the exact replay chart and restores focus on cancel', async () => {
  await withOfflinePage(
    { width: 1440, height: 900 },
    '/dashboard',
    async (page) => {
      const trigger = page.getByRole('button', { name: '搜索标的' });
      await trigger.focus();
      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog', { name: '搜索行情标的' });
      const input = dialog.getByRole('combobox');
      await input.waitFor();
      assert.equal(
        await input.evaluate(
          (node) => node === node.ownerDocument.activeElement,
        ),
        true,
      );
      await input.fill('不存在的合成标的');
      await dialog.getByText('没有匹配的行情标的。').waitFor();
      await input.fill('aapl');
      await dialog.getByRole('option', { name: /AAPL\.XNAS/ }).waitFor();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      const chart = page.getByRole('region', { name: '主 K 线与成交量' });
      await chart.getByRole('heading', { name: 'AAPL.XNAS' }).waitFor();
      await chart.locator('canvas').first().waitFor();
      const { hash, searchParams } = new URL(page.url());
      assert.equal(hash, '#market-chart');
      assert.equal(searchParams.get('market'), 'replay');
      assert.equal(searchParams.get('research'), 'replay');
      assert.equal(searchParams.get('instrument'), 'AAPL.XNAS');
      assert.equal(
        await chart.evaluate(
          (node) => node === node.ownerDocument.activeElement,
        ),
        true,
      );
      await trigger.focus();
      await page.keyboard.press('Meta+k');
      await input.waitFor();
      assert.equal(
        await input.evaluate(
          (node) => node === node.ownerDocument.activeElement,
        ),
        true,
      );
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(
        await trigger.evaluate(
          (node) => node === node.ownerDocument.activeElement,
        ),
        true,
      );
      await page.keyboard.press('Control+k');
      await input.waitFor();
      await page.goBack();
      await page.waitForURL('**/dashboard?market=replay&research=replay');
      await dialog.waitFor({ state: 'hidden' });
      await page.goForward();
      await page.waitForURL('**/dashboard?*instrument=AAPL.XNAS*');
      assert.equal(await dialog.count(), 0);
    },
    { search: '?market=replay&research=replay' },
  );
});

test('anonymous symbol search does not fetch a restricted market catalog', async () => {
  await withOfflinePage(
    { width: 820, height: 1180 },
    '/dashboard',
    async (page) => {
      await page.getByRole('button', { name: '搜索标的' }).waitFor();
      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog', { name: '搜索行情标的' });
      await dialog.getByText('当前会话无权搜索行情标的。').waitFor();
      assert.equal(await dialog.getByRole('option').count(), 0);
      assert.equal(await dialog.getByRole('combobox').count(), 0);
      assert.equal(
        await dialog.getByRole('searchbox', { name: '命令' }).isVisible(),
        true,
      );
    },
    {
      search: '',
      api: new Map([
        [
          '/api/v1/me/capabilities',
          { json: { subject: 'anonymous', products: ['system'] } },
        ],
      ]),
    },
  );
});

test('mobile quote drawer captures only the seeded synthetic replay', async () => {
  await withTerminal({ width: 390, height: 844 }, async (page, terminal) => {
    await terminal.getByRole('button', { name: '自选与搜索' }).click();
    const watchlist = page.getByRole('dialog', { name: '自选与搜索' });
    const groups = watchlist.getByRole('tablist', { name: '自选分组' });
    assert.equal(
      await groups
        .getByRole('tab', { name: '默认自选' })
        .getAttribute('aria-selected'),
      'true',
    );
    await watchlist
      .getByRole('combobox', { name: '排序' })
      .selectOption('volumeRatio');
    await watchlist
      .getByText(/量比 \d+\.\d+×/)
      .first()
      .waitFor();
    assert.ok(
      await watchlist.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    );
    assert.deepEqual(
      await watchlist.evaluate((element) => {
        const view = element.ownerDocument.defaultView;
        return [
          view.getComputedStyle(element).animationName,
          view.getComputedStyle(element, '::backdrop').backdropFilter,
        ];
      }),
      ['market-drawer-slide', 'blur(6px)'],
    );
    await watchlist.getByRole('button', { name: /ETH-USD/ }).click();
    const opener = terminal.getByRole('button', { name: '报价与深度' });
    await opener.click();
    const drawer = page.getByRole('dialog', { name: '报价与深度' });
    await drawer.getByText('3476.792800', { exact: true }).waitFor();
    await assertRendered(drawer);
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    assert.equal(
      await opener.evaluate(
        (element) => element === element.ownerDocument.activeElement,
      ),
      true,
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await opener.click();
    await drawer.waitFor();
    assert.equal(
      await drawer.evaluate(
        (element) =>
          element.ownerDocument.defaultView.getComputedStyle(element)
            .animationName,
      ),
      'none',
    );
  });
});

test('portfolio amounts and history are readable while the plot downloads', async () => {
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'anonymous', products: [] } },
    ],
  ]);
  await withOfflinePage(
    { width: 390, height: 844 },
    '/portfolio',
    async (page) => {
      await page.getByRole('button', { name: '建立管理员会话' }).waitFor();
      const { promise, resolve } = Promise.withResolvers();
      const equity = page.getByRole('region', { name: '净权益曲线' });
      await page.route('**/assets/lightweight-charts-*.js', async (route) => {
        await promise;
        await route.fallback();
      });
      try {
        await page.goto(origin + '/portfolio?portfolio=replay', {
          waitUntil: 'domcontentloaded',
        });
        await equity.getByText('200000.000000000000000001 USD').waitFor();
        await equity.getByText('净权益历史明细').click();
        await equity.getByText('197700.125000', { exact: true }).waitFor();
        assert.equal(await equity.locator('canvas').count(), 0);
      } finally {
        resolve();
      }
      await equity.locator('canvas').first().waitFor();
      await equity.getByRole('region', { name: '净权益历史表' }).waitFor();
    },
    { search: '', api },
  );
});

test('mobile portfolio replay renders the equity curve and contains wide holdings', async () => {
  const viewport = { width: 390, height: 844 };
  await withOfflinePage(
    viewport,
    '/portfolio',
    async (page) => {
      const portfolio = page.getByRole('region', {
        name: '账户与组合',
        exact: true,
      });
      await portfolio.getByText('合成回放 · 示例数据').waitFor();
      assert.equal(
        await portfolio.getAttribute('data-fixture-seed'),
        'account-portfolio-synthetic-v1',
      );
      const equity = portfolio.getByRole('region', { name: '净权益曲线' });
      await equity.locator('canvas').first().waitFor();
      await equity.getByText('200000.000000000000000001 USD').waitFor();
      const credit = equity.getByRole('link', {
        name: 'Lightweight Charts™ by TradingView',
      });
      assert.ok(await credit.isVisible());
      assert.equal(
        await credit.getAttribute('href'),
        'https://www.tradingview.com/',
      );
      const notice = equity.getByRole('link', { name: '许可与署名' });
      assert.ok(await notice.isVisible());
      assert.equal(
        await notice.getAttribute('href'),
        '/third-party/lightweight-charts/NOTICE',
      );
      assert.ok(
        await equity.getByText('© 2026 TradingView, Inc.').isVisible(),
      );
      const positions = portfolio.getByRole('region', { name: '持仓表' });
      assert.ok(
        await positions.evaluate(
          (element) => element.scrollWidth > element.clientWidth,
        ),
      );
      assert.equal(
        await page.locator('html').evaluate((element) => element.scrollWidth),
        viewport.width,
      );
    },
    { search: '?portfolio=replay' },
  );
});

test('keyboard periods aggregate closed candles and show an independent SPY reference', async () => {
  await withTerminal(
    { width: 1440, height: 900 },
    async (page, _terminal, chart) => {
      const periods = chart.getByRole('group', { name: 'K 线周期' });
      const hourly = periods.getByRole('button', { name: '1 小时' });
      await hourly.focus();
      await page.keyboard.press('ArrowLeft');
      const fifteen = periods.getByRole('button', { name: '15 分钟' });
      assert.equal(await fifteen.getAttribute('aria-pressed'), 'true');
      await chart.getByText(/由 1m 聚合/).waitFor();
      await chart.getByText('叠加与标记', { exact: true }).click();
      await chart.getByRole('checkbox', { name: '基准 SPY（左轴）' }).check();
      await chart.getByText(/SPY 基准 · 美国综合 · 合成回放/).waitFor();
      await chart.getByText('SPY · 收盘（USD，左轴）').waitFor();
      await chart
        .getByRole('checkbox', { name: '均线、布林带、VWAP、RSI 与 MACD' })
        .check();
      await chart.getByText('指标值为合成示意').waitFor();
      const readout = chart.locator('.market-chart-indicator');
      await readout.getByText('Wilder RSI (7)', { exact: true }).waitFor();
      await readout.getByText('MACD (3, 6, 3)', { exact: true }).waitFor();
      await fifteen.focus();
      await page.keyboard.press('End');
      assert.equal(
        await periods
          .getByRole('button', { name: '周线' })
          .getAttribute('aria-pressed'),
        'true',
      );
      await chart
        .getByText('该周期暂无来源数据或可核验的完整聚合区间。')
        .waitFor();
    },
  );
});

test('mobile depth drawer explains dates before synthetic collection', async () => {
  await withTerminal({ width: 390, height: 844 }, async (page, terminal) => {
    await terminal.getByRole('button', { name: '筛选/详情' }).click();
    await terminal.getByLabel('起始日期').fill('2026-11-16');
    await terminal.getByLabel('结束日期（不含）').fill('2026-11-17');
    await terminal.getByRole('button', { name: '报价与深度' }).click();
    const drawer = page.getByRole('dialog', { name: '报价与深度' });
    const depth = drawer.getByRole('region', { name: '盘口深度' });
    await depth.getByText('采集开始前无细节数据', { exact: true }).waitFor();
    await depth.getByText('2026-11-17', { exact: true }).waitFor();
    assert.equal(await depth.getByRole('table').count(), 0);
    await drawer.getByRole('table', { name: 'L1 最优报价' }).waitFor();
  });
});

test('multipanel workspace reflows and preserves a shared synthetic market selection while rearranging', async () => {
  await withOfflinePage(
    { width: 1440, height: 960 },
    '/workspace',
    async (page) => {
      const layout = page.locator('.market-workspace-layout');
      const chart = page.getByRole('region', { name: '行情图表' });
      const book = page.getByRole('region', { name: '订单簿', exact: true });
      const flow = page.getByRole('region', { name: '期权流水', exact: true });
      const gex = page.getByRole('region', { name: '做市商 GEX' });
      const order = () =>
        layout.locator('.market-workspace-panel-head h2').allTextContents();

      await chart.locator('canvas').first().waitFor();
      assert.equal(
        await chart
          .getByRole('link', { name: 'Lightweight Charts™ by TradingView' })
          .getAttribute('href'),
        'https://www.tradingview.com/',
      );
      await book.getByRole('table', { name: '场所订单簿' }).waitFor();
      await flow.getByRole('heading', { name: '观察与核验记录' }).waitFor();
      await gex.getByRole('heading', { name: 'GEX 分布' }).waitFor();
      const chartPosition = await chart.boundingBox();
      const bookPosition = await book.boundingBox();
      assert.ok(chartPosition.x < bookPosition.x);
      assert.equal(chartPosition.y, bookPosition.y);

      await chart.locator('.market-workspace-watchlist summary').click();
      await chart.getByRole('button', { name: /^AAPL\.XNAS/ }).click();
      await book.getByText('AAPL.XNAS · Nasdaq 场所深度').waitFor();
      const move = flow.getByRole('button', { name: '上移期权流水' });
      await move.focus();
      await page.keyboard.press('Enter');
      assert.equal(
        await move.evaluate(
          (control) => control === control.ownerDocument.activeElement,
        ),
        true,
      );
      assert.deepEqual(await order(), [
        '行情图表',
        '期权流水',
        '订单簿',
        '做市商 GEX',
      ]);
      await chart.getByRole('heading', { name: 'AAPL.XNAS' }).waitFor();
      await book.getByText('AAPL.XNAS · Nasdaq 场所深度').waitFor();

      const wide = flow.getByRole('button', { name: '期权流水通栏显示' });
      await wide.click();
      assert.equal(await wide.getAttribute('aria-pressed'), 'true');
      assert.ok((await flow.boundingBox()).width > chartPosition.width);
      await page.reload();
      await flow.waitFor();
      assert.deepEqual(await order(), [
        '行情图表',
        '期权流水',
        '订单簿',
        '做市商 GEX',
      ]);
      assert.equal(await wide.getAttribute('aria-pressed'), 'true');
      await assertRendered(layout);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: '恢复默认布局' }).click();
      assert.deepEqual(await order(), [
        '行情图表',
        '订单簿',
        '期权流水',
        '做市商 GEX',
      ]);
      assert.equal(await wide.isVisible(), false);
      assert.equal((await chart.boundingBox()).x, (await book.boundingBox()).x);
      assert.ok((await chart.boundingBox()).y < (await book.boundingBox()).y);
      assert.equal(
        await page.locator('html').evaluate((element) => element.scrollWidth),
        390,
      );
      const bookDrawerButton = chart.getByRole('button', {
        name: '报价与深度',
      });
      await bookDrawerButton.click();
      const bookDrawer = page.getByRole('dialog', { name: '报价与深度' });
      await bookDrawer.getByRole('table', { name: '场所订单簿' }).waitFor();
      await page.keyboard.press('Escape');
      await bookDrawer.waitFor({ state: 'hidden' });
      assert.equal(
        await bookDrawerButton.evaluate(
          (node) => node === node.ownerDocument.activeElement,
        ),
        true,
      );
      await page.setViewportSize({ width: 320, height: 844 });
      assert.equal(
        await page.locator('html').evaluate((element) => element.scrollWidth),
        320,
      );

      await page.getByRole('button', { name: '打开导航菜单' }).click();
      await page
        .getByRole('dialog')
        .getByRole('link', { name: '仪表盘' })
        .click();
      const entry = page.getByRole('link', { name: '打开多面板工作台' });
      assert.equal(
        await entry.getAttribute('href'),
        '/workspace?market=replay',
      );
      await entry.focus();
      await page.keyboard.press('Enter');
      await page
        .getByRole('heading', { name: '多面板工作台', level: 1 })
        .waitFor();
    },
  );
});

test('desktop trading shows exact cumulative depth only on a synchronized book', async () => {
  await withOfflinePage(
    { width: 1440, height: 900 },
    '/trading',
    async (page) => {
      const terminal = page.getByRole('region', { name: '行情终端' });
      await terminal.getByRole('button', { name: /AAPL/ }).first().click();
      const depth = terminal.getByRole('region', { name: '盘口深度' });
      const ladder = depth.getByRole('table', { name: '场所订单簿' });
      const levels = ladder.getByRole('rowheader');
      const mode = depth.getByRole('group', { name: '深度显示口径' });
      const cumulative = mode.getByRole('button', { name: '累计深度' });
      await ladder.waitFor();
      assert.deepEqual(await levels.allTextContents(), [
        '卖 4',
        '卖 3',
        '卖 2',
        '卖 1',
        '买 1',
        '买 2',
        '买 3',
        '买 4',
      ]);
      await ladder.getByText('0.020000 USD', { exact: true }).waitFor();
      await ladder.getByText('最新价', { exact: true }).waitFor();
      assert.equal(
        await mode
          .getByRole('button', { name: '单档数量' })
          .getAttribute('aria-pressed'),
        'true',
      );
      await cumulative.focus();
      await page.keyboard.press('Enter');
      assert.equal(await cumulative.getAttribute('aria-pressed'), 'true');
      const secondBid = ladder.getByRole('rowheader', { name: '买 2' });
      assert.equal(
        await secondBid.locator('..').getByRole('cell').last().textContent(),
        '360',
      );
      assert.ok(
        await ladder
          .locator('tr[data-side="bid"]')
          .first()
          .evaluate((row) =>
            row.ownerDocument.defaultView
              .getComputedStyle(row)
              .backgroundImage.includes('linear-gradient'),
          ),
      );
      await assertRendered(depth);

      await depth.getByRole('button', { name: '回放盘口断序' }).click();
      await depth.getByText('当前盘口档位已隐藏。').waitFor();
      assert.equal(await ladder.count(), 0);
      assert.equal(await cumulative.count(), 0);
      await depth.getByRole('button', { name: '回放后续增量' }).click();
      assert.equal(await ladder.count(), 0);
      await depth.getByRole('button', { name: '回放恢复快照' }).click();
      await ladder.waitFor();
      await terminal.getByLabel('起始日期').fill('2026-11-19');
      await terminal.getByLabel('结束日期（不含）').fill('2026-11-20');
      await depth.getByText('该区间没有返回盘口快照').waitFor();
      assert.equal(await ladder.count(), 0);
    },
  );
});

test('desktop options routes distinguish observation, verification, hypothesis and OI date above the fold', async () => {
  const viewport = { width: 1440, height: 900 };
  await withOfflinePage(viewport, '/options/flow', async (page) => {
    const summary = page.getByRole('region', { name: '期权数据摘要' });
    for (const route of ['期权流水', '期权敞口']) {
      if (route === '期权敞口') {
        await page.getByRole('button', { name: '期权与组合风控' }).click();
        await page.getByRole('link', { name: route }).click();
      }
      await page.getByRole('heading', { name: route, exact: true }).waitFor();
      await summary.getByText('Fixture · 示例数据').waitFor();
      assert.equal(
        await summary.locator('..').getAttribute('data-fixture-seed'),
        'options-terminal-v1:1801',
      );
      const columns = await summary.locator(':scope > *').evaluateAll((items) =>
        items.map((item) => {
          const { x, y } = item.getBoundingClientRect();
          return { x, y };
        }),
      );
      assert.equal(columns.length, 3);
      assert.ok(columns.every(({ y }) => y === columns[0].y));
      assert.ok(columns[0].x < columns[1].x && columns[1].x < columns[2].x);
      for (const label of [
        '实时观察 · 待核验',
        '历史逐笔 · 已核验',
        '假设',
        '实测项',
        'OI 基准日',
        '2026-11-18',
      ]) {
        const box = await summary
          .getByText(label, { exact: true })
          .boundingBox();
        assert.ok(
          box && box.y >= 0 && box.y + box.height <= viewport.height,
          label,
        );
      }
    }
    await page
      .getByRole('combobox', { name: '敞口情景' })
      .selectOption('dealerShort');
    await page.getByText('此情景无 flip').waitFor();
    await page
      .getByRole('combobox', { name: '敞口情景' })
      .selectOption('callPositive');
    const plot = page.getByRole('region', { name: '按行权价（USD）' });
    await plot
      .getByRole('listitem', { name: '行权价 312', exact: true })
      .waitFor();
    assert.ok(await plot.locator('.gamma-bar[data-sign="negative"]').count());
    assert.ok(await plot.locator('.gamma-bar[data-sign="positive"]').count());
    for (const marker of [
      '现价 314.78',
      'Gamma flip 314.25',
      '正值 wall 316',
      '负值 wall 312',
    ]) {
      await plot.getByText(marker, { exact: true }).waitFor();
    }
    await plot.getByText('其中 0DTE', { exact: true }).first().waitFor();
    await assertRendered(plot);
    await page
      .getByRole('region', { name: 'Gamma flip' })
      .getByText('314.25', { exact: true })
      .waitFor();
    await page.getByText('后端情景网格的过零点（当前为合成样例）').waitFor();
    await page.getByText('查看情景网格点', { exact: true }).click();
    const grid = page.getByRole('table', { name: '情景网格点' });
    for (const [spot, gex] of [
      ['314', '-250'],
      ['315', '750'],
    ]) {
      const point = grid.getByRole('rowheader', { name: spot, exact: true });
      assert.equal(
        await point.locator('..').getByRole('cell').textContent(),
        gex,
      );
    }
    await page
      .locator('.option-page-heading')
      .getByRole('combobox')
      .selectOption('QQQ');
    await page.getByText('暂无期权敞口数据').waitFor();
    assert.equal(await plot.count(), 0);
  });
});

test('mobile options keeps evidence keyboard-accessible and contains wide input tables', async () => {
  const viewport = { width: 320, height: 844 };
  await withOfflinePage(viewport, '/options/flow', async (page) => {
    const flow = page.getByRole('table', { name: '流水结果' });
    const records = flow.locator('.flow-entry');
    await records.first().waitFor();
    for (const column of [
      'time',
      'contract',
      'kind',
      'direction',
      'premium',
      'status',
    ]) {
      const positions = await records
        .locator(`.flow-cell-${column}`)
        .evaluateAll((cells) =>
          cells.map((cell) => cell.getBoundingClientRect().x),
        );
      assert.ok(
        positions.length > 1 && positions.every((x) => x === positions[0]),
        column,
      );
    }
    for (const column of ['time', 'contract']) {
      const dateFits = await records
        .first()
        .locator(`.flow-cell-${column} time`)
        .evaluate((time) => {
          const range = time.ownerDocument.createRange();
          range.setStart(time.firstChild, 0);
          range.setEnd(time.firstChild, 10);
          return range.getClientRects().length === 1;
        });
      assert.ok(dateFits, column);
    }
    const volume = flow
      .getByRole('row')
      .filter({ hasText: '累计放量' })
      .getByRole('button', { name: '证据', exact: true });
    await volume.focus();
    await page.keyboard.press('Enter');
    await page.getByText(/单笔规模未知/).waitFor();
    assert.equal(await volume.getAttribute('aria-expanded'), 'true');
    const evidence = flow.locator('.flow-evidence-row:not([hidden])');
    assert.deepEqual(
      await evidence.evaluate((row) => {
        const { animationName, backdropFilter } =
          row.ownerDocument.defaultView.getComputedStyle(row);
        return { animationName, backdropFilter };
      }),
      { animationName: 'flow-evidence-expand', backdropFilter: 'blur(6px)' },
    );
    await assertRendered(flow);
    await page.keyboard.press('Enter');
    assert.equal(await volume.getAttribute('aria-expanded'), 'false');
    await evidence.waitFor({ state: 'hidden' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.keyboard.press('Enter');
    await page.getByText(/单笔规模未知/).waitFor();
    assert.equal(
      await evidence.evaluate(
        (row) =>
          row.ownerDocument.defaultView.getComputedStyle(row).animationName,
      ),
      'none',
    );
    await page.getByText('无法回补逐笔').waitFor();
    assert.equal(
      await page.locator('html').evaluate((element) => element.scrollWidth),
      viewport.width,
    );
    await page
      .locator('.option-page-heading')
      .getByRole('combobox')
      .selectOption('QQQ');
    await page.getByText('暂无期权流水数据').waitFor();
    assert.equal(await flow.count(), 0);
    await page
      .locator('.option-page-heading')
      .getByRole('combobox')
      .selectOption('SPY');
    await page.getByRole('button', { name: '打开导航菜单' }).click();
    await page.getByRole('link', { name: '期权敞口' }).click();
    const inputs = page.getByRole('region', {
      name: '合约级 OI、IV 与 gamma',
    });
    await inputs.focus();
    assert.equal(
      await inputs.evaluate(
        (element) => element === element.ownerDocument.activeElement,
      ),
      true,
    );
    assert.equal(
      await inputs.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      ),
      true,
    );
    assert.equal(
      await page.locator('html').evaluate((element) => element.scrollWidth),
      viewport.width,
    );
  });
});

test('mobile W8 uses the live depth route and keeps the depth table keyboard accessible', async () => {
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'admin', products: ['restricted_market_data'] } },
    ],
    [
      '/api/v1/options/exposure',
      { status: 503, json: { error: { code: 'finance_contract_pending' } } },
    ],
    [
      '/api/v1/market/depth',
      {
        json: {
          access: {
            source: 'ibkr',
            product: 'nasdaq-totalview',
            license: 'synthetic',
          },
          symbol: 'AAPL',
          venue: 'XNAS',
          state: 'receiving',
          market_data_type: null,
          permissions: {
            equity_l1_confirmed: true,
            totalview_confirmed: true,
            eds_confirmed: true,
          },
          received_at: '2026-11-19T14:00:00Z',
          returned_rows: 1,
          requested_rows: 2,
          bids: [{ price: '123.1234567890123', size: '0.0000000123' }],
          asks: [],
        },
      },
    ],
  ]);
  await withOfflinePage(
    { width: 390, height: 844 },
    '/options/exposure',
    async (page) => {
      await page.getByText('敞口待接入').waitFor();
      const symbol = page.getByLabel('Nasdaq 深度标的');
      await symbol.focus();
      await page.keyboard.press('a');
      assert.equal(await symbol.inputValue(), 'AAPL');
      const table = page.getByRole('region', { name: '场所深度档位' });
      await table.getByText('123.1234567890123').waitFor();
      await table.focus();
      assert.equal(
        await table.evaluate(
          (element) => element.ownerDocument.activeElement === element,
        ),
        true,
      );
      assert.equal(
        await page.locator('html').evaluate((element) => element.scrollWidth),
        390,
      );
    },
    { search: '', api },
  );
});

test('mobile W5 alert and rule silence controls fit and follow keyboard order', async () => {
  const viewport = { width: 320, height: 640 };
  const id = '10000000-0000-4000-8000-000000000033';
  const fixture = { id, condition: 'source_unavailable', severity: 'urgent' };
  const time = '2000-01-03T12:00:00Z';
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'admin', products: ['notifications'] } },
    ],
    [
      '/api/v1/alerts',
      {
        json: {
          items: [
            {
              ...fixture,
              phase: 'triggered',
              disposition: 'pending',
              observed_at: time,
              deliveries: [],
            },
          ],
        },
      },
    ],
    [
      '/api/v1/notification-rules',
      {
        json: {
          items: [
            {
              ...fixture,
              revision: 1,
              enabled: true,
              email_enabled: true,
              min_occurrences: 1,
            },
          ],
        },
      },
    ],
    [
      `/api/v1/alerts/${id}/silence`,
      { json: { active: false, silence: null } },
    ],
    [
      `/api/v1/notification-rules/${id}/silence`,
      { json: { active: false, silence: null } },
    ],
  ]);

  for (const path of ['/alerts', '/settings/notifications']) {
    await withOfflinePage(
      viewport,
      path,
      async (page) => {
        const card = page.getByRole('region', { name: '采集源不可用' });
        const deadline = card.getByLabel('静默截止（本地时间）');
        const reason = card.getByLabel('静默原因');
        const submit = card.getByRole('button', { name: '设置静默' });
        await card.getByText('未静默').waitFor();
        await deadline.focus();
        // Chromium's native date editor has several internal tab stops.
        for (
          let tab = 0;
          tab < 8 &&
          !(await reason.evaluate(
            (element) => element === element.ownerDocument.activeElement,
          ));
          tab += 1
        ) {
          await page.keyboard.press('Tab');
        }
        assert.ok(
          await reason.evaluate(
            (element) => element === element.ownerDocument.activeElement,
          ),
        );
        await page.keyboard.press('Tab');
        assert.ok(
          await submit.evaluate(
            (element) => element === element.ownerDocument.activeElement,
          ),
        );
        assert.equal(
          await page.locator('html').evaluate((element) => element.scrollWidth),
          viewport.width,
        );
        for (const control of [deadline, reason, submit]) {
          const box = await control.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width);
        }
      },
      { search: '', api },
    );
  }
});

test('Lightweight Charts ships its license and the linked attribution notice', () => {
  const folder = 'third-party/lightweight-charts/';
  for (const file of ['LICENSE', 'NOTICE']) {
    assert.deepEqual(
      readFileSync(new URL(folder + file, dist)),
      readFileSync(new URL('../public/' + folder + file, import.meta.url)),
    );
  }
  assert.match(
    readFileSync(new URL(folder + 'NOTICE', dist), 'utf8'),
    /Copyright \(c\) 2026 TradingView, Inc\./,
  );
});

test('analysis chart distribution retains byte-exact npm notices and licenses', () => {
  const require = createRequire(import.meta.url);
  const echarts = dirname(require.resolve('echarts/core'));
  const dependencies = createRequire(join(echarts, 'package.json'));
  const zrender = dirname(dependencies.resolve('zrender/package.json'));
  const tslib = dirname(dependencies.resolve('tslib'));
  for (const [packageName, source, files] of [
    ['echarts', echarts, ['LICENSE', 'NOTICE']],
    ['zrender', zrender, ['LICENSE']],
    ['tslib', tslib, ['LICENSE.txt', 'CopyrightNotice.txt']],
  ]) {
    for (const name of files) {
      assert.deepEqual(
        readFileSync(new URL(`third-party/${packageName}/${name}`, dist)),
        readFileSync(join(source, name)),
      );
    }
  }
});

test('configured backtests render the returned equity and drawdown on desktop and narrow screens', async () => {
  const id = 42;
  const start = '2000-01-03T00:00:00Z';
  const end = '2000-01-08T00:00:00Z';
  const exact = '100.000000000000000001';
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      { json: { subject: 'admin', products: ['strategy_research'] } },
    ],
    ['/api/v1/backtests', { json: { items: [] } }],
    [
      `/api/v1/backtests/${id}`,
      {
        json: {
          id,
          status: 'succeeded',
          request: {
            strategy: 'StrategyBundle',
            source: {
              kind: 'registered',
              id: 'synthetic.analysis',
              version: '1.0.0',
            },
            content_sha256: 'c'.repeat(64),
            start,
            end,
          },
          summary: {
            currency: 'USD',
            run_manifest: {
              plan_version: 'synthetic',
              data: {},
              calendar: {},
              costs: {},
            },
            strategy_report: {
              pnl_as_of: '2000-01-07',
              equity: {
                '2000-01-07': '110.001',
                '2000-01-03': exact,
                '2000-01-05': '90.000000000000000001',
              },
              fills: [],
            },
          },
        },
      },
    ],
  ]);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 320, height: 700 },
  ]) {
    await withOfflinePage(
      viewport,
      '/backtests',
      async (page) => {
        const analysis = page.getByRole('region', { name: '净值与回撤' });
        for (const [name, stroke] of [
          ['净值曲线', '#8ad4e6'],
          ['回撤曲线', '#e7bc74'],
        ]) {
          const plot = analysis.getByRole('img', { name });
          await plot
            .locator(`svg path[stroke="${stroke}"]`)
            .first()
            .waitFor({ state: 'attached' });
          await assertRendered(plot);
        }
        const notice = analysis.getByRole('link', { name: 'NOTICE' });
        assert.equal(
          await notice.getAttribute('href'),
          '/third-party/echarts/NOTICE',
        );
        await analysis.getByText('查看逐会话净值与回撤').focus();
        await page.keyboard.press('Enter');
        const readings = analysis.getByRole('region', {
          name: '逐会话净值与回撤表',
        });
        await readings.getByText(exact, { exact: true }).waitFor();
        await readings.getByText('-10.00000000', { exact: true }).waitFor();
        assert.equal(
          await page.locator('html').evaluate((element) => element.scrollWidth),
          viewport.width,
        );
      },
      { search: `?run=${id}`, api },
    );
  }
});

test('configured backtest review locates a synthetic round trip on audited daily bars', async () => {
  const instrument = 'SYNTH.XNYS';
  const sessions = ['2000-01-03', '2000-01-04', '2000-01-05'];
  const [entry, , exit] = sessions;
  const start = `${entry}T00:00:00Z`;
  const end = '2000-01-06T00:00:00Z';
  const path = '/api/v1/backtests/43';
  const windowRequests = [];
  const fills = [
    { execution_session: entry, side: 'buy', price: '100' },
    { execution_session: exit, side: 'sell', price: '110' },
  ].map((fill, index) => ({
    ...fill,
    instrument_id: instrument,
    sequence: index + 1,
    order_id: `synthetic-${index + 1}`,
    quantity: '2',
    commission: '1',
    slippage_cost: '0.50',
    decision: {
      execution_price: fill.price,
      filled_quantity: '2',
      indicators: { synthetic_momentum: '0.123456789012345678' },
      claims: [],
    },
  }));
  const bars = sessions.map((session) => ({
    session,
    open: '100',
    high: '115',
    low: '95',
    close: '106',
    volume: '1000',
  }));
  const api = new Map([
    [
      '/api/v1/me/capabilities',
      {
        json: {
          subject: 'admin',
          products: ['strategy_research', 'restricted_market_data'],
        },
      },
    ],
    ['/api/v1/backtests', { json: { items: [] } }],
    [
      path,
      {
        json: {
          id: 43,
          status: 'succeeded',
          request: {
            strategy: 'StrategyBundle',
            source: {
              kind: 'registered',
              id: 'synthetic.review',
              version: '1.0.0',
            },
            content_sha256: 'e'.repeat(64),
            start,
            end,
          },
          summary: {
            currency: 'USD',
            review_schema: 'fertile.finance/backtest-review/v1',
            run_manifest: {
              data: { price_basis: 'synthetic_raw' },
              account: { account_type: 'cash' },
            },
            strategy_report: { pnl_as_of: exit, equity: {}, fills: [] },
          },
        },
      },
    ],
    [
      `${path}/review`,
      {
        json: {
          state: 'available',
          account_kind: 'cash',
          price_basis: 'synthetic_raw',
          benchmark_title: '合成基准',
          equity: sessions.map((session, index) => ({
            session,
            net_equity: ['1000', '990', '1018'][index],
            drawdown_pct: ['0', '-1', '0'][index],
            benchmark_equity: ['1000', '998', '1001'][index],
          })),
        },
      },
    ],
    [`${path}/review/fills`, { json: { state: 'available', items: fills } }],
    [`${path}/review/blocked`, { json: { state: 'available', items: [] } }],
    [
      `${path}/review/bars`,
      { json: { state: 'available', instrument_id: instrument, bars } },
    ],
  ]);

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 320, height: 700 },
  ]) {
    windowRequests.length = 0;
    await withOfflinePage(
      viewport,
      '/backtests',
      async (page) => {
        page.on('request', (request) => {
          const url = new URL(request.url());
          if (url.pathname === `${path}/review/bars`)
            windowRequests.push(url.searchParams);
        });
        const series = page.getByRole('region', { name: '净值与回撤' });
        await series.getByText('查看逐会话净值与回撤').click();
        await series.getByRole('columnheader', { name: /合成基准/ }).waitFor();
        const trade = page.getByRole('button', {
          name: /定位交易 SYNTH\.XNYS/,
        });
        await page.mouse.move(1, 1);
        await trade.press('Enter');
        assert.equal(await trade.getAttribute('aria-pressed'), 'true');
        await page
          .getByRole('region', { name: '开仓决策快照' })
          .getByText('0.123456789012345678', { exact: true })
          .waitFor();
        const chart = page.getByRole('figure', {
          name: `${instrument} K 线和成交量`,
        });
        await chart.locator('canvas').first().waitFor();
        await chart
          .getByRole('list', { name: 'K 线标记' })
          .getByText('卖出（已选）', { exact: false })
          .waitFor();
        await chart.getByRole('slider', { name: 'K 线时间' }).press('Home');
        await chart
          .getByRole('list', { name: 'K 线标记' })
          .getByText('买入（已选）', { exact: false })
          .waitFor();
        assert.ok(
          windowRequests.some(
            (query) =>
              query.get('start') === entry &&
              query.get('end') === exit &&
              query.get('padding') === '20',
          ),
        );
        assert.equal(
          await page.locator('html').evaluate((element) => element.scrollWidth),
          viewport.width,
        );
      },
      { search: '?run=43', api },
    );
  }
});

test('factor replay renders the published horizon chart, keeps missing values, and clears an absent report', async () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 320, height: 700 },
  ]) {
    await withOfflinePage(
      viewport,
      '/factors',
      async (page) => {
        const plot = page.getByRole('img', { name: '样本外 Rank IC 衰减' });
        await plot
          .locator('svg path[stroke="#5fd4b3"]')
          .first()
          .waitFor({ state: 'attached' });
        await assertRendered(plot);
        const table = page.getByRole('region', { name: '样本外 IC 衰减表' });
        await table
          .getByText('0.123456789012345678', { exact: true })
          .waitFor();
        assert.equal(
          await table
            .getByRole('row', { name: /20 会话/ })
            .getByText('不可用')
            .count(),
          2,
        );
        assert.equal(
          await page.locator('html').evaluate((element) => element.scrollWidth),
          viewport.width,
        );
        await page
          .getByLabel('因子版本')
          .selectOption('research.synthetic-reversal@1.0.0');
        await page.getByText('该版本暂无评价报告。').waitFor();
        assert.equal(await plot.count(), 0);
      },
      { search: '?research=replay' },
    );
  }
});

test('factor screener filters replay ranks, adds the results to replay watchlist and opens the chart', async () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await withOfflinePage(
      viewport,
      '/factors',
      async (page) => {
        const ranks = page.getByRole('region', { name: '因子横截面排行' });
        await ranks
          .getByText('0.123456789012345678902', { exact: true })
          .waitFor();
        assert.equal(
          await page.locator('html').evaluate((element) => element.scrollWidth),
          viewport.width,
        );
        if (viewport.width < 768) {
          assert.equal(
            await ranks.evaluate(
              (element) => element.scrollWidth > element.clientWidth,
            ),
            true,
          );
        }
        await page.getByRole('checkbox', { name: '排除陈旧行情' }).check();
        await page
          .getByLabel('最小成交额（USD）')
          .fill('500000.000000000000000002');
        assert.equal(await ranks.getByRole('row').count(), 2);
        await page.evaluate(() => {
          localStorage.setItem(
            'fertile.market.preferences.v1',
            JSON.stringify({ saved: ['AAPL.XNAS'] }),
          );
        });
        await page.getByRole('button', { name: '批量加入默认自选' }).click();
        await page.getByText('已同步 1 个标的到默认自选。').waitFor();
        assert.deepEqual(
          await page.evaluate(
            () =>
              JSON.parse(localStorage.getItem('fertile.market.preferences.v1'))
                .saved,
          ),
          ['AAPL.XNAS', 'NVDA.XNAS'],
        );
        await ranks.getByRole('link', { name: /NVDA/ }).click();
        await page.waitForURL(
          (url) =>
            url.pathname === '/dashboard' &&
            url.searchParams.get('instrument') === 'NVDA.XNAS' &&
            url.searchParams.get('market') === 'replay' &&
            url.searchParams.get('research') === 'replay' &&
            url.hash === '#market-chart',
        );
        await page
          .locator('#market-chart canvas')
          .first()
          .waitFor({ state: 'visible' });
      },
      { search: '?research=replay&view=screener' },
    );
  }
});

test('replay chart keeps the keyboard selection when its container narrows', async () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 320, height: 700 },
  ]) {
    await withTerminal(viewport, async (page, _terminal, chart) => {
      await page.mouse.move(1, 1);
      const slider = chart.getByRole('slider', { name: 'K 线时间' });
      await slider.press('Home');
      assert.equal(await slider.inputValue(), '0');
      const date = await slider.getAttribute('aria-valuetext');
      const narrowed = await chart
        .locator('.market-chart-canvas')
        .evaluate(async (host) => {
          const width = host.clientWidth;
          host.style.width = '55%';
          const frame = () =>
            new Promise((resolve) =>
              host.ownerDocument.defaultView.requestAnimationFrame(resolve),
            );
          await frame();
          await frame();
          return host.clientWidth < width;
        });
      assert.ok(narrowed);
      assert.equal(await slider.inputValue(), '0');
      assert.equal(await slider.getAttribute('aria-valuetext'), date);
      await slider.press('End');
      assert.equal(await slider.inputValue(), await slider.getAttribute('max'));
    });
  }
});

test('0DTE shows two synthetic Eastern sessions and inspectable matched OI without network access', async () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 320, height: 844 },
  ]) {
    await withOfflinePage(viewport, '/options/interest', async (page) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const chart = page.getByRole('slider', { name: '按美东时段检查持仓量' });
      await chart.waitFor();
      assert.equal(
        await page.locator('.oi-terminal').getAttribute('data-fixture-seed'),
        'options-terminal-v1:1801',
      );
      await page.getByText('+2.47%', { exact: true }).waitFor();
      assert.match(
        await chart.getAttribute('aria-valuetext'),
        /10:35 ET.*830.*810.*\+20/,
      );
      const plot = await chart.boundingBox();
      assert.ok(plot && plot.width > 150 && plot.height >= 180);
      if (viewport.width > 1100)
        assert.ok(plot.y + plot.height <= viewport.height);
      const title = await page.getByRole('heading', { level: 1 }).boundingBox();
      const menu = await page.locator('.masthead').boundingBox();
      assert.ok(menu && title && title.y >= menu.y + menu.height);
      if (viewport.width < 500) {
        const trigger = await page.locator('.nav-menu-toggle').boundingBox();
        assert.ok(
          trigger && trigger.y + trigger.height <= menu.y + menu.height,
        );
        await page.getByRole('link', { name: '时间轴 ↓' }).click();
      }
      await assertRendered(chart);
      await chart.press('Home');
      assert.match(await chart.getAttribute('aria-valuetext'), /09:30 ET/);
      await page
        .getByRole('button', { name: '同合约差值', exact: true })
        .click();
      assert.equal(await chart.locator('svg g').count(), 1);
      await page.getByRole('button', { name: 'Put', exact: true }).click();
      await page.getByRole('button', { name: '按日排列' }).click();
      await chart.press('End');
      assert.match(
        await chart.getAttribute('aria-valuetext'),
        /620.*572.*\+48/,
      );
      await page.getByText('查看逐时读数', { exact: false }).click();
      await page.getByRole('columnheader', { name: '对比日 Call' }).waitFor();
      await page.getByRole('button', { name: /筛选行权价 314/ }).click();
      const detail = page.getByRole('region', { name: '按合约核对持仓量' });
      assert.equal(await detail.locator('tbody tr').count(), 1);
      assert.equal(
        await detail.locator('tbody td').nth(1).locator('small').textContent(),
        '10:37:00',
      );
      await page
        .getByLabel('到期日', { exact: true })
        .selectOption('2026-11-27');
      await page.getByText('2026-11-27 到期', { exact: true }).waitFor();
      assert.equal(
        await page.getByRole('region', { name: '0DTE 专注面板' }).count(),
        0,
      );
      assert.match(page.url(), /market=replay/);
      await page.getByRole('button', { name: '今日 0DTE' }).click();
      await page.getByRole('region', { name: '0DTE 专注面板' }).waitFor();
      assert.equal(
        await page.locator('html').evaluate((element) => element.scrollWidth),
        viewport.width,
      );
      assert.deepEqual(errors, []);
    });
  }
});

test('option heatmap follows the contract, checks all four books and opens audit in offline replay', async () => {
  for (const width of [1440, 390, 320]) {
    await withOfflinePage(
      { width, height: 900 },
      '/options/heatmap',
      async (page) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        async function fits() {
          assert.ok(
            await page.evaluate(
              () =>
                globalThis.document.documentElement.scrollWidth <=
                globalThis.innerWidth,
            ),
          );
        }
        const grid = page.getByRole('table', { name: '未平仓量热力图' });
        await grid.waitFor();
        assert.equal(await grid.locator('tbody button').count(), 21 * 8);
        const hoverReadout = page.locator('.hm-hover-readout');
        await hoverReadout.waitFor();
        const boxBeforeHover = await hoverReadout.boundingBox();
        await grid.locator('tbody button').nth(2).hover();
        const boxAfterHover = await hoverReadout.boundingBox();
        assert.ok(
          boxBeforeHover &&
            boxAfterHover &&
            Math.abs(boxAfterHover.height - boxBeforeHover.height) <= 1,
        );
        const selected = grid.locator('[aria-pressed=true]');
        await selected.focus();
        await selected.press('ArrowRight');
        await page.keyboard.press('Enter');
        const detail = page.getByLabel('选中合约');
        await detail
          .getByText(/2026-11-20/)
          .first()
          .waitFor();
        const evidence = page.locator('.hm-evidence');
        for (const method of [
          '实时实收',
          '当日顺序',
          '历史严格',
          '历史含同毫秒',
        ]) {
          await evidence.getByText(method, { exact: true }).first().waitFor();
        }
        await fits();
        const nav = page.getByRole('navigation', { name: '期权研究视图' });
        await nav.getByRole('button', { name: '0DTE 专区' }).click();
        await page.getByRole('table', { name: '成交量热力图' }).waitFor();
        await fits();
        await nav.getByRole('button', { name: '异常大单' }).click();
        await page.getByText(/不限到期日与行权价/).waitFor();
        await fits();
        await nav.getByRole('button', { name: '采集核验' }).click();
        await page.getByLabel('每日对账明细').waitFor();
        await page.getByText('右侧覆盖率', { exact: true }).waitFor();
        await fits();
        await page.keyboard.press('Control+k');
        const dialog = page.getByRole('dialog', { name: '搜索行情标的' });
        const input = dialog.getByRole('combobox');
        await input.fill('heatmap DU12345');
        await dialog.getByText(/单个有效标的代码/).waitFor();
        await input.fill('heatmap spxw');
        await dialog
          .getByRole('option', { name: '期权热力图 · SPXW' })
          .waitFor();
        await input.press('Enter');
        await grid.waitFor();
        const search = new URL(page.url()).searchParams;
        assert.equal(search.get('root'), 'SPXW');
        assert.equal(search.get('market'), 'replay');
        assert.equal(search.has('view'), false);
        await fits();
        assert.deepEqual(errors, []);
      },
    );
  }
});

test('minute map preserves a heatmap contract, scrolls to gaps and opens the underlying without a feed', async () => {
  for (const width of [1440, 390, 320]) {
    await withOfflinePage(
      { width, height: 900 },
      '/options/heatmap',
      async (page) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const fits = async () => {
          assert.ok(
            await page.evaluate(
              () =>
                globalThis.document.documentElement.scrollWidth <=
                globalThis.innerWidth,
            ),
          );
        };
        const link = page.getByRole('link', { name: /本合约分钟空洞图/ });
        await link.waitFor();
        const before = new URL(await link.getAttribute('href'), origin)
          .searchParams;
        assert.equal(before.get('symbol'), 'SPXW');
        assert.equal(before.get('detail'), '2026-11-19');
        await link.click();
        const rows = page.getByRole('region', { name: '交易日分钟空洞图' });
        const detail = page.getByRole('complementary', { name: '分钟明细' });
        await rows.waitFor();
        for (const field of ['symbol', 'expiry', 'right', 'strike']) {
          assert.ok(before.get(field));
          assert.equal(
            await page
              .locator('.mc-controls [name=' + field + ']')
              .inputValue(),
            before.get(field),
          );
        }
        await fits();
        assert.ok(
          await rows.locator('.mc-day[aria-pressed=true]').evaluate((el) => {
            const rect = el.getBoundingClientRect(),
              parent = el.parentElement.getBoundingClientRect();
            return rect.top >= parent.top && rect.bottom <= parent.bottom + 1;
          }),
        );
        const time = detail.getByLabel('定位分钟');
        await detail.getByRole('button', { name: /11:26–11:33/ }).click();
        assert.equal(await time.inputValue(), '11:26');
        const cursor = detail.getByRole('slider');
        await cursor.press('Home');
        assert.equal(await time.inputValue(), '09:30');
        await detail.getByText('成交量（张）').waitFor();
        await cursor.press('ArrowRight');
        assert.equal(await time.inputValue(), '09:31');
        await cursor.press('End');
        assert.equal(await time.inputValue(), '15:59');
        await detail.getByText('尚未收完', { exact: true }).waitFor();
        await page.getByRole('link', { name: '查看底层' }).click();
        await rows.waitFor();
        assert.equal(
          await page.getByLabel('标的代码', { exact: true }).inputValue(),
          'SPX',
        );
        assert.equal(new URL(page.url()).searchParams.has('strike'), false);
        if (width === 1440) {
          const strip = rows.locator('.mc-day[aria-pressed=true] .mc-strip');
          await strip.click({ position: { x: 1, y: 3 } });
          assert.equal(await time.inputValue(), '09:30');
          await detail.getByText('收', { exact: true }).waitFor();
          assert.equal(
            await detail.getByText('成交量', { exact: true }).count(),
            0,
          );
        }
        await page.keyboard.press('Control+k');
        const dialog = page.getByRole('dialog', { name: '搜索行情标的' });
        const input = dialog.getByRole('combobox');
        await input.fill('gaps DU12345');
        await dialog.getByText(/单个有效标的代码/).waitFor();
        await input.fill('gaps qqq');
        await dialog.getByRole('option', { name: '分钟覆盖 · QQQ' }).waitFor();
        await input.press('Enter');
        await rows.waitFor();
        assert.equal(new URL(page.url()).searchParams.get('symbol'), 'QQQ');
        assert.equal(new URL(page.url()).searchParams.get('market'), 'replay');
        await fits();
        assert.deepEqual(errors, []);
      },
      { search: '?market=replay&root=SPXW' },
    );
  }
});

test('market radar follows a signed alert to OI and back at desktop and mobile widths', async () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 320, height: 844 },
  ]) {
    await withOfflinePage(viewport, '/market/radar', async (page) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const shell = page.getByRole('region', { name: '市场雷达', exact: true });
      await shell.locator('.rd-expand').first().waitFor();
      assert.equal(
        await shell.getAttribute('data-fixture-seed'),
        'radar-session-2026-11-19',
      );
      const fits = async () =>
        assert.equal(
          await page.locator('html').evaluate((el) => el.scrollWidth),
          viewport.width,
        );
      await fits();
      await shell.getByRole('button', { name: 'SPY', exact: true }).click();
      const detail = shell.locator('.rd-expanded');
      await detail.getByText('20 日均价').waitFor();
      const bounds = await detail.boundingBox();
      assert.ok(
        bounds && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width,
      );
      await shell.getByRole('link', { name: '0DTE', exact: true }).click();
      await shell
        .getByRole('link', { name: 'SPX 2026-11-20 两日 OI' })
        .waitFor();
      await shell
        .getByRole('link', { name: 'SPXW 2026-11-19 两日 OI' })
        .click();
      const oi = shell.getByRole('table', { name: '两日 OI 明细' });
      await oi.waitFor();
      assert.equal(await oi.locator('tbody tr').count(), 25);
      await fits();
      await shell.getByLabel('搜索行权价').fill('6100');
      assert.equal(await oi.locator('tbody tr').count(), 2);
      const tabs = shell.getByRole('navigation', { name: '市场雷达视图' });
      await tabs.getByRole('link', { name: '期权大单' }).click();
      const ledger = shell.getByRole('region', { name: '大单成交明细' });
      await ledger.waitFor();
      await fits();
      assert.equal(await ledger.locator('tbody tr').count(), 100);
      assert.equal(
        await ledger.evaluate((el) => el.scrollWidth),
        await ledger.evaluate((el) => el.clientWidth),
      );
      const first = ledger.locator('tbody tr').first();
      await assertRendered(first);
      await first.locator('button').click();
      await ledger.getByText(/假设做市商为对侧/).waitFor();
      if (viewport.width < 500)
        await shell.locator('.rd-filter-drawer summary').click();
      await shell
        .getByRole('combobox', { name: '类型', exact: true })
        .selectOption('cluster');
      await shell.getByLabel('最低权利金 · USD').fill('230000');
      await shell.getByText('筛选大单', { exact: true }).click();
      await shell.getByText('第 1 页 · 1 条').waitFor();
      assert.match(await ledger.innerText(), /255,750/);
      await ledger
        .getByRole('link', { name: 'SPXW 2026-11-19 两日 OI' })
        .click();
      await oi.waitFor();
      assert.match(page.url(), /session_date=2026-11-19/);
      await page.goBack();
      await shell.getByText('第 1 页 · 1 条').waitFor();
      assert.match(page.url(), /min_premium=230000/);
      await tabs.getByRole('link', { name: '信号与调度' }).click();
      await shell.getByRole('table', { name: '实时发出记录' }).waitFor();
      await fits();
      await tabs.getByRole('link', { name: '盘后复盘' }).click();
      await shell.getByRole('button', { name: '仅漏报' }).click();
      const missed = shell.getByRole('table', { name: '复盘信号明细' });
      assert.equal(await missed.locator('tbody tr').count(), 1);
      assert.match(await missed.innerText(), /FAR/);
      await fits();
      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog', { name: '搜索行情标的' });
      const input = dialog.getByRole('combobox');
      await input.fill('radar DU12345');
      await dialog.getByText(/单个有效标的代码/).waitFor();
      await input.fill('radar spy');
      await dialog.getByRole('option', { name: '市场雷达 · SPY' }).waitFor();
      await input.press('Enter');
      await shell.getByRole('button', { name: 'SPY', exact: true }).waitFor();
      assert.match(page.url(), /symbol=SPY/);
      assert.equal(await shell.locator('.rd-expand').count(), 1);
      await fits();
      assert.match(page.url(), /market=replay/);
      assert.deepEqual(errors, []);
    });
  }
});

test('market scanner keeps ranks, coverage, board status and short moves legible without a feed', async () => {
  for (const width of [1440, 390, 320]) {
    await withOfflinePage(
      { width, height: 900 },
      '/market/radar',
      async (page) => {
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        const radar = page.getByRole('region', {
          name: '市场雷达',
          exact: true,
        });
        await radar
          .getByRole('link', { name: '市场扫描', exact: true })
          .click();
        const list = radar.getByRole('region', { name: '扫描结果与实时覆盖' });
        const boards = radar.getByRole('navigation', { name: '扫描榜单' });
        const focus = radar.getByRole('navigation', { name: '扫描方向' });
        const choose = radar.getByRole('combobox', { name: '快速选择榜单' });
        const fits = async () =>
          assert.equal(
            await page.locator('html').evaluate((el) => el.scrollWidth),
            width,
          );
        await list.waitFor();
        assert.equal(await boards.locator('a').count(), 10);
        await fits();
        await list.getByText('历史停查', { exact: true }).waitFor();
        if (width < 500) await choose.selectOption('TOP_PERC_GAIN');
        else await boards.getByRole('link', { name: /^当日涨幅/ }).click();
        // NVDA is present in both tables. Wait for the destination board
        // and its page, so the following assertions cannot read the old pool.
        await radar.getByText('当日涨幅 · 接收中', { exact: true }).waitFor();
        await radar.getByText('1–25 / 38', { exact: true }).waitFor();
        await list.getByText('NVDA', { exact: false }).first().waitFor();
        assert.match(page.url(), /board=TOP_PERC_GAIN/);
        const first = list.locator('tbody tr').first();
        assert.match(await first.innerText(), /NVDA/);
        assert.match(await first.innerText(), /上批 #2/);
        assert.match(await first.innerText(), /\+1\.278009%/);
        await radar.getByRole('link', { name: '下一页', exact: true }).click();
        await radar.getByText('26–38 / 38').waitFor();
        assert.match(await first.innerText(), /#26/);
        await focus.getByRole('link', { name: /^3 分急涨/ }).click();
        await list.getByRole('button', { name: 'NVDA' }).click();
        await radar
          .locator('.rd-hit-detail')
          .getByText(/当前命中/)
          .waitFor();
        assert.equal(await radar.locator('.rd-hit-detail li').count(), 5);
        assert.equal(
          await list.evaluate((el) => el.scrollWidth),
          await list.evaluate((el) => el.clientWidth),
        );
        assert.match(page.url(), /focus=rapid_up/);
        assert.doesNotMatch(page.url(), /offset=/);
        await fits();
        await radar.getByRole('link', { name: '候补', exact: true }).click();
        await radar.getByText(/候补没有实时行情线/).waitFor();
        await radar.getByRole('link', { name: '切换到实时 ›' }).click();
        await list.waitFor();
        if (width < 500) await choose.selectOption('TOP_OPT_IMP_VOLAT_GAIN');
        else
          await boards.getByRole('link', { name: /^隐含波动率上升/ }).click();
        await radar
          .getByText('隐含波动率上升 · 目录不支持', { exact: true })
          .waitFor();
        assert.equal(await list.count(), 0);
        await radar.getByText('备选扫描方向与配置').click();
        await radar
          .getByText('HIGH_OPT_VOLUME_PUT_CALL_RATIO', { exact: true })
          .waitFor();
        await fits();
        assert.deepEqual(errors, []);
      },
    );
  }
});

for (const width of [320, 1440]) {
  test(
    'read-only account dashboard keeps the selected wallet, history and journal usable at ' +
      width +
      'px',
    async () => {
      await withOfflinePage(
        { width, height: 860 },
        '/portfolio',
        async (page) => {
          const main = page.getByRole('region', {
            name: '账户与组合',
            exact: true,
          });
          await main.getByText('合成回放 · 示例数据').waitFor();
          assert.equal(
            await main.getAttribute('data-fixture-seed'),
            'account-dashboard-synthetic-v1',
          );
          const checkWidth = async () =>
            assert.equal(
              await page.locator('html').evaluate((el) => el.scrollWidth),
              width,
            );
          await checkWidth();
          const graph = main.getByRole('region', { name: '权益与回撤' });
          await graph
            .getByRole('button', { name: '回撤', exact: true })
            .click();
          await graph.locator('svg').first().waitFor();
          const slider = graph.getByRole('slider');
          await slider.press('Home');
          assert.match(
            await slider.getAttribute('aria-valuetext'),
            /2026-11-01/,
          );
          await main
            .getByRole('button', { name: /2026-11-02 \+38 USD/ })
            .click();
          const journal = main.getByRole('region', { name: '成交与资金明细' });
          await journal
            .getByRole('button', { name: 'ALPHA.XNYS' })
            .press('Enter');
          await journal.getByText('+38 USD').waitFor();
          await checkWidth();
          if (width === 320) {
            for (const name of ['账户对比', '平仓盈亏表', '持仓与账本']) {
              assert.ok(
                await main
                  .getByRole('region', { name, exact: true })
                  .evaluate((el) => el.scrollWidth > el.clientWidth),
              );
            }
          }
          await main.getByRole('button', { name: /trial-old/ }).click();
          await main
            .getByRole('alert')
            .getByText(/已从总额中排除/)
            .waitFor();
          await main
            .getByLabel('平台', { exact: true })
            .selectOption({ label: 'Hyperliquid' });
          await main.getByRole('heading', { name: 'perp-wallet' }).waitFor();
          await checkWidth();
        },
        { search: '?portfolio=replay&view=accounts' },
      );
    },
  );
}

test('minute coverage switches to an isolated MINI ledger on small and large screens', async () => {
  for (const width of [320, 1440]) {
    await withOfflinePage(
      { width, height: 900 },
      '/market/coverage',
      async (page) => {
        const product = page.getByLabel('底层来源');
        await product.selectOption('mini');
        await page.getByRole('button', { name: '查询覆盖' }).click();
        await page.getByText(/成交量仅含覆盖场所的观测量/).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('product'), 'mini');
        assert.equal(await product.inputValue(), 'mini');
        assert.ok(
          await page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.innerWidth,
          ),
        );
      },
    );
  }
});

test('dated futures keep the previous evening and midnight distinct across radar and minute coverage', async () => {
  for (const width of [320, 1440]) {
    await withOfflinePage(
      { width, height: 900 },
      '/market/coverage',
      async (page) => {
        const detail = page.getByRole('complementary', { name: '分钟明细' });
        const time = detail.getByLabel('定位分钟');
        const slider = detail.getByRole('slider');
        await slider.press('Home');
        assert.equal(await time.inputValue(), '18:00');
        await detail.getByText(/纽约日期 2026-11-15/).waitFor();
        await time.fill('23:59');
        assert.equal(await slider.inputValue(), '359');
        await slider.press('ArrowRight');
        assert.equal(await time.inputValue(), '00:00');
        await detail.getByText(/纽约日期 2026-11-16/).waitFor();
        await slider.press('End');
        assert.equal(await time.inputValue(), '16:59');
        assert.equal(
          await page
            .locator('.mc-header')
            .getByRole('link', { name: /期权热力图/ })
            .count(),
          0,
        );
        assert.ok(
          await page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.innerWidth,
          ),
        );
        await page.keyboard.press('Control+k');
        const dialog = page.getByRole('dialog', { name: '搜索行情标的' });
        const input = dialog.getByRole('combobox');
        await input.fill('gaps 6E-20260229');
        await dialog.getByText(/单个有效标的代码/).waitFor();
        await input.fill('radar 6e-20261218');
        await input.press('Enter');
        const link = page.getByRole('link', { name: '分钟覆盖 ↗' });
        await link.waitFor();
        assert.equal(
          new URL(page.url()).searchParams.get('symbol'),
          '6E-20261218',
        );
        await link.click();
        await detail.waitFor();
        assert.equal(
          new URL(page.url()).searchParams.get('symbol'),
          '6E-20261218',
        );
        assert.equal(await time.getAttribute('max'), '16:59');
      },
      {
        search:
          '?market=replay&symbol=6E-20261218&start=2026-11-16&end=2026-11-16',
      },
    );
  }
});

function syntheticOverlayPage() {
  const factor = {
    kind: 'factor_definition',
    id: 'alpha/synthetic',
    version: '1.0.0',
    digest: 'sha256:' + '5'.repeat(64),
  };
  const search =
    '?' +
    new URLSearchParams(
      Object.entries(factor).map(([k, v]) => ['ref_' + k, v]),
    );
  const lineage_digest = 'sha256:' + '8'.repeat(64);
  const item = {
    envelope: {
      schema_version: 'object-ref.v1',
      object_ref: factor,
      category: 'factors',
      canonical_uri:
        'fertile://factor_definition/alpha/synthetic@1.0.0#' + factor.digest,
      source: 'synthetic.catalog',
      created_at_ns: 1764374400000000000,
      as_of_ns: 1764370000000000000,
      quality_status: 'verified',
      review_state: 'out_of_sample_validation',
      visibility_partition: 'dev',
      instruments: ['SPXW'],
      topics: [],
      license: {
        license_id: 'synthetic',
        derive_allowed: true,
        display_allowed: true,
        cross_device: false,
        hosted_colab: false,
        revoked: false,
      },
    },
    dependencies: [],
    outputs: [],
    consumers: [],
    legacy_aliases: [],
    metadata: { title: '合成期权观测' },
  };
  return {
    search,
    api: new Map([
      [
        '/api/v1/me/capabilities',
        {
          json: {
            subject: 'admin',
            products: ['strategy_research', 'restricted_market_data'],
          },
        },
      ],
      ['/api/v1/factors', { json: { items: [], next_cursor: null } }],
      [
        '/api/v1/research/catalog',
        {
          json: {
            schema_version: 'object-catalog.v1',
            active_release_id: 'synthetic-1',
            manifest_digest: 'sha256:' + 'a'.repeat(64),
            lineage_digest,
            total: 1,
            next_cursor: null,
            items: [item],
          },
        },
      ],
      [
        '/api/v1/research/lineage',
        {
          json: {
            schema_version: 'lineage-index.v1',
            lineage_digest,
            root: item,
            forward_dependencies: [],
            reverse_consumers: [],
            edges: [],
            total_edges: 0,
            integrity: {
              dangling_refs_count: 0,
              has_cycles: false,
              holdout_leak_detected: false,
              license_tainted: false,
            },
          },
        },
      ],
      ['/api/v1/market/radar/option-overlay', { json: syntheticSeries() }],
    ]),
  };
}

test('PIT option series show exact weekly points and clear the index on an adjusted root', async () => {
  for (const width of [1280, 320]) {
    const offline = syntheticOverlayPage();
    const endpoint = '/api/v1/market/radar/option-overlay';
    await withOfflinePage(
      { width, height: 880 },
      '/factors',
      async (page) => {
        const panel = page.getByRole('region', { name: '点时 K 线与期权叠加' });
        const root = panel.getByLabel('期权交易根');
        const load = panel.getByRole('button', {
          name: '加载 K 线与点时期权叠加',
        });
        await root.fill('spxw');
        await panel.getByLabel('交易日', { exact: true }).fill('2025-11-28');
        await panel.getByLabel(/最后已收分钟/).uncheck();
        await panel.getByLabel('纽约分钟起点').fill('575');
        const request = page.waitForRequest((url) =>
          url.url().includes(endpoint),
        );
        await load.click();
        const params = new URL((await request).url()).searchParams;
        assert.deepEqual(
          ['listing_root', 'underlying_id', 'asset_class', 'minute'].map((k) =>
            params.get(k),
          ),
          ['SPXW', 'SPX', 'index', '575'],
        );
        await panel.getByText(/IBKR 指数/).waitFor();
        const term = panel.getByRole('img', { name: /期限结构/ });
        const smile = panel.getByRole('img', { name: /行权价与隐含波动率/ });
        await assertRendered(term);
        await assertRendered(smile);
        const ivLabel = panel.locator('.series-iv span').first();
        assert.ok(
          (await ivLabel.evaluate((el) =>
            parseFloat(
              el.ownerDocument.defaultView.getComputedStyle(el).fontSize,
            ),
          )) >= 12,
        );
        for (const marker of await term.locator('g').all()) {
          assert.ok(
            await marker.evaluate((el) => {
              const dot = el.getBoundingClientRect();
              const grid = el.ownerSVGElement.getBoundingClientRect();
              return (
                dot.width >= 7 &&
                dot.height >= 7 &&
                dot.left >= grid.left &&
                dot.right <= grid.right &&
                dot.top >= grid.top &&
                dot.bottom <= grid.bottom
              );
            }),
          );
        }
        assert.equal(await term.locator('g').count(), 2);
        assert.equal(await smile.locator('circle').count(), 1);
        await panel.getByLabel('观察到期日').selectOption('2026-01-16');
        await panel.getByText(/查看原始曲面点/).click();
        const table = panel.getByRole('region', { name: '曲面原始观测点' });
        await table
          .getByRole('row', { name: /微笑.*SPXW:2026-01-16:410000:P/ })
          .waitFor();
        assert.equal(await smile.locator('circle').count(), 0);
        assert.equal(await smile.locator('path').count(), 1);
        assert.equal(
          await table.evaluate((el) => el.scrollWidth),
          await table.evaluate((el) => el.clientWidth),
        );
        assert.equal(
          await page.locator('html').evaluate((el) => el.scrollWidth),
          width,
        );
        offline.api.set(endpoint, { json: syntheticSeries('QQQ1') });
        await root.fill('QQQ1');
        await term.waitFor({ state: 'detached' });
        assert.equal(await smile.count(), 0);
        await load.click();
        await panel.getByText(/无法选取平值合约/).waitFor();
        await assertRendered(smile);
        assert.equal(await term.count(), 0);
        assert.doesNotMatch(await panel.innerText(), /SPXW|IBKR 指数/);
        assert.equal(
          await page.locator('html').evaluate((el) => el.scrollWidth),
          width,
        );
      },
      offline,
    );
  }
});

test('PIT keeps all 8192 native quotes through local view, expiry and viewport changes', async () => {
  const offline = syntheticOverlayPage();
  const endpoint = '/api/v1/market/radar/option-overlay';
  const sample = denseSeries();
  offline.api.set(endpoint, { json: sample });
  await withOfflinePage(
    { width: 3840, height: 2160 },
    '/factors',
    async (page) => {
      const requests = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.pathname === endpoint) requests.push(url);
      });
      const panel = page.getByRole('region', { name: '点时 K 线与期权叠加' });
      const load = panel.getByRole('button', {
        name: '加载 K 线与点时期权叠加',
      });
      await panel.getByLabel('期权交易根').fill(sample.listing_root);
      await panel
        .getByLabel('交易日', { exact: true })
        .fill(sample.session_date);
      await panel.getByLabel(/最后已收分钟/).uncheck();
      await panel.getByLabel('纽约分钟起点').fill(String(sample.bar_minute));
      assert.equal(requests.length, 0);
      await load.press('Enter');
      const surface = panel.getByRole('region', { name: '点时隐含波动率' });
      const mode = (name) =>
        surface.getByRole('button', { name, exact: true }).press('Enter');
      const terms = surface.locator('[data-series="term"]');
      const smile = surface.locator('[data-series="smile"]');
      await terms.waitFor();
      assert.equal(await terms.locator('svg g').count(), 128);
      assert.equal(await smile.locator('svg g').count(), 64);
      assert.equal(await surface.getByRole('combobox').count(), 1);
      assert.equal(
        await surface.getByRole('combobox').locator('option').count(),
        128,
      );
      await mode('期限结构');
      await mode('末页');
      await surface
        .getByRole('region', { name: '期限结构读数' })
        .getByText('TEST:2026-05-09:100001:C', { exact: true })
        .waitFor();
      assert.equal(await smile.count(), 0);
      await mode('波动率微笑');
      await surface.getByLabel('观察到期日').selectOption('2026-05-09');
      assert.equal(await terms.count(), 0);
      assert.equal(await smile.locator('circle').count(), 32);
      assert.equal(await smile.locator('path').count(), 32);
      const readings = surface.getByRole('region', { name: '波动率微笑读数' });
      await readings
        .getByText('TEST:2026-05-09:100032:P', { exact: true })
        .waitFor();
      await readings
        .getByText('0.00000000000000000000000000000128', { exact: true })
        .waitFor();
      await page.setViewportSize({ width: 375, height: 854 });
      await surface
        .locator('[data-series="smile"][data-viewport-tier="compact"]')
        .waitFor();
      assert.equal(
        await page.locator('html').evaluate((el) => el.scrollWidth),
        375,
      );
      await readings.press('ArrowRight');
      await page.waitForFunction(
        () => globalThis.document.activeElement?.scrollLeft > 0,
      );
      await mode('全部观测');
      assert.equal(
        await surface.getByLabel('观察到期日').inputValue(),
        '2026-05-09',
      );
      assert.equal(
        await page.locator('html').evaluate((el) => el.scrollWidth),
        375,
      );
      assert.equal(requests.length, 1);
      assert.equal(requests[0].searchParams.get('minute'), '580');
      assert.equal(requests[0].searchParams.get('listing_root'), 'TEST');
      assert.deepEqual(
        await page.evaluate(() => [
          globalThis.localStorage.length,
          globalThis.sessionStorage.length,
        ]),
        [0, 0],
      );
    },
    offline,
  );
});

test('MBP 16" Retina XDR and 4K HiDPI tiers align chrome, expand workspace columns, scale 4K text, and respect reduced motion', async () => {
  const cases = [
    {
      name: 'MBP 16" default 2x',
      viewport: { width: 1728, height: 1117 },
      deviceScaleFactor: 2,
      expectedDpr: 'high',
      expectedCols: 3,
      expectedMinFont: 16,
    },
    {
      name: 'MBP 16" more space 2x',
      viewport: { width: 2056, height: 1329 },
      deviceScaleFactor: 2,
      expectedDpr: 'high',
      expectedCols: 3,
      expectedMinFont: 16,
    },
    {
      name: '4K 150% scaled 1.5x',
      viewport: { width: 2560, height: 1440 },
      deviceScaleFactor: 1.5,
      expectedDpr: 'scaled',
      expectedCols: 4,
      expectedMinFont: 16,
    },
    {
      name: '4K native 100% 1x',
      viewport: { width: 3840, height: 2160 },
      deviceScaleFactor: 1,
      expectedDpr: 'standard',
      expectedCols: 4,
      expectedMinFont: 18,
    },
  ];

  for (const c of cases) {
    await withOfflinePage(
      c.viewport,
      '/workspace',
      async (page) => {
        await page.locator('.market-workspace-layout').waitFor();
        const geom = await page.evaluate(() => {
          const doc = globalThis.document;
          const masthead = doc.querySelector('.masthead-inner');
          const strip = doc.querySelector('.system-strip');
          const workspace = doc.querySelector('.workspace');
          const header = doc.querySelector('header.masthead');
          const layout = doc.querySelector('.market-workspace-layout');
          const cols = layout
            ? globalThis
                .getComputedStyle(layout)
                .gridTemplateColumns.trim()
                .split(/\s+/)
                .filter(Boolean).length
            : 0;
          const mBox = masthead?.getBoundingClientRect();
          const sBox = strip?.getBoundingClientRect();
          const wBox = workspace?.getBoundingClientRect();
          return {
            overflow: doc.documentElement.scrollWidth - globalThis.innerWidth,
            headerHeight: header?.getBoundingClientRect().height ?? 0,
            dprTier: workspace?.getAttribute('data-dpr-tier'),
            viewportTier: workspace?.getAttribute('data-viewport-tier'),
            wideLayout: [
              masthead?.hasAttribute('data-wide-layout'),
              strip?.hasAttribute('data-wide-layout'),
              workspace?.hasAttribute('data-wide-layout'),
            ],
            mastheadLeftDelta:
              mBox && wBox ? Math.abs(mBox.left - wBox.left) : 999,
            mastheadWidthDelta:
              mBox && wBox ? Math.abs(mBox.width - wBox.width) : 999,
            stripWidthDelta:
              sBox && wBox ? Math.abs(sBox.width - wBox.width) : 999,
            workspaceWidth: Math.round(wBox?.width ?? 0),
            cols,
            rootFontSize: parseFloat(
              globalThis.getComputedStyle(doc.documentElement).fontSize,
            ),
          };
        });
        assert.ok(
          geom.overflow <= 1,
          `${c.name}: horizontal overflow ${geom.overflow}`,
        );
        assert.ok(
          geom.headerHeight <= 56.5,
          `${c.name}: header height ${geom.headerHeight}`,
        );
        assert.equal(geom.dprTier, c.expectedDpr, `${c.name}: dpr tier`);
        assert.deepEqual(
          geom.wideLayout,
          [true, true, true],
          `${c.name}: wide layout flags`,
        );
        assert.ok(
          geom.mastheadLeftDelta <= 1.5 &&
            geom.mastheadWidthDelta <= 1.5 &&
            geom.stripWidthDelta <= 1.5,
          `${c.name}: chrome alignment deltas ${JSON.stringify(geom)}`,
        );
        assert.equal(geom.cols, c.expectedCols, `${c.name}: workspace columns`);
        assert.ok(
          geom.rootFontSize >= c.expectedMinFont,
          `${c.name}: rootFontSize ${geom.rootFontSize}`,
        );
      },
      {
        search: '?market=replay',
        deviceScaleFactor: c.deviceScaleFactor,
      },
    );
  }

  await withOfflinePage(
    { width: 1728, height: 1117 },
    '/dashboard',
    async (page) => {
      await page.locator('.workspace').waitFor();
      const motion = await page.evaluate(() => {
        const btn = globalThis.document.querySelector('button');
        const cs = btn ? globalThis.getComputedStyle(btn) : null;
        return {
          transitionDuration: cs?.transitionDuration ?? '0s',
          animationName: cs?.animationName ?? 'none',
        };
      });
      assert.equal(motion.animationName, 'none');
      assert.equal(motion.transitionDuration, '0s');
    },
    {
      search: '?market=replay',
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    },
  );

  await withOfflinePage(
    { width: 1728, height: 1117 },
    '/calendar',
    async (page) => {
      await page.locator('.workspace').waitFor();
      const aligned = await page.evaluate(() => {
        const doc = globalThis.document;
        const m = doc.querySelector('.masthead-inner')?.getBoundingClientRect();
        const s = doc.querySelector('.system-strip')?.getBoundingClientRect();
        const w = doc.querySelector('.workspace')?.getBoundingClientRect();
        return {
          wide: [
            doc
              .querySelector('.masthead-inner')
              ?.hasAttribute('data-wide-layout'),
            doc
              .querySelector('.system-strip')
              ?.hasAttribute('data-wide-layout'),
            doc.querySelector('.workspace')?.hasAttribute('data-wide-layout'),
          ],
          delta:
            m && s && w
              ? Math.max(
                  Math.abs(m.left - w.left),
                  Math.abs(m.width - w.width),
                  Math.abs(s.width - w.width),
                )
              : 999,
        };
      });
      assert.deepEqual(aligned.wide, [true, true, true]);
      assert.ok(
        aligned.delta <= 1.5,
        `calendar chrome alignment ${aligned.delta}`,
      );
      assert.ok(
        (await page.locator('.calendar-date-divider').count()) >= 1,
        'calendar renders UTC date group dividers',
      );
    },
    { search: '?calendar=replay', deviceScaleFactor: 2 },
  );
});
