// 四域三级渐进导航：L1 业务域 → L2 分栏（核心工作台 / 深度专题）→ L3 页内子工作台。
const groupLabels = {
  situation: '态势与看盘',
  risk: '期权与组合风控',
  research: '量化研究与回测',
  operations: '数据链路与运维',
} as const;

const columnLabels = {
  situation: { core: '核心工作台', deep: '深度扫描' },
  risk: { core: '核心工作台', deep: '矩阵与持仓对比' },
  research: { core: '核心工作台', deep: '资料与复盘' },
  operations: { core: '运行态势', deep: '设置与公开' },
} as const satisfies Record<
  keyof typeof groupLabels,
  Record<'core' | 'deep', string>
>;

type Navigation = {
  label: string;
  hint: string;
  group: keyof typeof groupLabels;
  column: 'core' | 'deep';
  end?: true;
};

type RouteRegistration = {
  path: string;
  navigation?: Navigation;
  systemStatus?: true;
};

export const routeRegistry = {
  home: { path: '/' },
  dashboard: {
    path: '/dashboard',
    navigation: {
      label: '仪表盘',
      hint: '首屏态势 · 主 K 线',
      group: 'situation',
      column: 'core',
    },
    systemStatus: true,
  },
  trading: {
    path: '/trading',
    navigation: {
      label: '交易',
      hint: '盯盘 · 盘口与逐笔',
      group: 'situation',
      column: 'core',
    },
  },
  workspace: {
    path: '/workspace',
    navigation: {
      label: '多面板',
      hint: '图表、盘口与期权并排',
      group: 'situation',
      column: 'core',
    },
  },
  radar: {
    path: '/market/radar',
    navigation: {
      label: '市场雷达',
      hint: '盘前候选 · 异动 · OI',
      group: 'situation',
      column: 'deep',
    },
  },
  coverage: {
    path: '/market/coverage',
    navigation: {
      label: '分钟覆盖',
      hint: '分钟空洞图 · 缺口段',
      group: 'situation',
      column: 'deep',
    },
  },
  optionFlow: {
    path: '/options/flow',
    navigation: {
      label: '期权流水',
      hint: '观察 · 核验 · 实时续传',
      group: 'risk',
      column: 'core',
    },
  },
  optionExposure: {
    path: '/options/exposure',
    navigation: {
      label: '期权敞口',
      hint: 'GEX · 0DTE · 情景',
      group: 'risk',
      column: 'core',
    },
  },
  portfolio: {
    path: '/portfolio',
    navigation: {
      label: '账户与组合',
      hint: '账本 · 虚拟子账户',
      group: 'risk',
      column: 'core',
      end: true,
    },
  },
  portfolioRisk: {
    path: '/portfolio/risk',
    navigation: {
      label: '组合风险',
      hint: '希腊值 · 事前风控',
      group: 'risk',
      column: 'core',
    },
  },
  optionHeatmap: {
    path: '/options/heatmap',
    navigation: {
      label: '期权热力图',
      hint: '行权价 × 到期矩阵',
      group: 'risk',
      column: 'deep',
    },
  },
  optionInterest: {
    path: '/options/interest',
    navigation: {
      label: '0DTE 持仓量',
      hint: '两观察日持仓对比',
      group: 'risk',
      column: 'deep',
    },
  },
  strategies: {
    path: '/strategies',
    navigation: {
      label: '策略',
      hint: '日线 · 研究计划 · Paper',
      group: 'research',
      column: 'core',
    },
  },
  strategyDetail: { path: '/strategies/:id' },
  factors: {
    path: '/factors',
    navigation: {
      label: '因子',
      hint: '定义审核 · 横截面排行',
      group: 'research',
      column: 'core',
    },
  },
  backtests: {
    path: '/backtests',
    navigation: {
      label: '回测',
      hint: '配置策略 · 均线演示',
      group: 'research',
      column: 'core',
    },
  },
  researchLibrary: {
    path: '/research-library',
    navigation: {
      label: '研究与战绩',
      hint: '资料原文 · 战绩核验',
      group: 'research',
      column: 'deep',
    },
  },
  reviewJournal: {
    path: '/review-journal',
    navigation: {
      label: '复盘日志',
      hint: '本机复盘 · Run 引用',
      group: 'research',
      column: 'deep',
    },
  },
  system: {
    path: '/system',
    navigation: {
      label: '系统',
      hint: '服务、水位与恢复',
      group: 'operations',
      column: 'core',
    },
    systemStatus: true,
  },
  alerts: {
    path: '/alerts',
    navigation: {
      label: '事件',
      hint: '业务与运维告警',
      group: 'operations',
      column: 'core',
    },
  },
  calendar: {
    path: '/calendar',
    navigation: {
      label: '事件日历',
      hint: '规则日历 · 外部候选',
      group: 'operations',
      column: 'core',
    },
  },
  integrations: {
    path: '/settings/integrations',
    navigation: {
      label: '接口设置',
      hint: '接口版本 · 生产机',
      group: 'operations',
      column: 'deep',
    },
  },
  notifications: {
    path: '/settings/notifications',
    navigation: {
      label: '通知设置',
      hint: '规则 · 静默 · 投递',
      group: 'operations',
      column: 'deep',
    },
  },
  blog: {
    path: '/blog',
    navigation: {
      label: '博客',
      hint: '公开文章',
      group: 'operations',
      column: 'deep',
    },
  },
  blogPost: { path: '/blog/:slug' },
  unknown: { path: '*' },
} as const satisfies Record<string, RouteRegistration>;

export type RouteId = keyof typeof routeRegistry;
export const routeIds: readonly RouteId[] = Object.keys(
  routeRegistry,
) as RouteId[];

type NavigationEntry = Navigation & { path: string };

const navigation: readonly NavigationEntry[] = Object.values(
  routeRegistry,
).flatMap((route: RouteRegistration) =>
  route.navigation ? [{ path: route.path, ...route.navigation }] : [],
);

export const navigationGroups = (
  Object.keys(groupLabels) as (keyof typeof groupLabels)[]
).map((id) => {
  const links = navigation.filter(({ group }) => group === id);
  return {
    id,
    label: groupLabels[id],
    // Core workbenches precede the deeper topics in both the panel and the drawer.
    links: [
      ...links.filter(({ column }) => column === 'core'),
      ...links.filter(({ column }) => column === 'deep'),
    ],
    columns: (['core', 'deep'] as const).map((column) => ({
      id: column,
      label: columnLabels[id][column],
      links: links.filter((link) => link.column === column),
    })),
  };
});

/** Domain label for the page-level context bar, if the path is registered. */
export function navigationDomain(pathname: string) {
  const path = pathname.replace(/\/$/, '').toLowerCase();
  const normalized = path.startsWith(routeRegistry.strategies.path + '/')
    ? routeRegistry.strategies.path
    : path;
  const entry = navigation.find((link) => link.path === normalized);
  return entry
    ? { domain: groupLabels[entry.group], label: entry.label }
    : undefined;
}

export const replayParameters = [
  'market',
  'research',
  'calendar',
  'portfolio',
] as const;

export function terminalHref(path: string, search: string) {
  const current = new URLSearchParams(search);
  const [pathname, query] = path.split('?', 2);
  const replay = new URLSearchParams(query);
  for (const key of replayParameters) {
    if (current.get(key) === 'replay') replay.set(key, 'replay');
  }
  return replay.size ? `${pathname}?${replay}` : path;
}

export function showsSystemStatus(pathname: string) {
  const path = pathname.replace(/\/$/, '').toLowerCase();
  return Object.values(routeRegistry).some(
    (route: RouteRegistration) => route.systemStatus && route.path === path,
  );
}
