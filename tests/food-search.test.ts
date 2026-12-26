import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createFoodSearch, type SearchSource } from '../app/utils/food-search'

// Everyday searches against the shipped databases, and the food that should
// come first. A change to the ranking or a regenerated database file that
// moves one of them shows here.

const root = resolve(__dirname, '..')
const loadJson = <T>(relativePath: string): T =>
  JSON.parse(readFileSync(join(root, relativePath), 'utf8'))

type Locale = 'en' | 'de' | 'es' | 'fr'
interface Food {
  name: string
  source: SearchSource
}

const usda = loadJson<Record<Locale, string>[]>('public/data/usda-phe-kcal.json')

// The foods in the order Food Search lists them, and the search over them
const searches = new Map<
  Locale,
  { foods: Food[]; search: ReturnType<typeof createFoodSearch<Food>> }
>()
const loadFor = (locale: Locale) => {
  let loaded = searches.get(locale)
  if (!loaded) {
    const usdaFood = usda.map((item): Food => ({ name: item[locale] || item.en, source: 'usda' }))
    const blsFood = loadJson<{ name: string }[]>(`public/data/bls-nutrients-${locale}.json`).map(
      (item): Food => ({ name: item.name, source: 'bls' })
    )
    const foods = blsFood.concat(usdaFood)
    loaded = { foods, search: createFoodSearch(foods, (item) => item.source, locale) }
    searches.set(locale, loaded)
  }
  return loaded
}
const searchFor = (locale: Locale) => loadFor(locale).search

const FIRST_RESULTS: Record<Locale, [query: string, first: string][]> = {
  de: [
    ['Apfel', 'Apfel roh'],
    ['Äpfel', 'Apfel roh'],
    ['Apfel roh', 'Apfel roh'],
    ['Banane', 'Banane roh'],
    ['Bannane', 'Banane roh'],
    ['Kartoffel', 'Kartoffel geschält, roh'],
    ['Kartoffeln', 'Kartoffel geschält, roh'],
    ['Reis', 'Reis poliert, roh'],
    ['Milch', 'Milch fettarm, frisch, 1,5 % Fett, pasteurisiert'],
    ['Eier', 'Eier gekocht'],
    ['Ei', 'Hühnerei roh'],
    ['Brot', 'Roggenvollkornbrot'],
    ['Tomate', 'Tomate roh'],
    ['Möhre', 'Karotte/Möhre, roh'],
    ['Gurke', 'Gurke roh'],
    ['Erdbeere', 'Erdbeere roh'],
    ['Zucker', 'Zucker weiß (Raffinadezucker/Weißzucker)'],
    ['Apfelsaft', 'Apfelsaft'],
    ['Eis', 'Schokoladeneis']
  ],
  en: [
    ['apple', 'Apples, raw, with skin'],
    ['apples', 'Apples, raw, with skin'],
    ['banana', 'Bananas, raw'],
    ['bananna', 'Bananas, raw'],
    ['potato', 'Potatoes, flesh and skin, raw'],
    ['potatoes', 'Potatoes, flesh and skin, raw'],
    ['carrot', 'Carrots, raw'],
    ['yogurt', 'Yogurt, plain, whole milk'],
    ['strawberry', 'Strawberry raw'],
    ['sugar', 'Sugar white (refined sugar)']
  ],
  es: [
    ['manzana', 'Manzana cruda'],
    ['plátano', 'Plátano crudo'],
    ['platano', 'Plátano crudo'],
    ['patata', 'Patata pelada, cruda'],
    ['arroz', 'Arroz blanco, crudo'],
    ['huevo', 'Huevo de gallina crudo'],
    ['pasta', 'Pasta sin huevo, cruda'],
    ['tomate', 'Tomate crudo'],
    ['fresa', 'Fresa cruda'],
    ['azucar', 'Azúcar blanco (refinado)']
  ],
  fr: [
    ['pomme', 'Pomme crue'],
    ['pomme de terre', 'Pomme de terre pelée, crue'],
    ['banane', 'Banane crue'],
    ['riz', 'Riz blanc, cru'],
    ['pâtes', 'Pâtes sans œuf, crues'],
    ['oeuf', 'Œuf de poule cru'],
    ['tomate', 'Tomate crue'],
    ['fraise', 'Fraise crue'],
    ['sucre', 'Sucre blanc (raffiné)'],
    ['pain', 'Pain complet de seigle']
  ]
}

describe('Food Search on the shipped databases', () => {
  for (const [locale, cases] of Object.entries(FIRST_RESULTS) as [Locale, [string, string][]][]) {
    it.each(cases)(`${locale}: "%s" finds "%s" first`, (query, first) => {
      expect(searchFor(locale).search(query)[0]?.name).toBe(first)
    })
  }

  // Two foods of one database with the same name and different values leave
  // no way to tell which is which. Compared without spaces and punctuation, so
  // "Remolacha, rehogada" and "Remolacha rehogada" count as the same, while
  // "Quark < 10 %" and "Quark 10 %" do not.
  it.each(['en', 'de', 'es', 'fr'] as Locale[])(
    '%s: no two foods of a database share a name',
    (locale) => {
      const shared: string[] = []
      for (const source of ['bls', 'usda']) {
        const seen = new Set<string>()
        for (const { name } of loadFor(locale).foods.filter((food) => food.source === source)) {
          const key = name
            .toLocaleLowerCase(locale)
            .split(/[\s.,;:()/-]+/)
            .filter(Boolean)
            .join(' ')
          if (seen.has(key)) shared.push(`${source}: ${name}`)
          seen.add(key)
        }
      }
      expect(shared).toEqual([])
    }
  )

  it.each([
    ['fr', 'pâte à tarte', 'pâte tarte'],
    ['es', 'arroz y leche', 'arroz leche'],
    ['en', 'mac & cheese', 'mac cheese'],
    ['de', 'Milch 3,5 %', 'Milch 3,5']
  ] as [Locale, string, string][])(
    '%s: "%s" searches without its single characters',
    (locale, query, same) => {
      const { search } = searchFor(locale)
      expect(search(query).length).toBeGreaterThan(0)
      expect(search(query)).toEqual(search(same))
    }
  )

  it('keeps a number with its sign and finds nothing without a word', () => {
    const { search } = searchFor('en')
    expect(search('milk 2%').every((food) => food.name.includes('2%'))).toBe(true)
    expect(search('&')).toEqual([])
    expect(search(' ')).toEqual([])
  })

  it('offers the words of a search that found nothing, without filler words', () => {
    const search = searchFor('es')
    expect(search.search('mermelada de fresa')).toEqual([])
    const offers = search.singleWordSearches('mermelada de fresa')
    expect(offers.map((offer) => offer.word)).toEqual(['mermelada', 'fresa'])
    // The count shown is what the offered search finds
    for (const offer of offers) expect(offer.count).toBe(search.search(offer.word).length)
  })

  it('offers the words of the names inside a word that finds nothing', () => {
    const offered = (locale: Locale, query: string) =>
      searchFor(locale)
        .singleWordSearches(query)
        .map((offer) => offer.word)
    expect(offered('de', 'Spinatnudelauflauf')).toEqual(['Spinat', 'Nudel', 'Auflauf'])
    expect(offered('de', 'Erdbeermarmelade selbstgemacht')).toEqual([
      'Erdbeer',
      'Marmelade',
      'selbstgemacht'
    ])
    expect(offered('fr', 'pommexyz')).toEqual(['pomme'])
    // "Shak" of "Shake" with no word after it
    expect(offered('de', 'Shakshuka')).toEqual([])
  })
})

describe('Food Search ranking', () => {
  const foods: Food[] = [
    { name: 'Holzapfelgelee', source: 'bls' },
    { name: 'Grießauflauf mit Apfel', source: 'bls' },
    { name: 'Apfelkuchen mit Puddingcreme', source: 'bls' },
    { name: 'Apfelsaft', source: 'bls' },
    { name: 'Apfel roh', source: 'bls' },
    { name: 'Apfel getrocknet', source: 'bls' },
    { name: 'Äpfel, roh, mit Schale', source: 'usda' },
    { name: 'Apfel Elstar', source: 'own' }
  ]

  it('puts the food itself first, own foods and the main database ahead, then compounds, then names that contain it', () => {
    const names = createFoodSearch(foods, (item) => item.source, 'de')
      .search('Apfel')
      .map((item) => item.name)
    expect(names).toEqual([
      'Apfel Elstar',
      'Apfel roh',
      'Apfel getrocknet',
      'Äpfel, roh, mit Schale',
      'Apfelsaft',
      'Apfelkuchen mit Puddingcreme',
      'Grießauflauf mit Apfel',
      'Holzapfelgelee'
    ])
  })
})
