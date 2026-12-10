import { lazy } from 'react';
import { WebOptions } from '../../features/options/WebOptions';
import { MarketRoute } from './MarketRoutes';
import { MarketWorkspace } from './MarketWorkspace';

const OptionsReplay = lazy(() => import('./OptionsReplay'));

export default function MarketWorkspaceRoute({ replay }: { replay: boolean }) {
  const OptionsView = replay ? OptionsReplay : WebOptions;
  return (
    <>
      <h1 className="terminal-title">多面板工作台</h1>
      <MarketRoute
        replay={replay}
        renderPanels={({ watchlist, centre, quotes }) => (
          <MarketWorkspace
            content={{
              market: (
                <>
                  {watchlist && (
                    <details className="market-workspace-watchlist">
                      <summary>自选与搜索</summary>
                      {watchlist}
                    </details>
                  )}
                  {centre}
                </>
              ),
              book: quotes,
              flow: <OptionsView page="flow" embedded />,
              exposure: <OptionsView page="exposure" embedded />,
            }}
          />
        )}
      />
    </>
  );
}
