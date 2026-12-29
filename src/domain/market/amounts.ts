export function amountReason(reason: string | null | undefined) {
  switch (reason) {
    case 'unknown_multiplier':
      return '缺合约乘数';
    case 'missing_prints':
      return '逐笔成交不全';
    default:
      return '缺金额证据';
  }
}

export function priceCoverage(
  priced: string | null | undefined,
  unpriced: string | null | undefined,
  known?: string | null,
  reason?: string | null,
) {
  if (priced == null || unpriced == null) return '计价覆盖未知';
  if (/^0+$/u.test(unpriced)) return '已计价 ' + priced + ' 张';
  return (
    '已计价 ' +
    priced +
    ' 张 · 未计价 ' +
    unpriced +
    ' 张（' +
    amountReason(reason) +
    '）' +
    (known == null ? '' : ' · 已知小计 ' + known)
  );
}

export function cellCoverage(
  total: string | null | undefined,
  unpriced: string | null | undefined,
  known?: string | null,
  reason?: string | null,
) {
  if (
    total == null ||
    unpriced == null ||
    !/^\d+$/u.test(total) ||
    !/^\d+$/u.test(unpriced) ||
    BigInt(unpriced) > BigInt(total)
  )
    return '计价覆盖未知';
  return priceCoverage(
    (BigInt(total) - BigInt(unpriced)).toString(),
    unpriced,
    known,
    reason,
  );
}
