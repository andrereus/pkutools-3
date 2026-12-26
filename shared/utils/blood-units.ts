// Blood values are stored as plain numbers in the unit the account uses, so
// changing the unit converts them.

export type LabUnit = 'mgdl' | 'umoll'
export type BloodSubstance = 'phe' | 'tyrosine'

export const LAB_UNIT_LABELS: Record<LabUnit, string> = { mgdl: 'mg/dL', umoll: 'µmol/L' }

// The µmol/L in 1 mg/dL, from the molar masses in g/mol
const MICROMOLES_PER_MG_DL: Record<BloodSubstance, number> = {
  phe: 10000 / 165.19,
  tyrosine: 10000 / 181.19
}

// A value in the other unit, rounded so that converting back gives the same
// value: two decimals in mg/dL and whole numbers in µmol/L. A whole µmol/L
// can stand for two neighbouring mg/dL values, 94 for 1.55 and 1.56. The one it
// doesn't convert back to gets a decimal: 94.4.
export const convertBloodValue = (value: number, substance: BloodSubstance, to: LabUnit) => {
  const factor = MICROMOLES_PER_MG_DL[substance]
  const toMgDl = (micromoles: number) => Math.round((micromoles / factor) * 100) / 100
  if (to === 'mgdl') return toMgDl(value)

  const whole = Math.round(value * factor)
  return toMgDl(whole) === value ? whole : Math.round(value * factor * 10) / 10
}
