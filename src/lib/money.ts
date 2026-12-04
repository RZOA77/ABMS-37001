// Money is integer sen everywhere (brief rule 5). These convert at the edges only, without
// floating point: "1,234.5" becomes 123450 by splitting the text, never by multiplying.

/** Largest amount anyone may enter: RM 10,000,000.00. */
export const MAX_SEN = 1_000_000_000

/**
 * Ringgit as typed ("480", "480.00", "1,234.50", "RM 300") to sen, or null if it isn't an amount.
 * Commas only as thousands separators (review finding 4): "12,50" is refused, never RM 1,250.
 */
export function parseRinggit(input: string): number | null {
  const trimmed = input.trim().replace(/^RM\s*/i, '')
  if (!/^([1-9]\d{0,2}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(trimmed)) return null
  const clean = trimmed.replace(/,/g, '')
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(clean)) return null
  const [whole, frac = ''] = clean.split('.')
  const sen = Number(whole) * 100 + Number((frac + '00').slice(0, 2))
  return Number.isSafeInteger(sen) && sen <= MAX_SEN ? sen : null
}

/** 48000 → "RM 480.00" */
export function formatRinggit(sen: number): string {
  const whole = Math.trunc(sen / 100)
  const cents = String(Math.abs(sen % 100)).padStart(2, '0')
  return `RM ${whole.toLocaleString('en-MY')}.${cents}`
}

/** 48000 → "480.00", for a form field. */
export function senToInput(sen: number): string {
  return `${Math.trunc(sen / 100)}.${String(sen % 100).padStart(2, '0')}`
}
