// Invented bounded reading regions and event counts. No external inputs.
export const marker = '0.1234567890123456789012345678900000';
export const pairedRate = '0.4166666666666666666666666666666667';
export function reading() {
  const columns = [
    '日期',
    '类别',
    '编号',
    '原始小数',
    '说明',
    '文本',
    '另一个说明',
    '精确值',
  ];
  const source = {
    scope: '1'.repeat(64),
    revision: 'r12',
    cutoff_ns: '1704067200000000000',
    export_sha256: '2'.repeat(64),
  };
  const mapping = {
    category: 'prediction',
    verification: 'verified',
    visibility: 'recorded',
    source_id: 'synthetic.v1',
    instrument: 'SYN',
    window_ns: '1800000000000',
    latency_ns: '1',
    timezone: 'UTC',
    baseline: 'equal-width-v1',
    train: 60,
    validation: 30,
  };
  const card = {
    research_id: 'synthetic-reading',
    version: 3,
    template: 'prediction-audit-v1',
    as_of_ns: '1704067200000000001',
    documents: ['article'],
    tables: ['records'],
    hypothesis: '合成假设是否成立',
    formula: '=SYNTHETIC(1)',
    baseline: '事前等宽区间',
    cost_bps: '0.0500',
    counterexamples: ['延迟后方向消失'],
    data_gaps: [] as string[],
    status: 'historical',
    calendar: '合成日历',
    cutoffs: '按可见时点切分',
    freeze_rule: '独立留出',
    card_digest: '3'.repeat(64),
  };
  return {
    version: 2,
    as_of: '2024-02-29',
    published_at: '2024-03-01T00:00:00Z',
    valid_until: '2099-03-01T00:00:00Z',
    documents: [
      {
        id: 'article',
        kind: 'kol',
        title: '合成文档',
        source_url: 'https://docs.google.com/document/d/synthetic/edit?tab=t.1',
        sections: [
          {
            heading: '合成节',
            body:
              '第一段\n\n<script>仅作文本</script>\n' +
              '很长的合成中文'.repeat(80),
            table: [
              ['项目', '结论'],
              ['文内样例', '未结算'],
            ],
          },
        ],
      },
    ],
    tables: [
      {
        id: 'records',
        kind: 'strategy',
        title: '合成原表',
        source_url:
          'https://docs.google.com/spreadsheets/d/synthetic/edit#gid=8',
        description: '保留原行和原列',
        date_column: '日期',
        category_column: '类别',
        columns,
        rows: Array.from({ length: 18 }, (_, i) =>
          i === 1
            ? columns.map(() => '')
            : [
                i === 2 ? '' : '2024-01-' + String(i + 1).padStart(2, '0'),
                i % 2 ? '甲' : '乙',
                '90071992547409930' + i,
                '1,200.0300',
                i === 0 ? '未结算' : '已核查',
                '=TEXT(0)',
                '文字与数字'.repeat(35),
                i === 0 ? marker : 'N/A',
              ],
        ),
      },
    ],
    sources: [
      {
        ...source,
        entry_id: 'article',
        role: 'body',
        locator: 'sections:1-1',
        columns: [],
        digest: '4'.repeat(64),
      },
      {
        ...source,
        entry_id: 'records',
        role: 'data',
        locator: 'B5:I22@4',
        digest: '5'.repeat(64),
        columns: columns.map((name, i) => ({
          name,
          label: i === 6 ? '说明' : name,
          kind: i === 0 ? 'date' : 'text',
          unit: '原文',
          zone: 'UTC',
          missing: ['', 'N/A'],
        })),
      },
    ],
    cards: [{ ...card, study_scope: mapping, study_ready: true }],
  };
}
// Two category values and two rate names differ only in ASCII whitespace.
export function literalTable() {
  const data = reading();
  data.as_of = '2024-03-06';
  data.published_at = '2024-03-07T00:00:00Z';
  const table = data.tables[0];
  const source = data.sources[1];
  source.columns[0].kind = 'text';
  source.locator = 'B5:I12@4';
  ['命中率', '近月  覆盖率', '近月 覆盖率'].forEach((name, i) => {
    table.columns[2 + i] = name;
    source.columns[2 + i] = {
      name,
      label: name,
      kind: 'percent',
      unit: '%',
      zone: '',
      missing: [''],
    };
  });
  const days = ['2024-02-29', '2024-03-01', '2024-03-02', '2024-03-04'];
  table.rows = Array.from({ length: 8 }, (_, i) => {
    const row = [...table.rows[0]];
    row[0] = days[i % 4];
    row[1] = i < 4 ? 'Beta' : 'Beta ';
    row[2] = i < 4 ? '99%' : 16 + i + '%';
    row[3] = 30 + i + '%';
    row[4] = 40 + i + '%';
    return row;
  });
  return data;
}

export function observation() {
  return {
    chosen_lag: 5,
    at_boundary: false,
    tied: 1,
    evaluated: 12,
    excluded: 3,
    overlapping: 1,
    joint_misses: 2,
    hit_rate: pairedRate,
    baseline_rate: '0.50',
    brier: null,
    baseline_brier: null,
    score: '-0.07',
    mean_net_return: null,
    source_sha256: '1'.repeat(64),
    development_sha256: '2'.repeat(64),
    holdout_sha256: '3'.repeat(64),
    code_sha256: '4'.repeat(64),
    checkpoint: null,
    exclusions: { overlap: 1, unsettled: 2 },
  };
}
