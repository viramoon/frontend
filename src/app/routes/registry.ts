type Navigation = {
  label: string;
  group: 'market' | 'research' | 'operations';
  replay?: 'market' | 'research';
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
    navigation: { label: '仪表盘', group: 'market', replay: 'market' },
    systemStatus: true,
  },
  trading: {
    path: '/trading',
    navigation: { label: '交易', group: 'market', replay: 'market' },
  },
  optionFlow: {
    path: '/options/flow',
    navigation: { label: '期权流水', group: 'market', replay: 'market' },
  },
  optionExposure: {
    path: '/options/exposure',
    navigation: { label: '期权敞口', group: 'market', replay: 'market' },
  },
  strategies: {
    path: '/strategies',
    navigation: { label: '策略', group: 'research', replay: 'research' },
  },
  strategyDetail: { path: '/strategies/:id' },
  factors: {
    path: '/factors',
    navigation: { label: '因子', group: 'research', replay: 'research' },
  },
  backtests: {
    path: '/backtests',
    navigation: { label: '回测', group: 'research' },
  },
  integrations: {
    path: '/settings/integrations',
    navigation: { label: '接口设置', group: 'operations' },
  },
  alerts: {
    path: '/alerts',
    navigation: { label: '事件', group: 'operations' },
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
  unknown: { path: '*' },
} as const satisfies Record<string, RouteRegistration>;

export type RouteId = keyof typeof routeRegistry;
export const routeIds: readonly RouteId[] = Object.keys(
  routeRegistry,
) as RouteId[];

type NavigationEntry = Navigation & { path: string };

export const navigation: readonly NavigationEntry[] = Object.values(
  routeRegistry,
).flatMap((route: RouteRegistration) =>
  route.navigation ? [{ path: route.path, ...route.navigation }] : [],
);

export function navigationHref(
  { path, replay }: NavigationEntry,
  search: URLSearchParams,
) {
  return replay && search.get(replay) === 'replay'
    ? `${path}?${replay}=replay`
    : path;
}

export function showsSystemStatus(pathname: string) {
  const path = pathname.replace(/\/$/, '').toLowerCase();
  return Object.values(routeRegistry).some(
    (route: RouteRegistration) => route.systemStatus && route.path === path,
  );
}
