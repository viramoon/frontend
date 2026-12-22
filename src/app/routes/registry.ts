const groupLabels = {
  market: '行情交易',
  research: '量化研究',
  operations: '系统运维',
} as const;

type Navigation = {
  label: string;
  group: keyof typeof groupLabels;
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
    navigation: { label: '仪表盘', group: 'market' },
    systemStatus: true,
  },
  trading: {
    path: '/trading',
    navigation: { label: '交易', group: 'market' },
  },
  workspace: {
    path: '/workspace',
    navigation: { label: '多面板', group: 'market' },
  },
  portfolio: {
    path: '/portfolio',
    navigation: { label: '账户与组合', group: 'market', end: true },
  },
  radar: { path: '/market/radar' },
  coverage: { path: '/market/coverage' },
  optionHeatmap: { path: '/options/heatmap' },
  optionInterest: { path: '/options/interest' },
  optionFlow: {
    path: '/options/flow',
    navigation: { label: '期权流水', group: 'market' },
  },
  optionExposure: {
    path: '/options/exposure',
    navigation: { label: '期权敞口', group: 'market' },
  },
  portfolioRisk: {
    path: '/portfolio/risk',
    navigation: { label: '组合风险', group: 'market' },
  },
  strategies: {
    path: '/strategies',
    navigation: { label: '策略', group: 'research' },
  },
  strategyDetail: { path: '/strategies/:id' },
  factors: {
    path: '/factors',
    navigation: { label: '因子', group: 'research' },
  },
  backtests: {
    path: '/backtests',
    navigation: { label: '回测', group: 'research' },
  },
  reviewJournal: {
    path: '/review-journal',
    navigation: { label: '复盘日志', group: 'research' },
  },
  researchLibrary: {
    path: '/research-library',
    navigation: { label: '研究与战绩', group: 'research' },
  },
  alerts: {
    path: '/alerts',
    navigation: { label: '事件', group: 'operations' },
  },
  calendar: {
    path: '/calendar',
    navigation: { label: '事件日历', group: 'operations' },
  },
  integrations: {
    path: '/settings/integrations',
    navigation: { label: '接口设置', group: 'operations' },
  },
  notifications: {
    path: '/settings/notifications',
    navigation: { label: '通知设置', group: 'operations' },
  },
  system: {
    path: '/system',
    navigation: { label: '系统', group: 'operations' },
    systemStatus: true,
  },
  blog: {
    path: '/blog',
    navigation: { label: '博客', group: 'operations' },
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

export const navigationGroups = Object.entries(groupLabels).map(
  ([id, label]) => ({
    id,
    label,
    links: navigation.filter(({ group }) => group === id),
  }),
);

export function terminalHref(path: string, search: string) {
  const current = new URLSearchParams(search);
  const replay = new URLSearchParams();
  for (const key of ['market', 'research', 'calendar']) {
    if (current.get(key) === 'replay') replay.set(key, 'replay');
  }
  return replay.size ? `${path}?${replay}` : path;
}

export function showsSystemStatus(pathname: string) {
  const path = pathname.replace(/\/$/, '').toLowerCase();
  return Object.values(routeRegistry).some(
    (route: RouteRegistration) => route.systemStatus && route.path === path,
  );
}
