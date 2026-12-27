export function LightweightChartsAttribution({
  newTab = false,
}: {
  newTab?: boolean;
}) {
  return (
    <>
      <a
        href="https://www.tradingview.com/"
        target={newTab ? '_blank' : undefined}
        rel={newTab ? 'noreferrer' : undefined}
      >
        Lightweight Charts™ by TradingView
      </a>{' '}
      <span>© 2026 TradingView, Inc.</span>{' '}
      <a
        href={`${import.meta.env.BASE_URL}third-party/lightweight-charts/NOTICE`}
      >
        许可与署名
      </a>
    </>
  );
}
