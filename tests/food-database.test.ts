import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// The USDA and BLS files are generated (see scripts/usda-convert.py and
// scripts/bls-convert.py) and shipped as static assets. These checks assert the
// invariants the app relies on when it maps a record into a diary entry. Nothing
// else checks the files before they ship, so a regeneration that breaks one
// fails here.

const root = resolve(__dirname, '..')
const LOCALES = ['en', 'de', 'es', 'fr'] as const

const loadJson = <T>(relativePath: string): T =>
  JSON.parse(readFileSync(join(root, relativePath), 'utf8'))

type OptionalNutrients = {
  protein: number | null
  fat: number | null
  carbs: number | null
  sugar: number | null
  fiber: number | null
  salt: number | null
}

type UsdaFood = OptionalNutrients & {
  id: number
  en: string
  de: string
  es: string
  fr: string
  phe: number
  kcal: number
  emoji?: string
}

type BlsFood = OptionalNutrients & {
  id: string
  name: string
  phe: number
  kcal: number
  emoji?: string
}

const usda = loadJson<UsdaFood[]>('public/data/usda-phe-kcal.json')
const bls = Object.fromEntries(
  LOCALES.map((locale) => [locale, loadJson<BlsFood[]>(`public/data/bls-nutrients-${locale}.json`)])
) as Record<(typeof LOCALES)[number], BlsFood[]>

// Both sources store Phe as g/100 g and food-search multiplies by 1000 to get
// the mg the app works in. Pure protein is ~5 g Phe/100 g, so a value above 10
// means the generator emitted milligrams and every logged portion would be off
// by 1000x. (The multiplication itself lives inside food-search.vue and is not
// importable, so this guards the input to it, not the conversion.)
const MAX_PLAUSIBLE_PHE_G = 10
const MAX_PLAUSIBLE_KCAL = 1000

const OPTIONAL_NUTRIENTS = ['protein', 'fat', 'carbs', 'sugar', 'fiber', 'salt'] as const
const NUMERIC_FIELDS = ['phe', 'kcal', ...OPTIONAL_NUTRIENTS] as const

const isNonNegativeNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

type FoodRow = OptionalNutrients & {
  id: string | number
  phe: number
  kcal: number
  emoji?: string
}

/**
 * The row-level checks both databases have to satisfy. Registered inside each
 * describe so failures still name the source, with `describeRow` supplying the
 * locale-appropriate name for the failure message.
 */
const itHasValidRows = <T extends FoodRow>(rows: T[], describeRow: (row: T) => string) => {
  it('has a unique id per food', () => {
    const ids = rows.map((food) => food.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('has a finite, non-negative phe and kcal for every food', () => {
    const broken = rows.filter(
      (food) => !isNonNegativeNumber(food.phe) || !isNonNegativeNumber(food.kcal)
    )
    expect(broken.map((f) => f.id)).toEqual([])
  })

  it('keeps phe and kcal within a plausible range', () => {
    const outliers = rows.filter(
      (food) => food.phe > MAX_PLAUSIBLE_PHE_G || food.kcal > MAX_PLAUSIBLE_KCAL
    )
    expect(outliers.map((f) => `${describeRow(f)}: ${f.phe}g phe, ${f.kcal}kcal`)).toEqual([])
  })

  // The UI shows entry.emoji with no icon fallback, so a missing one renders
  // as a blank tile.
  it('has an emoji for every food', () => {
    const missing = rows.filter((food) => !food.emoji || food.emoji.trim() === '')
    expect(missing.map((f) => f.id)).toEqual([])
  })

  // Any optional nutrient can be absent: the source either did not determine
  // it, or marked it as a trace the converter deliberately does not write as 0
  // (unknown is not "contains none"). The app leaves such a row out. What must
  // never happen is a negative or non-numeric value.
  it('has no negative or implausible optional nutrients', () => {
    const broken: string[] = []
    for (const food of rows) {
      for (const nutrient of OPTIONAL_NUTRIENTS) {
        const value = food[nutrient]
        if (value === null || value === undefined) continue
        // Every optional nutrient is g/100 g, so none can exceed 100.
        if (!isNonNegativeNumber(value) || value > 100) {
          broken.push(`${food.id} ${nutrient}=${value}`)
        }
      }
    }
    expect(broken).toEqual([])
  })

  // A false 0 is the most dangerous error in a PKU app: a food must never read
  // 0 mg Phe while it demonstrably contains protein, since any real protein
  // contains phenylalanine. The converters drop those, but that rule lives in
  // the Python importers, which no test here can reach — so this asserts the
  // outcome.
  //
  // It covers one of the two drop criteria: the protein threshold. The other
  // criterion (two or more of the 17 other amino acids measured) cannot be
  // checked here, because the amino acids are not written to the output. A BLS
  // trace marker on a food below the protein threshold is likewise invisible
  // to this test.
  it('ships no food with zero Phe that still contains protein', () => {
    const falseZeros = rows
      .filter((food) => food.phe === 0 && (food.protein ?? 0) > 0.5)
      .map((food) => `${describeRow(food)} — protein ${food.protein} g, phe 0`)
    expect(falseZeros).toEqual([])
  })
}

describe('USDA food database', () => {
  // Load-bearing: every check below collects the bad rows and expects none, so
  // all of them would pass on a file that got truncated to an empty array.
  it('is a non-empty array', () => {
    expect(Array.isArray(usda)).toBe(true)
    expect(usda.length).toBeGreaterThan(4000)
  })

  it('has a non-empty name in every supported locale', () => {
    const broken = usda.filter((food) =>
      LOCALES.some((locale) => typeof food[locale] !== 'string' || food[locale].trim() === '')
    )
    expect(broken.map((f) => f.id)).toEqual([])
  })

  // Food search reads all six nutrient fields off every row. A regeneration
  // that drops a column would otherwise go unnoticed, because an absent value
  // is valid for any single food.
  it('carries every optional nutrient field', () => {
    const incomplete = usda.filter((food) => OPTIONAL_NUTRIENTS.some((key) => !(key in food)))
    expect(incomplete.map((f) => f.id)).toEqual([])
    for (const nutrient of OPTIONAL_NUTRIENTS) {
      const reported = usda.filter((food) => food[nutrient] !== null).length
      expect(reported, nutrient).toBeGreaterThan(usda.length / 2)
    }
  })

  itHasValidRows(usda, (food) => `${food.id} ${food.en}`)
})

describe('BLS food database', () => {
  it('ships rows in every locale file', () => {
    for (const locale of LOCALES) {
      expect(Array.isArray(bls[locale]), locale).toBe(true)
      expect(bls[locale].length, locale).toBeGreaterThan(6000)
    }
  })

  // Food search loads one locale file at a time, so a locale that lost rows in a
  // regeneration would silently show fewer foods for those users only.
  it('has the same foods, in the same order, across all locales', () => {
    const reference = bls.en.map((food) => food.id)
    for (const locale of LOCALES) {
      expect(bls[locale].length, `${locale} row count`).toBe(reference.length)
      expect(
        bls[locale].map((food) => food.id),
        `${locale} id order`
      ).toEqual(reference)
    }
  })

  // Only the names are translated; every other field comes from one source
  // table. Food search reads nutrients straight out of the active locale's file,
  // so a value that diverges is shown to that locale's users only.
  it('has identical numbers and emoji across locales', () => {
    const mismatches: string[] = []
    bls.en.forEach((reference, index) => {
      for (const locale of LOCALES) {
        const food = bls[locale][index]!
        for (const field of [...NUMERIC_FIELDS, 'emoji'] as const) {
          if (food[field] !== reference[field]) {
            mismatches.push(
              `${reference.id} (${locale}) ${field}: ${food[field]} vs en ${reference[field]}`
            )
          }
        }
      }
    })
    expect(mismatches).toEqual([])
  })

  it.each(LOCALES)('%s has a non-empty name for every food', (locale) => {
    const broken = bls[locale].filter(
      (food) => typeof food.name !== 'string' || food.name.trim() === ''
    )
    expect(broken.map((f) => f.id)).toEqual([])
  })

  // The value checks below run on English alone. Names are the only per-locale
  // field, and the two tests above already pin every other field of every other
  // locale to the English row it sits beside.
  itHasValidRows(bls.en, (food) => `${food.id} ${food.name}`)
})
