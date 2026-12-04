import { localizeNumber } from '../utils/number-format'

// Decimals in the app's language, for any shown value that can have them:
// blood values, nutrients, per-100 g values, weights and stored totals. Amounts
// the app calculates for a weight are whole numbers and need none of this.
export const useNumberFormat = () => {
  const { locale } = useI18n()

  const formatNumber = (value: number | string | null | undefined) =>
    localizeNumber(value, locale.value)

  // Chart axes and tooltips: ApexCharts hands over raw floats such as
  // 1.2000000000000002, so they are cut to two decimals first.
  const formatChartNumber = (value: number) =>
    typeof value === 'number' ? formatNumber(Math.round(value * 100) / 100) : value

  return { formatNumber, formatChartNumber }
}
