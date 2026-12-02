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
