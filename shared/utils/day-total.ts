// A day's total from its entries: the sum of the values that hold a number, or
// null when none does. kcal is optional, so a day whose entries have no kcal
// has no kcal total rather than 0. Numeric text from older records counts;
// blanks and other shapes are left out instead of becoming a plausible 0.
export const sumOfKnown = (values: readonly unknown[]): number | null => {
  let total: number | null = null
  for (const value of values) {
    const number =
      typeof value === 'number'
        ? value
        : typeof value === 'string' && value.trim() !== ''
          ? Number(value)
          : Number.NaN
    if (Number.isFinite(number)) total = (total ?? 0) + number
  }
  return total
}

// A day entered by hand has a total and no foods. Once a food is added, the
// total is the sum of the log, so the typed one goes into the log as an entry
// of its own. At 100 g, its values per 100 g are the total. Null for a day
// without a total to keep.
export const dayTotalEntry = (day: { phe?: unknown; kcal?: unknown }, name: string) => {
  const phe = sumOfKnown([day.phe]) ?? 0
  const kcal = sumOfKnown([day.kcal])
  if (phe <= 0 && (kcal ?? 0) <= 0) return null
  return {
    name,
    weight: 100,
    pheReference: phe,
    kcalReference: kcal,
    phe,
    kcal,
    source: 'manual' as const
  }
}
