import { describe, it, expect } from 'vitest'
import { csvChartDate, toCsv } from '../app/utils/csv'

const rows = [
  ['Name', 'Phe'],
  ['Apfel "groß"', 6.2],
  ['Brot #2', null]
]

describe('CSV export', () => {
  // A separator that matches the decimal mark is what lets Excel split the
  // columns of a double-clicked file.
  it('pairs the separator with the decimal mark of the language', () => {
    const bom = String.fromCharCode(0xfeff)
    expect(toCsv(rows, 'de')).toBe(`${bom}"Name";"Phe"\n"Apfel ""groß""";"6,2"\n"Brot #2";\n`)
    expect(toCsv(rows, 'en')).toBe(`${bom}"Name","Phe"\n"Apfel ""groß""","6.2"\n"Brot #2",\n`)
  })

  it('keeps text that looks like a formula as text, and negative numbers as numbers', () => {
    const lines = toCsv([['=1+1', '+49', '-', '@home', 'a=b', -5]], 'en')
    expect(lines).toContain(`"'=1+1","'+49","'-","'@home","a=b","-5"`)
  })

  it('writes chart dates as ISO dates', () => {
    expect(csvChartDate('2026-12-04')).toBe('2026-12-04')
    expect(csvChartDate(Date.UTC(2026, 11, 4))).toBe('2026-12-04')
  })
})
