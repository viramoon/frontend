import { requestStatus } from '../../../api/adminWeb';

type Read = { state: { error: unknown } };

export function refreshPolicy(auto: boolean) {
  const active = (q: Read) =>
    auto && ![400, 401, 403, 429].includes(requestStatus(q.state.error) ?? 0);
  return {
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: active,
    refetchOnReconnect: active,
    refetchInterval: (q: Read) => (active(q) ? 30_000 : (false as const)),
  };
}
