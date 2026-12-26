import { decimalMark, localizeNumber } from './number-format'

// CSV files that open in a spreadsheet set to the app's language. Excel splits a
// double-clicked file at its region's list separator: a semicolon where the
// comma is the decimal mark. Dates stay ISO (2026-12-04), which every
// spreadsheet reads.
export const csvSeparator = (locale: string) => (decimalMark(locale) === ',' ? ';' : ',')

export type CsvCell = string | number | null | undefined

// Spreadsheets run a cell that starts with one of these as a formula. An
// apostrophe in front keeps it text.
const asText = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value)

const csvCell = (value: CsvCell, locale: string) => {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'number' ? localizeNumber(value, locale) : asText(value)
  return `"${text.replace(/"/g, '""')}"`
}

// The byte order mark makes Excel read the file as UTF-8, so umlauts survive.
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff)

export const toCsv = (rows: CsvCell[][], locale: string) => {
  const separator = csvSeparator(locale)
  const lines = rows.map((row) => row.map((value) => csvCell(value, locale)).join(separator))
  return `${BYTE_ORDER_MARK}${lines.join('\n')}\n`
}

// A chart row's date, as given or as a timestamp. The chart places it in UTC,
// so it is read in UTC too.
export const csvChartDate = (value?: string | number) => {
  const date = new Date(value ?? '')
  return Number.isNaN(date.getTime()) ? String(value ?? '') : date.toISOString().slice(0, 10)
}
