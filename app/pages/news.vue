<script setup lang="ts">
import { format, formatDistanceToNow, parseISO, differenceInCalendarDays } from 'date-fns'
import { enUS, de, es, fr } from 'date-fns/locale'
import type { NewsEntry } from '../composables/useNewsContext'
import {
  emptySeen,
  filterNewsItems,
  isUnread,
  newsCountToReveal,
  NEWS_PAGE_SIZE,
  seenAfterVisit,
  utcDayForLocalFormatting,
  visibleNewsItems,
  type NewsPostFilter
} from '../utils/news-grouping'

// Combines the authored changelog with entries derived from existing store data.

const { t, locale } = useI18n()
const route = useRoute()
const { items, userIsAuthenticated, notesReady } = useNews()
const seenState = useNewsSeen()

// Authenticated feeds paginate; the public changelog remains complete for SSR.
const PAGE_SIZE = NEWS_PAGE_SIZE
const visibleCount = ref(PAGE_SIZE)
const selectedFilter = ref<NewsPostFilter>('all')

const filterDefinitions: { key: NewsPostFilter; label: string }[] = [
  { key: 'all', label: 'news.filter-all' },
  { key: 'note', label: 'news.filter-app' },
  { key: 'streak', label: 'news.filter-personal' }
]

const showFilters = computed(() => userIsAuthenticated.value)
const availableFilters = computed(() =>
  filterDefinitions.filter(
    (filter) => filter.key === 'all' || filterNewsItems(items.value, filter.key).length > 0
  )
)
const filteredItems = computed(() =>
  filterNewsItems(items.value, showFilters.value ? selectedFilter.value : 'all')
)

watch(showFilters, (shown) => {
  if (!shown) selectedFilter.value = 'all'
})
watch(availableFilters, (filters) => {
  if (!filters.some((filter) => filter.key === selectedFilter.value)) {
    selectedFilter.value = 'all'
  }
})
watch(selectedFilter, () => {
  visibleCount.value = PAGE_SIZE
})

// What had been seen when this page opened. Frozen once, so unread labels stay
// visible while the reader is on the page even after both markers advance.
const seen = ref(emptySeen())

// Until browser-local state has loaded, the server-rendered list has no unread
// decoration. This avoids a hydration mismatch and works with or without an
// account.
const canBeUnread = computed(() => seenState.ready.value)
const isItemUnread = (item: NewsEntry) => canBeUnread.value && isUnread(item, seen.value)

// The read snapshot remains frozen for this visit, so an older item revealed by
// Load more still carries its original unread label. Opening News counts as the
// visit for the stored cursor, but no unread state forces all cards to mount.
const visibleItems = computed(() =>
  visibleNewsItems(filteredItems.value, visibleCount.value, userIsAuthenticated.value)
)
// A linked card beyond the shown part of the feed is shown first, on its own,
// rather than loading everything newer to reach its place.
// A line beneath it sets it apart from the feed's history.
const pinnedKey = ref<string | null>(null)
const pinnedItem = computed(() => {
  const key = pinnedKey.value
  if (!key || visibleItems.value.some((item) => item.key === key)) return null
  return filteredItems.value.find((item) => item.key === key) ?? null
})
const shownItems = computed(() =>
  pinnedItem.value ? [pinnedItem.value, ...visibleItems.value] : visibleItems.value
)
const hasMore = computed(
  () => userIsAuthenticated.value && visibleItems.value.length < filteredItems.value.length
)
const loadMore = () => {
  visibleCount.value += PAGE_SIZE
}

// Any card can be linked to, from the diary.
const revealCard = async (key: string) => {
  if (!items.value.some((item) => item.key === key)) return
  selectedFilter.value = 'all'
  // Let the filter's pagination reset finish before placing the card.
  await nextTick()
  const count = newsCountToReveal(filteredItems.value, visibleCount.value, key)
  if (count === null) return
  pinnedKey.value = count > visibleCount.value ? key : null
  await nextTick()
  const card = document.getElementById(key)
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'start' })
  if (card) highlightCard(key)
}

// The card a link opened is outlined until the reader next taps or types, so
// it is found at a glance. The browser's own focus ring would show only
// sometimes, depending on how the page was reached.
const highlightedKey = ref<string | null>(null)
const endHighlight = () => {
  highlightedKey.value = null
}
const highlightCard = (key: string) => {
  highlightedKey.value = key
  window.addEventListener('pointerdown', endHighlight, { once: true })
  window.addEventListener('keydown', endHighlight, { once: true })
}
onUnmounted(() => {
  window.removeEventListener('pointerdown', endHighlight)
  window.removeEventListener('keydown', endHighlight)
})

onMounted(() => {
  let revealedHash: string | null = null
  watch(
    () => route.hash,
    () => {
      revealedHash = null
    }
  )
  // A localized link can arrive before authentication/data restoration. Wait
  // for its card, then reveal it once.
  watch(
    [() => route.hash, items],
    ([hash]) => {
      if (!hash || hash === revealedHash) return
      const key = hash.slice(1)
      if (!items.value.some((item) => item.key === key)) return
      revealedHash = hash
      void revealCard(key)
    },
    { immediate: true }
  )
})

const titleFor = (item: NewsEntry) =>
  item.kind === 'note' ? item.title : t('news.streak-title', { days: item.count })
const bodyFor = (item: NewsEntry) => (item.kind === 'note' ? item.body : t('news.streak-text'))
const metaLabelFor = (item: NewsEntry) =>
  item.kind === 'note' ? t(`news.category-${item.category}`) : t('news.only-you')

// Render authored text without v-html while turning bare HTTPS URLs into links.
// Separate patterns avoid the stateful lastIndex of a reused global regex.
const URL_SPLIT = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)])/g
const URL_MATCH = /^https?:\/\//

const bodyParts = (text: string | undefined) =>
  (text ?? '')
    .split(URL_SPLIT)
    .filter((part) => part !== '')
    .map((part, index) => ({ key: index, text: part, href: URL_MATCH.test(part) ? part : null }))

// SSR formats instants in UTC for stable hydration; mounted clients use local
// time. `now` keeps relative labels reactive across day boundaries.
const dateLocales = { en: enUS, de, es, fr }

const now = ref(new Date())
const mounted = ref(false)
let clock: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  mounted.value = true
  clock = setInterval(() => {
    now.value = new Date()
  }, 60_000)
})

onUnmounted(() => clearInterval(clock))

// Milestones are calendar dates; notes are instants.
const entryDate = (item: NewsEntry) => (item.date ? parseISO(item.date) : new Date(item.createdAt))

const formatDate = (item: NewsEntry) => {
  const value = entryDate(item)
  const dateLocale = dateLocales[locale.value] ?? enUS
  // Read first, unconditionally, so the render always subscribes to the clock.
  const currently = now.value

  if (!mounted.value) {
    // A calendar day has no timezone to be wrong about; an instant does.
    return format(item.date ? value : utcDayForLocalFormatting(value), 'PP', {
      locale: dateLocale
    })
  }

  const daysAgo = differenceInCalendarDays(currently, value)
  if (daysAgo === 0) return t('news.today')
  if (daysAgo === 1) return t('news.yesterday')
  if (daysAgo < 7 && daysAgo > 0) {
    return formatDistanceToNow(value, { addSuffix: true, locale: dateLocale })
  }
  return format(value, 'PP', { locale: dateLocale })
}

const NOTE_EMOJI: Record<string, string> = { new: '✨', improved: '🔧', tip: '💡' }
const emojiFor = (item: NewsEntry) =>
  item.kind === 'note' ? NOTE_EMOJI[item.category ?? ''] : '🔥'

// Visiting counts as seeing in this browser. The frozen `seen` value keeps the
// unread labels visible for this visit. Time never moves backwards; revision
// advances separately so a late, backdated release note cannot rewind it.
const captured = ref(false)

watch(
  [items, seenState.ready],
  ([list, ready]) => {
    if (!ready) return
    const stored = {
      lastReadAt: seenState.lastReadAt.value,
      lastSeenRevision: seenState.lastSeenRevision.value
    }

    if (!captured.value) {
      captured.value = true
      seen.value = stored
    }

    const covered = seenAfterVisit(list)
    if (covered.lastReadAt !== null) seenState.markReadAt(covered.lastReadAt)
    if (covered.lastSeenRevision !== null) seenState.markRevision(covered.lastSeenRevision)
  },
  { immediate: true }
)

definePageMeta({
  i18n: {
    paths: {
      en: '/news',
      de: '/neuigkeiten',
      es: '/novedades',
      fr: '/actualites'
    }
  }
})

useSeoMeta({
  title: () => t('news.title'),
  description: () => t('news.description')
})

defineOgImage('Default', {
  title: () => t('news.title') + ' - PKU Tools',
  description: () => t('news.description')
})

// The server renders the release notes into the page. On a page change inside
// the app, the page waits for them the first time, so it never opens empty.
await notesReady
</script>

<template>
  <div class="mx-auto max-w-2xl">
    <PageHeader :title="$t('news.title')" />
    <p class="-mt-2 mb-6 text-sm text-gray-600 dark:text-gray-400">
      {{ $t('news.subtitle') }}
    </p>

    <div v-if="showFilters" class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <nav class="flex flex-wrap gap-2" :aria-label="$t('news.filter-label')">
        <button
          v-for="filter in availableFilters"
          :key="filter.key"
          type="button"
          :aria-pressed="selectedFilter === filter.key"
          :class="[
            'cursor-pointer rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition-colors',
            selectedFilter === filter.key
              ? 'bg-sky-50 text-sky-700 ring-sky-300 dark:bg-sky-900/30 dark:text-sky-300 dark:ring-sky-700'
              : 'text-gray-600 ring-gray-300 hover:text-sky-600 hover:ring-sky-400 dark:text-gray-400 dark:ring-gray-700 dark:hover:text-sky-400'
          ]"
          @click="selectedFilter = filter.key"
        >
          {{ $t(filter.label) }}
        </button>
      </nav>
    </div>

    <p v-if="items.length === 0" class="py-12 text-center text-sm text-gray-500 dark:text-gray-400">
      {{ $t('news.empty') }}
    </p>

    <template v-for="item in shownItems" :key="item.key">
      <article
        :id="item.key"
        tabindex="-1"
        :class="[
          'mb-3 scroll-mt-24 rounded-xl bg-white p-4 shadow-sm ring-1 dark:bg-gray-900',
          isItemUnread(item)
            ? 'ring-sky-300 dark:ring-sky-700'
            : 'ring-gray-200 dark:ring-gray-700',
          item.key === highlightedKey
            ? 'outline-2 outline-offset-2 outline-sky-500 dark:outline-sky-400'
            : 'focus:outline-hidden'
        ]"
      >
        <!-- Fixed-height metadata keeps short titles aligned across card types. -->
        <div class="flex items-center">
          <span class="flex h-9 w-7 shrink-0 items-center justify-start text-lg">
            {{ emojiFor(item) }}
          </span>

          <div class="flex min-h-9 min-w-0 flex-1 items-center gap-2">
            <div class="min-w-0 flex-1">
              <h3
                class="text-sm leading-5 font-semibold wrap-break-word text-gray-900 dark:text-white"
              >
                {{ titleFor(item) }}
              </h3>
            </div>
            <div class="flex h-9 shrink-0 flex-col items-end justify-between">
              <div class="flex items-center gap-1">
                <span
                  v-if="isItemUnread(item)"
                  class="h-2 w-2 shrink-0 rounded-full bg-sky-500 dark:bg-sky-400"
                >
                  <span class="sr-only">{{ $t('news.unread-item') }}</span>
                </span>
                <time
                  class="text-xs leading-4 text-gray-400 dark:text-gray-500"
                  :datetime="item.date || new Date(item.createdAt).toISOString()"
                >
                  {{ formatDate(item) }}
                </time>
              </div>
              <span class="text-xs leading-4 whitespace-nowrap text-gray-400 dark:text-gray-500">
                {{ metaLabelFor(item) }}
              </span>
            </div>
          </div>
        </div>

        <p
          :class="[
            'mt-2',
            item.kind === 'note'
              ? 'text-sm text-gray-700 dark:text-gray-300'
              : 'text-xs text-gray-500 dark:text-gray-400'
          ]"
        >
          <template v-for="part in bodyParts(bodyFor(item))" :key="part.key">
            <a
              v-if="part.href"
              :href="part.href"
              rel="external nofollow noopener"
              target="_blank"
              class="break-all text-sky-600 hover:underline dark:text-sky-400"
              >{{ part.text }}</a><template v-else>{{ part.text }}</template>
          </template>
        </p>
      </article>
      <hr v-if="item.key === pinnedItem?.key" class="mb-3 border-gray-300 dark:border-gray-700" />
    </template>

    <button
      v-if="hasMore"
      type="button"
      class="mb-3 w-full cursor-pointer rounded-xl border border-dashed border-gray-300 py-3 text-sm font-medium text-gray-600 hover:border-sky-400 hover:text-sky-600 dark:border-gray-700 dark:text-gray-400 dark:hover:text-sky-400"
      @click="loadMore"
    >
      {{ $t('news.load-more') }}
    </button>
  </div>
</template>
