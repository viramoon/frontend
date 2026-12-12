import type { OperationsAdapter } from '../../domain/operations';
import { webAlerts, webNotifications } from '../../api/notificationsWeb';
import { webIntegrations } from '../../api/integrationsWeb';
import { webRecovery } from '../../api/recoveryWeb';
import { Integrations } from '../../features/integrations/Integrations';
import { WebIntegrations } from '../../features/integrations/WebIntegrations';
import { Alerts } from '../../features/notifications/Alerts';
import { Notifications } from '../../features/notifications/Notifications';
import {
  SystemDetails,
  WebSystemDetails,
} from '../../features/system/SystemDetails';
import { WebRecovery } from '../../features/system/WebRecovery';
import { DependencyHealth } from '../../features/system/DependencyHealth';
import { AdminProductAccess } from './AdminProductAccess';

type OperationsProps = {
  operations?: OperationsAdapter;
  resetTest: () => void;
};

export function IntegrationsRoute({ operations, resetTest }: OperationsProps) {
  return operations ? (
    <Integrations adapter={operations.integrations} fixture />
  ) : (
    <AdminProductAccess
      title="接口设置"
      product="integrations"
      resetTest={resetTest}
    >
      <WebIntegrations adapter={webIntegrations} />
    </AdminProductAccess>
  );
}

export function AlertsRoute({ operations, resetTest }: OperationsProps) {
  const alerts = (
    <Alerts
      adapter={operations?.alerts ?? webAlerts}
      fixture={Boolean(operations)}
    />
  );
  return operations ? (
    alerts
  ) : (
    <AdminProductAccess
      title="事件"
      product="notifications"
      resetTest={resetTest}
    >
      {alerts}
    </AdminProductAccess>
  );
}

export function NotificationsRoute({
  operations,
  resetTest,
  testKey,
  setTestKey,
}: OperationsProps & {
  testKey: string | null;
  setTestKey: (key: string | null) => void;
}) {
  const notifications = (
    <Notifications
      adapter={operations?.notifications ?? webNotifications}
      fixture={Boolean(operations)}
      testKey={testKey}
      setTestKey={setTestKey}
    />
  );
  return operations ? (
    notifications
  ) : (
    <AdminProductAccess
      title="通知设置"
      product="notifications"
      resetTest={resetTest}
    >
      {notifications}
    </AdminProductAccess>
  );
}

export function SystemRoute({ operations, resetTest }: OperationsProps) {
  return operations ? (
    <SystemDetails read={operations.readSystem} fixture />
  ) : (
    <>
      <WebSystemDetails />
      <AdminProductAccess
        title="外部依赖、备份与采集质量"
        product="integrations"
        heading="h2"
        resetTest={resetTest}
      >
        <DependencyHealth />
        <WebRecovery adapter={webRecovery} />
      </AdminProductAccess>
    </>
  );
}
