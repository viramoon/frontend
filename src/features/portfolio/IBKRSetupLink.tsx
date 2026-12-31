import { webIntegrations } from '../../api/integrationsWeb';
import { useProductionStatus } from '../../hooks/useProductionStatus';

// Only a managed HTTPS host may collect broker credentials. Never send a
// remote operator to a console on the browser's own loopback address.
export function IBKRSetupLink() {
  const https = window.location.protocol === 'https:';
  const host = useProductionStatus(webIntegrations, https);
  if (
    !https ||
    host.isError ||
    !host.data?.sameSiteManagement ||
    host.data.state === 'unmanaged'
  )
    return null;
  return <a href="/manage/production/#channels">接入 IBKR Paper / Live ↗</a>;
}
