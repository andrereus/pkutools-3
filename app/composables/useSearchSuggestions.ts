// Search suggestions for a food search box: words from the food names that
// start with the word being typed. Words typed before it narrow them to names
// that also contain those words, so a picked suggestion still finds something.
// Like the search, they ignore accents: "plat" suggests "plátano".

import { foldForSearch } from '../utils/food-search'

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
// Food Search starts searching at two characters
const MIN_PREFIX_LENGTH = 2

const wordsOf = (text: string): string[] => text.match(/\p{L}+/gu) ?? []

export const useSearchSuggestions = (
  query: MaybeRefOrGetter<string>,
  names: MaybeRefOrGetter<readonly string[]>
) => {
  const { locale } = useI18n()

  // Each name as the search compares it, to match the words typed before, and
  // its distinct words: in lower case to show, and as compared. Composed
  // accents keep a word as long as its compared form, so a suggestion can be
  // cut where the typed text ends.
  const index = computed(() =>
    toValue(names).map((name) => {
      const text = name.normalize('NFC').toLocaleLowerCase(locale.value)
      return {
        text: foldForSearch(text, locale.value),
        words: [...new Set(wordsOf(text))].map((word) => ({
          word,
          compared: foldForSearch(word, locale.value)
        }))
      }
    })
  )

  return computed((): SearchSuggestion[] => {
    const typed = toValue(query)
    const prefix = typed.match(/\p{L}+$/u)?.[0]
    if (!prefix || prefix.length < MIN_PREFIX_LENGTH) return []

    const comparedPrefix = foldForSearch(prefix, locale.value)
    const before = wordsOf(foldForSearch(typed.slice(0, -prefix.length), locale.value))

    // How many names hold each word, as the ranking. A word with and without
    // accents is one suggestion, shown as first found.
    const counts = new Map<string, { word: string; count: number }>()
    for (const name of index.value) {
      if (!before.every((word) => name.text.includes(word))) continue
      for (const { word, compared } of name.words) {
        if (
          compared.length > comparedPrefix.length &&
          compared.startsWith(comparedPrefix) &&
          !before.includes(compared)
        ) {
          const entry = counts.get(compared)
          if (entry) entry.count++
          else counts.set(compared, { word, count: 1 })
        }
      }
    }

    return [...counts.values()]
      .sort(
        (a, b) => b.count - a.count || a.word.length - b.word.length || a.word.localeCompare(b.word)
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
