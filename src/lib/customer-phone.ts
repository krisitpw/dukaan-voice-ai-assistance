/** Canonicalize Indian local numbers and explicit international numbers without guessing other countries. */
export function customerPhone(raw: string) {
  const value = raw
    .normalize('NFKC')
    .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)))
    .trim()
  if (!/^[+\d\s().-]+$/.test(value)) return value
  const digits = value.replace(/\D/g, '')
  if (value.startsWith('+')) return `+${digits}`
  if (digits.length === 10) return `+91${digits}`
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`
  return value
}

/** Indexed equality candidates for legacy local-number records; no table-wide phone normalization scan. */
export function customerPhoneCandidates(raw: string) {
  const canonical = customerPhone(raw)
  return [
    ...new Set([
      raw.trim(),
      canonical,
      ...(/^\+91\d{10}$/.test(canonical)
        ? [canonical.slice(1), canonical.slice(3), `0${canonical.slice(3)}`]
        : []),
    ]),
  ]
}

/** Prefix-only search variants; retain indexed lookups without normalizing every stored row. */
export function customerPhonePrefixes(raw: string) {
  const value = raw
    .normalize('NFKC')
    .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)))
    .trim()
  if (!/^[+\d\s().-]+$/.test(value)) return [raw.trim()]
  const digits = value.replace(/\D/g, '')
  if (!digits) return [raw.trim()]
  return [
    ...new Set([
      raw.trim(),
      value.startsWith('+') ? `+${digits}` : digits,
      ...(!value.startsWith('+')
        ? [`+${digits}`, `+91${digits.startsWith('0') ? digits.slice(1) : digits}`]
        : []),
    ]),
  ]
}
