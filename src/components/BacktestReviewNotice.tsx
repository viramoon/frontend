type ReviewRead = {
  isPending: boolean;
  isPaused: boolean;
  isError: boolean;
  data?: { state: string; reason?: string | null };
  refetch: () => Promise<unknown>;
};

export function BacktestReviewNotice({
  label,
  query,
  status,
}: {
  label: string;
  query: ReviewRead;
  status?: number;
}) {
  if (query.isPaused) return <p role="status">离线时无法读取{label}。</p>;
  if (query.isPending) return <p role="status">正在读取{label}…</p>;
  if (query.isError) {
    if (status === 401 || status === 403)
      return <p role="alert">当前会话无权读取{label}。</p>;
    return (
      <div className="backtest-actions">
        <p role="alert">{label}读取失败。</p>
        <button type="button" onClick={() => void query.refetch()}>
          重新读取{label}
        </button>
      </div>
    );
  }
  if (query.data?.state !== 'unavailable') return null;
  return (
    <p className="job-note">
      {query.data.reason === 'legacy_job'
        ? `旧作业未保存${label}。`
        : query.data.reason === 'job_not_succeeded'
          ? '作业尚无通过审计的已完成结果。'
          : `此作业的${label}不可用。`}
    </p>
  );
}
