export function RouteSkeleton() {
  return (
    <div className="route-skeleton" role="status">
      <span>正在加载页面…</span>
      <div aria-hidden="true" />
    </div>
  );
}
