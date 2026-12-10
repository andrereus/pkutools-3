// Search suggestions for a food search box: words from the food names that
// start with the word being typed. Words typed before it narrow them to names
// that also contain those words, so a picked suggestion still finds something.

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

const wordsOf = (text: string) => text.match(/\p{L}+/gu) ?? []

export const useSearchSuggestions = (
  query: MaybeRefOrGetter<string>,
  names: MaybeRefOrGetter<readonly string[]>
) => {
  const { locale } = useI18n()

  // Each name in lower case, to match the words typed before, and its distinct words
  const index = computed(() =>
    toValue(names).map((name) => {
      const text = name.toLocaleLowerCase(locale.value)
      return { text, words: [...new Set(wordsOf(text))] }
    })
  )

  return computed((): SearchSuggestion[] => {
    const typed = toValue(query)
    const prefix = typed.match(/\p{L}+$/u)?.[0]
    if (!prefix || prefix.length < MIN_PREFIX_LENGTH) return []

    const lowerPrefix = prefix.toLocaleLowerCase(locale.value)
    const before = wordsOf(typed.slice(0, -prefix.length)).map((word) =>
      word.toLocaleLowerCase(locale.value)
    )

    // How many names hold each word, as the ranking
    const counts = new Map<string, number>()
    for (const name of index.value) {
      if (!before.every((word) => name.text.includes(word))) continue
      for (const word of name.words) {
        if (
          word.length > lowerPrefix.length &&
          word.startsWith(lowerPrefix) &&
          !before.includes(word)
        ) {
          counts.set(word, (counts.get(word) ?? 0) + 1)
        }
      }
    }

    return [...counts]
      .sort(
        ([a, countA], [b, countB]) => countB - countA || a.length - b.length || a.localeCompare(b)
      )
      .slice(0, MAX_SUGGESTIONS)
      .map(([word]) => ({ typed, completion: word.slice(lowerPrefix.length) }))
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
