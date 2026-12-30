// Unmanaged loopback development only. The managed Live path never signs
// a grant in the browser or serializes an expiry returned by the host.
export function localGrant(
  {
    reference,
    operator,
    ttl,
    expiry,
  }: { reference: string; operator: string; ttl: string; expiry: string },
  now = Date.now(),
) {
  const raw = (JSON as JSON & { rawJSON?: (value: string) => unknown }).rawJSON;
  const safe = (value: string) =>
    /^[a-zA-Z0-9][a-zA-Z0-9_.:/@-]{0,78}$/.test(value) &&
    !/(?:password|passwd|secret|private_key|bearer|cookie|ib_password|(?:^|[^a-z0-9])d?u\d{4,}\b)/i.test(
      value,
    );
  if (
    !raw ||
    !safe(reference) ||
    !safe(operator) ||
    !/^[1-9]\d{0,2}$/.test(ttl) ||
    Number(ttl) > 480 ||
    (expiry && !/^[1-9]\d{18}$/.test(expiry))
  )
    return null;

  const current = BigInt(now) * 1_000_000n;
  const duration = BigInt(ttl) * 60_000_000_000n;
  const end = expiry ? BigInt(expiry) : current + duration;
  if (end <= current || end - duration > current || end > 9223372036854775807n)
    return null;
  // The generated SDK types int64 as a number. JSON.rawJSON preserves the
  // exact JSON integer token through the SDK's normal JSON serializer.
  return {
    reference,
    end,
    expiresNs: raw(String(end)) as number,
    request: {
      operator,
      ttl_ns: Number(duration),
      issued_ns: raw(String(end - duration)) as number,
    },
  };
}
