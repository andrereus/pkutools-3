// Search suggestions for a food search box: words from the food names that
// start with the word being typed, or after a space any word for the next one.
// Words typed before it narrow them to names that also contain those words, so
// a picked suggestion still finds something. A word that holds a typed one is
// left out, as "apfelmus" after "apfel". Like the search, they ignore accents:
// "plat" suggests "plátano". Filler words such as "with" name no food, so they
// are never suggested.

import { FILLER_WORDS, foldForSearch, spellOutLigatures } from '../utils/food-search'

interface UsdaName {
  en: string
  de: string
  es: string
  fr: string
}

export interface SearchSuggestion {
  // The text as typed, then the rest of the suggested word
  typed: string
  completion: string
}

const MAX_SUGGESTIONS = 5

const wordsOf = (text: string): string[] => text.match(/\p{L}+/gu) ?? []
// A word of a name, with a number or percentage before it or a period after it
const WORD_IN_NAME = /(\d\s*%?\s*)?(\p{L}+)(\.)?/gu

export const useSearchSuggestions = (
  query: MaybeRefOrGetter<string>,
  names: MaybeRefOrGetter<readonly string[]>
) => {
  const { locale } = useI18n()

  // Each name as the search compares it, to match the words typed before, and
  // its distinct words: in lower case to show, and as compared. Composed
  // accents and ligatures written as two letters ("boeuf") keep a word as long
  // as its compared form, so a suggestion can be cut where the typed text ends.
  // The first word usually names the food.
  //
  // Beside them, the abbreviations and units of the names, which name no food:
  // words mostly written with a period after them, as in "mind. 45 % Fett
  // i. Tr.", or of one or two letters after a number, as in "7 mm" and
  // "20 % MG".
  const index = computed(() => {
    const total = new Map<string, number>()
    const marked = new Map<string, number>()
    const entries = toValue(names).map((name) => {
      const text = name.normalize('NFC').toLocaleLowerCase(locale.value)
      const words = new Map<string, string>()
      for (const [, number, word = '', period] of text.matchAll(WORD_IN_NAME)) {
        const compared = foldForSearch(word, locale.value)
        if (!words.has(compared)) words.set(compared, spellOutLigatures(word))
        total.set(compared, (total.get(compared) ?? 0) + 1)
        if (period || (number && word.length <= 2)) {
          marked.set(compared, (marked.get(compared) ?? 0) + 1)
        }
      }
      return {
        text: foldForSearch(text, locale.value),
        words: [...words].map(([compared, word]) => ({ word, compared })),
        first: words.keys().next().value
      }
    })
    const scraps = new Set(
      [...marked]
        .filter(([word, count]) => count * 2 > (total.get(word) ?? 0))
        .map(([word]) => word)
    )
    return { entries, scraps }
  })

  return computed((): SearchSuggestion[] => {
    const typed = toValue(query)
    // Empty after a space, before the next word's first letter
    const prefix = typed.match(/\p{L}*$/u)?.[0] ?? ''
    const typedBefore = typed.slice(0, typed.length - prefix.length)
    // Without single letters, which the search leaves out too: the "à" of
    // "pâte à t" would rule out every word with an "a"
    const before = wordsOf(foldForSearch(typedBefore, locale.value)).filter(
      (word) => word.length >= 2
    )
    if (!prefix && (before.length === 0 || !/\s$/u.test(typed))) return []

    const comparedPrefix = foldForSearch(prefix, locale.value)
    const fillers = FILLER_WORDS[locale.value] ?? []
    const { entries, scraps } = index.value

    // How many names hold each word and how many start with it. A word with and
    // without accents is one suggestion, shown as first found. A single letter,
    // such as French "à", is no word to search for.
    const counts = new Map<string, { word: string; count: number; starts: number }>()
    for (const name of entries) {
      if (!before.every((word) => name.text.includes(word))) continue
      for (const { word, compared } of name.words) {
        if (
          compared.length > comparedPrefix.length &&
          compared.length >= 2 &&
          compared.startsWith(comparedPrefix) &&
          !before.some((typedWord) => compared.includes(typedWord)) &&
          !fillers.includes(compared) &&
          !scraps.has(compared)
        ) {
          const starts = compared === name.first ? 1 : 0
          const entry = counts.get(compared)
          if (entry) {
            entry.count++
            entry.starts += starts
          } else counts.set(compared, { word, count: 1, starts })
        }
      }
    }

    // The first word ranks by the names it starts, which puts foods ahead of
    // words such as "roh". A later word ranks by the names that hold it, as the
    // words before it already narrow them to one food.
    const isFirstWord = before.length === 0
    return [...counts.values()]
      .sort(
        (a, b) =>
          (isFirstWord ? b.starts - a.starts : 0) ||
          b.count - a.count ||
          a.word.length - b.word.length ||
          a.word.localeCompare(b.word)
      )
      .slice(0, MAX_SUGGESTIONS)
      .map(({ word }) => ({ typed, completion: word.slice(comparedPrefix.length) }))
  })
}

// The reference databases' food names in the current language, for a search
// box outside Food Search. They come from the files Food Search loads, so it
// gets them from the browser cache after a search from there. Loaded on first
// use, not with the page.
export const useReferenceFoodNames = () => {
  const { locale } = useI18n()
  const names = shallowRef<string[]>([])
  let loadedLocale: string | null = null
  let loading: Promise<void> | null = null

  const load = () => {
    if (loading || loadedLocale === locale.value) return
    const lang = locale.value
    loading = Promise.all([
      $fetch<UsdaName[]>('/data/usda-phe-kcal.json'),
      $fetch<{ name: string }[]>(`/data/bls-nutrients-${lang}.json`)
    ])
      .then(([usdaData, blsData]) => {
        names.value = blsData
          .map((item) => item.name)
          .concat(usdaData.map((item) => item[lang] || item.en))
        loadedLocale = lang
      })
      .catch(() => {
        // Without the files there are no suggestions; the search itself still works
      })
      .finally(() => {
        loading = null
      })
  }

  return { names, load }
}
