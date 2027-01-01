import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import {
  alertInvestigationLinks,
  validRuleIntervals,
  ruleMaxSeconds,
  reminderMinSeconds,
  type NotificationRule,
  type NotificationsAdapter,
} from '../../domain/operations';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import {
  conditionLabels,
  DeliveryDetails,
  FixtureNotice,
  OperationsReadState,
  severityLabels,
  useOperation,
} from '../../components/OperationsStates';
import { ManualSilence, SilenceStatus } from './ManualSilence';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  if (active.get('portfolio') === 'replay') {
    const sub = params.get('portfolio');
    if ((sub === 'accounts' || sub === 'subaccounts') && !params.has('view')) {
      params.set('view', sub);
    }
  }
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

function RuleCard({
  rule,
  adapter,
  refresh,
}: {
  rule: NotificationRule;
  adapter: NotificationsAdapter;
  refresh: () => Promise<unknown>;
}) {
  const { search } = useLocation();
  const { pending, error, message, run } = useOperation(refresh);
  const urgent = rule.severity === 'urgent';
  const title = `rule-${rule.id}`;
  const singleOccurrence = [
    'backtest_completed',
    'option_premium_spike',
    'price_breakout',
    'price_breakdown',
  ].includes(rule.condition);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const cooldown = fields.get('cooldown');
    const reminder =
      event.currentTarget.querySelector<HTMLInputElement>(
        'input[name="reminder"]',
      )?.value ?? '';
    const cooldownSeconds =
      cooldown === '' || cooldown === null ? null : Number(cooldown);
    const reminderSeconds = reminder === '' ? null : Number(reminder);
    if (
      !event.currentTarget.reportValidity() ||
      !validRuleIntervals(rule.severity, cooldownSeconds, reminderSeconds)
    )
      return;
    void run(
      () =>
        adapter.saveRule(rule.id, rule.revision, {
          enabled: fields.has('enabled'),
          emailEnabled: fields.has('email'),
          minOccurrences: Number(fields.get('occurrences')),
          cooldownSeconds,
          reminderSeconds,
        }),
      '规则已保存。',
    );
  }

  return (
    <section className="operations-card" aria-labelledby={title}>
      <h3 id={title}>{conditionLabels[rule.condition]}</h3>
      <p>
        {severityLabels[rule.severity]} · 修订 {rule.revision}
      </p>
      <form key={rule.revision} onSubmit={save}>
        <fieldset disabled={pending} className="operations-actions">
          <label className="operations-checkbox">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={rule.enabled}
            />
            启用事件规则
          </label>
          <label className="operations-checkbox">
            <input
              type="checkbox"
              name="email"
              defaultChecked={rule.emailEnabled}
            />
            启用邮件通知
          </label>
          <label>
            触发次数
            <input
              type="number"
              name="occurrences"
              defaultValue={singleOccurrence ? 1 : rule.minOccurrences}
              readOnly={singleOccurrence}
              min={1}
              max={singleOccurrence ? 1 : 100}
              step={1}
              required
            />
          </label>
          {singleOccurrence && (
            <p>
              此类事件按单次触发，触发次数固定为 1。
              {rule.minOccurrences !== 1 &&
                `已保存的次数为 ${rule.minOccurrences}，保存规则后改为 1。`}
            </p>
          )}
          <label>
            冷却时间（秒）
            <input
              type="number"
              name="cooldown"
              defaultValue={rule.cooldownSeconds ?? ''}
              min={0}
              max={ruleMaxSeconds}
              step={1}
            />
          </label>
          <label>
            重复提醒间隔（秒）
            <input
              type="number"
              name="reminder"
              defaultValue={urgent ? (rule.reminderSeconds ?? '') : ''}
              disabled={!urgent}
              min={reminderMinSeconds}
              max={ruleMaxSeconds}
              step={1}
            />
          </label>
          <p>
            冷却时间可填 0 至 {ruleMaxSeconds} 秒。
            {urgent
              ? `重复提醒间隔可填 ${reminderMinSeconds} 至 ${ruleMaxSeconds} 秒，留空则关闭。`
              : '仅紧急规则支持重复提醒。'}
          </p>
          <button type="submit" className="refresh">
            保存规则
          </button>
        </fieldset>
      </form>
      {adapter.manualSilence && (
        <>
          <dl className="operations-fields">
            <dt>静默状态</dt>
            <dd>
              <SilenceStatus
                until={rule.silencedUntil}
                audit={rule.silenceAudit}
                targetId={rule.id}
                loadAudit={adapter.readRuleSilence}
              />
            </dd>
          </dl>
          <ManualSilence
            actions={adapter.manualSilence}
            id={rule.id}
            until={rule.silencedUntil}
            pending={pending}
            run={run}
          />
        </>
      )}
      {error && (
        <p className="operations-feedback" role="alert">
          {error}
        </p>
      )}
      <div role="status">{pending ? '正在更新…' : message}</div>
      <div className="operations-rule-links">
        {alertInvestigationLinks(rule.condition).map((item) => (
          <Link
            key={`${item.to}:${item.label}`}
            to={replayHref(item.to, search)}
          >
            {item.label}
          </Link>
        ))}
        <Link to={replayHref('/alerts', search)}>查看活动告警 ↗</Link>
      </div>
    </section>
  );
}

function EmailTest({
  adapter,
  testKey,
  setTestKey,
  recipientConfigured,
  fixture,
}: {
  adapter: NotificationsAdapter;
  testKey: string | null;
  setTestKey: (key: string) => void;
  recipientConfigured: boolean | null;
  fixture: boolean;
}) {
  const client = useQueryClient();
  const submitting = useRef(false);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const testQueryKey = [
    'u4',
    fixture ? 'fixture' : 'web',
    'email-test',
    testKey,
  ];
  const test = useQuery({
    queryKey: testQueryKey,
    enabled: Boolean(testKey) && !starting,
    queryFn: ({ signal }) => adapter.readEmailTest(testKey!, signal),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'pending' || status === 'sending' ? 500 : false;
    },
  });

  async function send() {
    if (submitting.current) return;
    const key = test.data === null && testKey ? testKey : crypto.randomUUID();
    submitting.current = true;
    setStarting(true);
    setStartFailed(false);
    setTestKey(key);
    try {
      await adapter.startEmailTest(key);
    } catch {
      setStartFailed(true);
    } finally {
      // Re-read the same key on every outcome. A timed-out write may have succeeded.
      if (key === testKey) {
        await client.invalidateQueries({ queryKey: testQueryKey, exact: true });
      }
      submitting.current = false;
      setStarting(false);
    }
  }

  const status = test.data?.status;
  const waiting = status === 'pending' || status === 'sending';
  const checking = Boolean(testKey) && (test.isFetching || test.isPending);
  return (
    <section className="operations-card" aria-labelledby="email-channel">
      <h2 id="email-channel">邮件渠道</h2>
      <p>
        收件人 ·{' '}
        {recipientConfigured === null
          ? '由 web 部署管理'
          : recipientConfigured
            ? '已配置的本人邮箱（已隐藏）'
            : '待配置'}
      </p>
      <div className="operations-actions">
        <button
          type="button"
          className="refresh"
          disabled={
            recipientConfigured === false ||
            starting ||
            waiting ||
            checking ||
            test.isError
          }
          onClick={() => void send()}
        >
          {test.data === null ? '按原请求重新发送测试邮件' : '发送测试邮件'}
        </button>
        {test.isError && (
          <button
            type="button"
            className="refresh"
            onClick={() => void test.refetch()}
          >
            查询测试状态
          </button>
        )}
      </div>
      {test.isError ? (
        <p className="operations-feedback" role="alert">
          无法查询测试邮件状态
        </p>
      ) : (
        <div aria-live="polite">
          {test.data && <DeliveryDetails delivery={test.data} />}
          {starting && <p>正在提交测试请求…</p>}
          {testKey && test.isPending && !starting && (
            <p>正在查询测试邮件状态…</p>
          )}
          {test.data === null && (
            <p>
              {startFailed ? '提交结果未确认。' : ''}
              未查到测试记录，可用原请求重新发送。
            </p>
          )}
          {!testKey && <p>暂无本次会话的测试记录。</p>}
        </div>
      )}
      <p>中继接受表示 SMTP 已接收，收件箱送达需在邮箱确认。</p>
    </section>
  );
}

function parseClockMinutes(clock: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours === 24 && minutes === 0) return 1440;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function QuietHoursTrack({
  quietStart,
  quietEnd,
}: {
  quietStart: string;
  quietEnd: string;
}) {
  const startMin = parseClockMinutes(quietStart);
  const endMin = parseClockMinutes(quietEnd);
  if (startMin === null || endMin === null) return null;
  const segments: readonly (readonly [number, number])[] =
    startMin > endMin
      ? [
          [0, endMin],
          [startMin, 1440],
        ]
      : [[startMin, endMin]];
  return (
    <div className="operations-dnd-track" aria-hidden="true">
      <div className="operations-dnd-rail">
        {segments.map(([from, to], index) => (
          <span
            key={`${from}-${to}-${index}`}
            className="operations-dnd-band"
            style={{
              left: `${Math.round((from / 1440) * 10000) / 100}%`,
              width: `${Math.round(((to - from) / 1440) * 10000) / 100}%`,
            }}
          />
        ))}
        {[0, 6, 12, 18, 24].map((hour) => (
          <i
            key={hour}
            className="operations-dnd-tick"
            style={{ left: `${(hour / 24) * 100}%` }}
          />
        ))}
      </div>
      <div className="operations-dnd-scale">
        {['00', '06', '12', '18', '24'].map((tick) => (
          <span key={tick}>{tick}</span>
        ))}
      </div>
    </div>
  );
}

export function Notifications({
  adapter,
  testKey,
  setTestKey,
  fixture = false,
}: {
  adapter: NotificationsAdapter;
  testKey: string | null;
  setTestKey: (key: string) => void;
  fixture?: boolean;
}) {
  const { search } = useLocation();
  const config = useQuery({
    queryKey: ['u4', fixture ? 'fixture' : 'web', 'notifications'],
    queryFn: ({ signal }) => adapter.read(signal),
    refetchInterval: adapter.manualSilence ? 30_000 : false,
  });
  return (
    <section className="operations-page" aria-labelledby="notifications-title">
      <div className="operations-header-row">
        <h1 id="notifications-title">通知设置</h1>
        <nav className="operations-nav-links" aria-label="通知关联页面">
          <Link
            to={replayHref('/alerts', search)}
            className="operations-nav-link"
          >
            查看当前活动告警事件 ↗
          </Link>
          <Link
            to={replayHref('/system', search)}
            className="operations-nav-link"
          >
            系统运行与邮件健康 ↗
          </Link>
        </nav>
      </div>
      <CausalLineageBar
        ariaLabel="数据采集供给链"
        chainName="数据采集供给链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: '采集源 · 回测 · 行情信号',
          to: replayHref('/settings/integrations', search),
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: '通知规则 · 冷却与静默时段',
          detail: config.data ? `${config.data.rules.length} 条规则` : '读取中',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '活动告警事件与 SMTP 投递',
          to: replayHref('/alerts', search),
          links: [
            { label: '系统恢复水位 ↗', to: replayHref('/system', search) },
          ],
        }}
      />
      {fixture && <FixtureNotice />}
      {config.data && !config.isError ? (
        <>
          <EmailTest
            adapter={adapter}
            testKey={testKey}
            setTestKey={setTestKey}
            recipientConfigured={config.data.recipientConfigured}
            fixture={fixture}
          />
          <section
            className="operations-section"
            aria-labelledby="notification-rules"
          >
            <h2 id="notification-rules">通知规则</h2>
            {config.data.timezone &&
              config.data.quietStart &&
              config.data.quietEnd && (
                <>
                  <p>
                    静默时段 {config.data.quietStart}–{config.data.quietEnd} ·{' '}
                    {config.data.timezone}
                  </p>
                  <QuietHoursTrack
                    quietStart={config.data.quietStart}
                    quietEnd={config.data.quietEnd}
                  />
                </>
              )}
            {config.data.rules.length === 0 && <p>暂无通知规则。</p>}
            <div className="operations-grid">
              {config.data.rules.map((rule) => (
                <RuleCard
                  key={rule.id}
                  rule={rule}
                  adapter={adapter}
                  refresh={config.refetch}
                />
              ))}
            </div>
          </section>
        </>
      ) : (
        <OperationsReadState
          failed={config.isError}
          error={config.error}
          retry={() => void config.refetch()}
        />
      )}
    </section>
  );
}
