/** Exact decimal arithmetic, rounded half up to the store's four decimal places.
 * Numbers are converted at the boundary; intermediate financial arithmetic is BigInt.
 */
type DecimalInput = number | string | null | undefined
function decimal(value: DecimalInput): [bigint, bigint] {
  const text = String(value === '' || value == null ? 0 : value)
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text)
  if (!match) throw new Error('Invalid decimal value.')
  const exponent = Number(match[4] || 0) - (match[3]?.length || 0)
  if (Math.abs(exponent) > 324) throw new Error('Decimal value is out of range.')
  const digits = BigInt(match[2] + (match[3] || '')) * (match[1] ? -1n : 1n)
  return exponent >= 0 ? [digits * 10n ** BigInt(exponent), 1n] : [digits, 10n ** BigInt(-exponent)]
}
function rounded(numerator: bigint, denominator: bigint): bigint {
  const sign = numerator < 0n ? -1n : 1n
  const absolute = numerator * sign * 10000n
  return sign * ((absolute + denominator / 2n) / denominator)
}
function units(value: DecimalInput) {
  const [n, d] = decimal(value)
  return rounded(n, d)
}
function output(value: bigint) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error('Bill amount is out of range.')
  return Number(value) / 10000
}
export function calculateBillAmounts(
  items: ReadonlyArray<{
    quantity?: DecimalInput
    unitPrice?: DecimalInput
    discount?: DecimalInput
  }>,
  discount: DecimalInput = 0,
) {
  const lines = items.map((item) => {
    const [q, qd] = decimal(item.quantity),
      [p, pd] = decimal(item.unitPrice),
      [off, od] = decimal(item.discount)
    const numerator = q * p * od - off * qd * pd
    return numerator > 0n ? rounded(numerator, qd * pd * od) : 0n
  })
  const subtotal = lines.reduce((sum, line) => sum + line, 0n),
    reduction = units(discount),
    [discountNumerator, discountDenominator] = decimal(discount),
    remaining = subtotal * discountDenominator - discountNumerator * 10000n,
    total = remaining > 0n ? rounded(remaining, discountDenominator * 10000n) : 0n
  return {
    lineTotals: lines.map(output),
    subtotal: output(subtotal),
    discount: output(reduction),
    total: output(total),
  }
}

/** Sum signed stored four-place amounts without binary floating-point accumulation. */
export function sumDecimalAmounts(values: ReadonlyArray<DecimalInput>) {
  return output(values.reduce<bigint>((total, value) => total + units(value), 0n))
}
