import { describe, it, expect } from 'vitest'
import { localizeNumber } from '../app/utils/number-format'

describe('numbers in the app language', () => {
  it('writes a decimal comma in German, French and Spanish', () => {
    expect(localizeNumber(6.2, 'de')).toBe('6,2')
    expect(localizeNumber(6.2, 'fr')).toBe('6,2')
    expect(localizeNumber(6.2, 'es')).toBe('6,2')
    expect(localizeNumber(6.2, 'en')).toBe('6.2')
  })

  // The caller has rounded already; a formatter that rounds again would show a
  // different number than the one stored or calculated.
  it('changes only the decimal mark', () => {
    expect(localizeNumber(0.00495, 'de')).toBe('0,00495')
    expect(localizeNumber(1850, 'de')).toBe('1850')
    expect(localizeNumber('< 0.1', 'de')).toBe('< 0,1')
    expect(localizeNumber('≥ 2.5 g', 'fr')).toBe('≥ 2,5 g')
    expect(localizeNumber('2.5–6.5', 'es')).toBe('2,5–6,5')
  })

  it('shows a missing value as nothing', () => {
    expect(localizeNumber(null, 'de')).toBe('')
    expect(localizeNumber(undefined, 'de')).toBe('')
  })
})
