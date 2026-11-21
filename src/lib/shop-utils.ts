export type Period = 'Day' | 'Week' | 'Month'
export function periodRange(period: Period, now = new Date()) {
  const offset = 330 * 60000,
    shift = new Date(now.getTime() + offset)
  const days = period === 'Day' ? 0 : period === 'Week' ? 6 : 29
  return {
    from: new Date(
      Date.UTC(shift.getUTCFullYear(), shift.getUTCMonth(), shift.getUTCDate() - days) - offset,
    ).toISOString(),
    to: now.toISOString(),
  }
}
export function indiaDay(value: string | Date) {
  return new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(0, 10)
}
export function csvCell(value: unknown) {
  if (typeof value === 'number') return String(value)
  let text = String(value ?? '')
  if (/^\s*[=+\-@]|^[\t\r]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}
export const money = (value: number) =>
  `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
export function localDateTime(value = new Date().toISOString()) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/** Catalog stock is counted in its own unit; never reinterpret grams as kilograms. */
export function quantityInUnit(
  quantity: number | string | null | undefined,
  from: string,
  to: string,
): number | '' | null {
  const value = quantity == null || quantity === '' ? '' : Number(quantity)
  if (from === to) return value
  const units: Record<string, { group: string; factor: number }> = {
    kg: { group: 'mass', factor: 1000 },
    g: { group: 'mass', factor: 1 },
    l: { group: 'volume', factor: 1000 },
    ml: { group: 'volume', factor: 1 },
  }
  if (!units[from] || !units[to] || units[from].group !== units[to].group) return null
  return value === ''
    ? ''
    : Math.round(((value * units[from].factor) / units[to].factor) * 10000) / 10000
}

export type VoicePeriod = Period | 'Yesterday' | 'ThisWeek' | 'ThisMonth'
/** Calendar voice periods are explicit; the existing rolling UI ranges stay unchanged. */
export function voicePeriodRange(period: VoicePeriod, now = new Date()) {
  if (period === 'Day' || period === 'Week' || period === 'Month') return periodRange(period, now)
  const offset = 330 * 60000,
    local = new Date(now.getTime() + offset)
  const midnight =
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offset
  const start =
    period === 'Yesterday'
      ? midnight - 86400000
      : period === 'ThisWeek'
        ? midnight - ((local.getUTCDay() + 6) % 7) * 86400000
        : Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - offset
  return {
    from: new Date(start).toISOString(),
    to: period === 'Yesterday' ? new Date(midnight - 1).toISOString() : now.toISOString(),
  }
}
