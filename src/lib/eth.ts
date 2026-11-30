/** Exact fixed-point helpers for non-negative ETH amounts represented as strings. */
const SCALE = 10n ** 18n

function units(value: string): bigint {
  if (!/^\d+(?:\.\d{1,18})?$/.test(value)) throw new Error(`Invalid ETH amount: ${value}`)
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(18, '0'))
}

export function addEth(...values: string[]): string {
  return formatUnits(values.reduce((sum, value) => sum + units(value), 0n))
}

export function multiplyEth(value: string, quantity: number): string {
  if (!Number.isSafeInteger(quantity) || quantity < 0)
    throw new Error('Quantity must be a non-negative integer')
  return formatUnits(units(value) * BigInt(quantity))
}

export function subtractEth(value: string, deduction: string): string {
  const result = units(value) - units(deduction)
  if (result < 0n) throw new Error('ETH amount cannot be negative')
  return formatUnits(result)
}

export function percentageEth(value: string, percentage: number): string {
  if (!Number.isSafeInteger(percentage) || percentage < 0 || percentage > 100)
    throw new Error('Invalid percentage')
  return formatUnits((units(value) * BigInt(percentage)) / 100n)
}

export function formatEth(value: string, fractionDigits = 3): string {
  const normalized = units(value)
  const factor = 10n ** BigInt(18 - fractionDigits)
  const rounded = (normalized + factor / 2n) / factor
  const whole = rounded / 10n ** BigInt(fractionDigits)
  const fraction = (rounded % 10n ** BigInt(fractionDigits))
    .toString()
    .padStart(fractionDigits, '0')
  return `${whole}.${fraction}`
}

function formatUnits(value: bigint): string {
  const whole = value / SCALE
  const fraction = (value % SCALE).toString().padStart(18, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}
