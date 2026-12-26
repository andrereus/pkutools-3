// Food Search's search. Fuse finds the foods and forgives typos, but it ranks a
// match inside a word like a whole word and prefers short names, which would
// put "Apfelwein" before "Apfel roh". So its results are sorted again:
//
// 1. Names that start with a searched word and hold the others as words too:
//    the food itself ("Apfel roh").
// 2. In German, names that start with a compound of it: a food made from it
//    ("Apfelsaft"). In other languages a word that starts the same is mostly
//    another food: "pea" in "peanuts", "lait" in "laitue".
// 3. Names that hold every searched word ("Grießauflauf mit Apfel").
// 4. The rest: a word inside another ("Preiselbeeren" for "Reis"), or a typo.
//
// Within each, own foods come first, then the matches of the language's main
// database, then those of the other. The list reads evenly that way, and the
// same food with other values from the other database doesn't sit right next
// to it.
//
// Within a database, a name with "mit" ("with", "con", "avec") before its
// first comma comes last, as the food is mostly one part of a dish there
// ("Apfelkuchen mit Puddingcreme"). After a comma or in brackets it names a
// detail ("Milch, fettreduziert, mit Zusatz von Vitamin D", "Grünkohl
// gedünstet (mit Fett und Salz)"). Brand products come after the plain foods
// ("Joghurt, natur" before CHOBANI's). Then a name that starts with the word
// itself comes before a compound ("Gurke roh" before "Salzgurke"), then the
// order of the database's list, which puts the plain form first. USDA's list
// doesn't always put the raw form first, so raw comes before that there.

import Fuse from 'fuse.js'

export type SearchSource = 'own' | 'bls' | 'usda'

// Words such as "with" or "de" name no food, so a search for one alone finds
// nothing in particular
export const FILLER_WORDS: Record<string, readonly string[]> = {
  en: 'and or the of with without in for from'.split(' '),
  de: 'und oder der die das mit ohne in im aus von vom zum zur nach'.split(' '),
  es: 'de del con sin en el la los las al para un una'.split(' '),
  fr: 'de du des le la les et ou au aux avec sans en pour un une'.split(' ')
}

const WITH_WORDS: Record<string, string> = { en: 'with', de: 'mit', es: 'con', fr: 'avec' }

const RAW_WORDS: Record<string, readonly string[]> = {
  en: ['raw'],
  de: ['roh'],
  es: 'crudo cruda crudos crudas'.split(' '),
  fr: 'cru crue crus crues'.split(' ')
}

// German words that end in a food's name without being made from it, and so
// neither are the compounds ending in them: "Wildschwein" is no wine,
// "Milchreis" no ice cream, "Kartoffelbrei" no egg. More show up among the
// names' words that end in a common food word. Written the way the search
// compares them, without accents.
const LOOKALIKES_DE = ['schwein', 'reis', 'kleber', 'longans', 'brei', 'blei', 'escariol']

// The database whose matches come first. BLS names German food, and its
// Spanish and French names put the food first as those languages do
// ("Manzana cruda"). Its English names are German compounds written as
// separate words, so their first word is often not the food ("Apple must" for
// "Apfelmost"); USDA's put it first ("Apples, raw").
const mainSource = (locale: string): SearchSource => (locale === 'en' ? 'usda' : 'bls')

// USDA writes brand names in capitals ("Joghurt, griechisch, CHOBANI"), in
// every language. BLS lists no brand products. Some capitals are no brand:
// "BBQ" chicken, beef graded "USDA choice".
const CAPITALS = /(?<!\p{L})\p{Lu}[\p{Lu}'&.-]*\p{Lu}(?!\p{L})/gu
const NOT_BRANDS = ['BBQ', 'USDA']
const namesBrand = (name: string) =>
  (name.match(CAPITALS) ?? []).some((word) => !NOT_BRANDS.includes(word))

// Ligatures as two letters, the way most keyboards type them: "boeuf" finds "bœuf"
const LIGATURES: Record<string, string> = { œ: 'oe', Œ: 'Oe', æ: 'ae', Æ: 'Ae' }
export const spellOutLigatures = (text: string) =>
  text.replace(/[œŒæÆ]/g, (letter) => LIGATURES[letter]!)

const withoutAccents = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '')

// Text as the search compares it: in lower case without accents or ligatures,
// so "Äpfel" is "apfel" and "platano" finds "Plátano"
export const foldForSearch = (text: string, locale: string) =>
  withoutAccents(spellOutLigatures(text.toLocaleLowerCase(locale)))

// The part of a query that Fuse can search for. A name has to match every part
// of it, and a match has at least two characters, so single ones are left out:
// "pâte à tarte", "mac & cheese", "Milch 3,5 %". Empty when nothing is left.
export const searchableText = (query: string) =>
  spellOutLigatures(query)
    .split(/\s+/)
    .filter((part) => withoutAccents(part).length >= 2 && /[\p{L}\p{N}]/u.test(part))
    .join(' ')

// The words of a text as the search compares them. A hyphenated compound stays
// one word, as it names another food: "Apfel-Streuselkuchen" is a cake.
const wordsOf = (text: string, locale: string) =>
  foldForSearch(text, locale).match(/\p{L}+(?:-\p{L}+)*/gu) ?? []

// Another form of the same word: "Kartoffeln", "potatoes", "fraises"
const ENDINGS = ['s', 'es', 'e', 'n', 'en', 'er', 'x']
const isLongerForm = (long: string, short: string) =>
  short.length >= 3 && long.startsWith(short) && ENDINGS.includes(long.slice(short.length))
// The plural of a two-letter word: "Eier", "Öle". Without an s, as "Eis" is
// another food.
const isShortPlural = (long: string, short: string) =>
  short.length === 2 && long.startsWith(short) && ['e', 'n', 'en', 'er'].includes(long.slice(2))

export interface FoodSearch<T> {
  // The foods that match, best first
  search: (query: string) => T[]
  // A search with several words finds only the names that hold all of them:
  // "strawberry jam" finds nothing, while "jam" alone finds "Jam extra
  // quality". So each word that finds something on its own is offered as a
  // search, with the number of foods that search finds. A word that finds
  // nothing offers the words of the names inside it instead:
  // "Spinatnudelauflauf" offers "Spinat", "Nudel" and "Auflauf". Words under
  // two letters are left out, as the search itself leaves them out.
  singleWordSearches: (query: string) => WordSearch[]
}

export interface WordSearch {
  word: string
  count: number
}

export const createFoodSearch = <T extends { name: string }>(
  foods: readonly T[],
  sourceOf: (food: T) => SearchSource,
  locale: string
): FoodSearch<T> => {
  const fuse = new Fuse(foods, {
    keys: [{ name: 'name', getFn: (food) => spellOutLigatures(food.name) }, 'phe'],
    threshold: 0.2,
    minMatchCharLength: 2,
    ignoreLocation: true,
    ignoreDiacritics: true,
    useExtendedSearch: true
  })
  const main = mainSource(locale)
  const fillers = FILLER_WORDS[locale] ?? []
  const withWord = WITH_WORDS[locale]
  const rawWords = RAW_WORDS[locale] ?? []

  const isSameWord = (searched: string, word: string) =>
    word === searched || isLongerForm(word, searched) || isLongerForm(searched, word)
  // German names a food by the end of a compound: "Vollmilch" is milk. Some
  // words only look like one: "Schwein" is no wine. A two-letter word's plural
  // fits as well, but ranks like a compound, so "Hühnerei roh" stays ahead of
  // "Eier russisch".
  const fits = (searched: string, word: string) =>
    isSameWord(searched, word) ||
    isShortPlural(word, searched) ||
    (locale === 'de' &&
      searched.length >= 2 &&
      word.endsWith(searched) &&
      !LOOKALIKES_DE.some(
        (lookalike) =>
          lookalike.endsWith(searched) && lookalike !== searched && word.endsWith(lookalike)
      ))
  // German names a food made from another by the start of a compound
  const startsCompound = (searched: string, word: string) =>
    locale === 'de' && searched.length >= 3 && word.startsWith(searched)

  const sortKey = (food: T, index: number, searched: string[]) => {
    const words = wordsOf(food.name, locale)
    const source = sourceOf(food)
    // The words before the first space or comma: the name's first word, or
    // alternatives for it ("Karotte/Möhre, roh")
    const lead = wordsOf(food.name.split(/[\s,]/, 1)[0]!, locale)
    const leadMatches = (test: (searched: string, word: string) => boolean) =>
      searched.some((word) => lead.some((leadWord) => test(word, leadWord)))
    const holdsAll = searched.every((word) => words.some((nameWord) => fits(word, nameWord)))
    const match =
      holdsAll && leadMatches(fits) ? 0 : leadMatches(startsCompound) ? 1 : holdsAll ? 2 : 3
    // The name up to its first comma, without what is in brackets. A comma
    // between digits is a decimal one: "Joghurt 1,5 % Fett mit Erdbeeren".
    const head = food.name.split(/(?<!\d),(?![^(]*\))/, 1)[0]!.replace(/\([^)]*\)/g, ' ')
    const combined = wordsOf(head, locale).some((word) => word === withWord)
    const brand = source === 'usda' && namesBrand(food.name)
    const raw = source === 'usda' && words.some((word) => rawWords.includes(word))
    return [
      match,
      source === 'own' ? 0 : 1,
      source === 'own' || source === main ? 0 : 1,
      combined ? 1 : 0,
      brand ? 1 : 0,
      leadMatches(isSameWord) ? 0 : 1,
      raw ? 0 : 1,
      index
    ]
  }

  const search = (query: string): T[] => {
    const text = searchableText(query)
    // Fuse returns every food for an empty search
    if (!text) return []
    const searched = wordsOf(text, locale).filter((word) => !fillers.includes(word))
    const results = fuse.search(text)
    // Without a word, as in a search for a number, Fuse's order stands
    if (searched.length === 0) return results.map((result) => result.item)
    return results
      .map((result) => ({
        item: result.item,
        key: sortKey(result.item, result.refIndex, searched)
      }))
      .sort((a, b) => {
        const at = a.key.findIndex((value, i) => value !== b.key[i])
        return at < 0 ? 0 : a.key[at]! - b.key[at]!
      })
      .map((ranked) => ranked.item)
  }

  // The words of the names, built when a word is first taken apart
  let nameWords: Set<string> | null = null
  // Whether a text is a word of the names, or one without its ending, as a
  // compound joins it: "Nudel" of "Nudeln" in "Nudelauflauf", "Himbeer" of
  // "Himbeere" in "Himbeerjoghurt". Without an ending only from four letters,
  // as three letters fit too many words: "Gra" of "Gras" in "Granny".
  const namePartOf = (text: string): 'word' | 'shortened' | null => {
    const words = (nameWords ??= new Set(
      foods.flatMap((food) => foldForSearch(food.name, locale).match(/\p{L}+/gu) ?? [])
    ))
    const compared = foldForSearch(text, locale)
    if (words.has(compared)) return 'word'
    return compared.length >= 4 && ENDINGS.some((ending) => words.has(compared + ending))
      ? 'shortened'
      : null
  }
  // A part starts with a capital when the word does: "Marmelade"
  const capitalizedLike = (word: string, part: string) =>
    word.charAt(0) === word.charAt(0).toLocaleLowerCase(locale)
      ? part
      : part.charAt(0).toLocaleUpperCase(locale) + part.slice(1)

  // The words of the names inside a word written together from several, as
  // German does ("Spinatnudelauflauf") or a missing space leaves it
  // ("oatmilk"), in the order typed. The longest come first and no two
  // overlap, so "Auflauf" leaves out "auf" and "lauf", and "Nudel" leaves out
  // "del". Each has at least three letters. A word without its ending joins
  // the next one, so it counts only right before another: "Shak" of "Shake"
  // is no part of "Shakshuka".
  const wordsInside = (word: string): string[] => {
    const found: { start: number; end: number; shortened: boolean }[] = []
    for (let start = 0; start < word.length; start++) {
      for (let end = start + 3; end <= word.length; end++) {
        const part = start === 0 && end === word.length ? null : namePartOf(word.slice(start, end))
        if (part) found.push({ start, end, shortened: part === 'shortened' })
      }
    }
    const joined = found.filter(
      (part) => !part.shortened || found.some((next) => next.start === part.end)
    )
    const kept: typeof found = []
    for (const part of joined.sort((a, b) => b.end - b.start - (a.end - a.start))) {
      if (kept.every((other) => part.end <= other.start || other.end <= part.start)) {
        kept.push(part)
      }
    }
    return kept
      .sort((a, b) => a.start - b.start)
      .map(({ start, end }) => capitalizedLike(word, word.slice(start, end)))
  }

  const singleWordSearches = (query: string): WordSearch[] => {
    const seen = new Set<string>()
    // Null for a word that is no search: too short, a filler or offered already
    const searchOf = (word: string): WordSearch | null => {
      const lower = word.toLocaleLowerCase(locale)
      if (word.length < 2 || fillers.includes(lower) || seen.has(lower)) return null
      seen.add(lower)
      // Fuse scores every food whatever the limit, so the full count costs
      // next to nothing more
      return { word, count: fuse.search(spellOutLigatures(word)).length }
    }
    const findsSomething = (search: WordSearch | null): search is WordSearch =>
      search !== null && search.count > 0
    return (query.match(/\p{L}+/gu) ?? []).flatMap((word) => {
      const search = searchOf(word)
      if (search === null) return []
      if (search.count > 0) return [search]
      return wordsInside(word).map(searchOf).filter(findsSomething)
    })
  }

  return { search, singleWordSearches }
}
