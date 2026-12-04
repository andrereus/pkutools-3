// Numbers in the app's language: German, French and Spanish write a decimal
// comma, English a point. Only the decimal mark changes, so a value shows
// exactly as its caller rounded it, and texts such as "< 0.1" or "≥ 2.5 g" work
// too. No thousands separators: "1.850 kcal" would read like a decimal in
// German, and Spanish leaves four-digit numbers ungrouped anyway.
const decimalMarks = new Map<string, string>()

export const decimalMark = (locale: string): string => {
  let mark = decimalMarks.get(locale)
  if (mark === undefined) {
    const parts = new Intl.NumberFormat(locale).formatToParts(1.5)
    mark = parts.find((part) => part.type === 'decimal')?.value ?? '.'
    decimalMarks.set(locale, mark)
  }
  return mark
}

// A missing value shows as nothing, as it would in a template.
export const localizeNumber = (
  value: number | string | null | undefined,
  locale: string
): string => {
  if (value === null || value === undefined) return ''
  const text = String(value)
  const mark = decimalMark(locale)
  return mark === '.' ? text : text.replaceAll('.', mark)
}
