export function SubaccountDetailErrors({
  failures,
}: {
  failures: Record<string, () => void>;
}) {
  return Object.entries(failures).map(([id, retry]) => (
    <p key={id} role="alert">
      {id} 明细读取失败，已隐藏未刷新的对账、拦截及归因数据。
      <button type="button" onClick={retry}>
        重试读取 {id} 明细
      </button>
    </p>
  ));
}
