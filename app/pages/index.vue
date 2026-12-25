<script setup lang="ts">
import { useStore } from '../stores/index'
import {
  LucideSearch,
  LucideCalculator,
  LucideBrain,
  LucideScanBarcode,
  LucideApple,
  LucideBook,
  LucideBookOpen,
  LucideCalendar,
  LucideChartLine,
  LucideSparkles,
  LucideCamera,
  LucideScale,
  LucidePencilLine,
  LucidePlus,
  LucideArrowRight,
  LucideChevronDown,
  LucideCode,
  LucideHeart,
  LucideShieldCheck,
  LucidePlay
} from '@lucide/vue'

const pheTools = [
  { name: 'home.phe-anywhere-search', icon: LucideSearch, route: 'food-search' },
  { name: 'home.phe-anywhere-scanner', icon: LucideScanBarcode, route: 'barcode-scanner' },
  { name: 'home.phe-anywhere-ai', icon: LucideSparkles, route: 'ai-calculator' },
  { name: 'home.phe-anywhere-calculator', icon: LucideCalculator, route: 'phe-calculator' }
]

const suggestionsDemo = [
  { nameKey: 'home.diet-mgmt-food-1', emoji: '🍞' },
  { nameKey: 'home.diet-mgmt-food-2', emoji: '🍎' },
  { nameKey: 'home.diet-mgmt-food-3', emoji: '🍝' }
]

// Before/after: each manual tool of the PKU routine and the in-app action that
// replaces it. Left side renders muted, right side in the app's accent colour.
const compareRows = [
  {
    before: 'home.compare-scale',
    beforeIcon: LucideScale,
    after: 'home.compare-scale-app',
    afterIcon: LucideCamera,
    route: 'ai-calculator'
  },
  {
    before: 'home.compare-table',
    beforeIcon: LucideBookOpen,
    after: 'home.compare-table-app',
    afterIcon: LucideSearch,
    route: 'food-search'
  },
  {
    before: 'home.compare-calc',
    beforeIcon: LucideBrain,
    after: 'home.compare-calc-app',
    afterIcon: LucideCalculator,
    route: 'phe-calculator'
  },
  {
    before: 'home.compare-paper',
    beforeIcon: LucidePencilLine,
    after: 'home.compare-paper-app',
    afterIcon: LucidePlus,
    route: 'diary'
  }
]

const overviewDiaryTotal = 320
const overviewDiaryLimit = 400
const overviewDietBars = [180, 240, 310, 280, 350, 290, 320]
const overviewDietMax = 400
const overviewBlood = [380, 350, 330, 295, 270]
// Normalise to the data's own min/max so the trend fills the chart height.
const overviewBloodMin = Math.min(...overviewBlood)
const overviewBloodMax = Math.max(...overviewBlood)
const overviewBloodPoints = overviewBlood
  .map((v, i) => {
    const x = (i / (overviewBlood.length - 1)) * 100
    const y = 4 + (1 - (v - overviewBloodMin) / (overviewBloodMax - overviewBloodMin)) * 20
    return `${x},${y}`
  })
  .join(' ')
const overviewBloodArea = `${overviewBloodPoints} 100,28 0,28`

const store = useStore()
const { t } = useI18n()
const localePath = useLocalePath()

// The top bar shows its logo and name once this logo and name have scrolled
// fully under it, and its tabs once the search box and tools have. The margin
// is the bar's height.
const brand = ref<HTMLElement | null>(null)
const tools = ref<HTMLElement | null>(null)
const brandVisible = useLandingBrandVisible()
const toolsVisible = useLandingToolsVisible()
let heroObserver: IntersectionObserver | null = null
onMounted(() => {
  if (!brand.value || !tools.value) return
  heroObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.target === brand.value) brandVisible.value = entry.isIntersecting
        else toolsVisible.value = entry.isIntersecting
      }
    },
    { rootMargin: '-64px 0px 0px 0px' }
  )
  heroObserver.observe(brand.value)
  heroObserver.observe(tools.value)
})
onBeforeUnmount(() => {
  heroObserver?.disconnect()
  brandVisible.value = true
  toolsVisible.value = true
})

// Features data (8 items for even layout: short descriptions, the AI features
// share one item)
const features = [
  {
    name: 'features.search-name',
    description: 'features.search-description',
    icon: LucideSearch,
    iconBg: 'bg-sky-500',
    iconColor: 'text-white',
    route: 'food-search'
  },
  {
    name: 'features.scanner-name',
    description: 'features.scanner-description',
    icon: LucideScanBarcode,
    iconBg: 'bg-sky-500',
    iconColor: 'text-white',
    route: 'barcode-scanner'
  },
  {
    name: 'features.ai-features-name',
    description: 'features.ai-features-description',
    icon: LucideSparkles,
    iconBg: 'bg-sky-500',
    iconColor: 'text-white',
    route: 'ai-calculator'
  },
  {
    name: 'features.calculator-name',
    description: 'features.calculator-description',
    icon: LucideCalculator,
    iconBg: 'bg-sky-500',
    iconColor: 'text-white',
    route: 'phe-calculator'
  },
  {
    name: 'features.diary-name',
    description: 'features.diary-description',
    icon: LucideCalendar,
    iconBg: 'bg-teal-500',
    iconColor: 'text-white',
    route: 'diary'
  },
  {
    name: 'features.diet-report-name',
    description: 'features.diet-report-description',
    icon: LucideBook,
    iconBg: 'bg-teal-500',
    iconColor: 'text-white',
    route: 'diet-report'
  },
  {
    name: 'features.blood-values-name',
    description: 'features.blood-values-description',
    icon: LucideChartLine,
    iconBg: 'bg-teal-500',
    iconColor: 'text-white',
    route: 'blood-values'
  },
  {
    name: 'features.own-food-name',
    description: 'features.own-food-description',
    icon: LucideApple,
    iconBg: 'bg-teal-500',
    iconColor: 'text-white',
    route: 'own-food'
  }
]

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)

// Watchers
watch(userIsAuthenticated, (newVal) => {
  if (newVal) {
    navigateTo(localePath('diary'))
  }
})

const faqItems = Array.from({ length: 5 }, (_, i) => ({
  q: `home.faq.q${i + 1}`,
  a: `home.faq.a${i + 1}`
}))

// FAQPage structured data for search engines (rich results).
useSchemaOrg([
  defineWebPage({ '@type': ['WebPage', 'FAQPage'] }),
  ...faqItems.map((item) =>
    defineQuestion({
      name: () => t(item.q),
      acceptedAnswer: () => t(item.a)
    })
  )
])

useSeoMeta({
  // Resolves via the site's global title template to e.g.
  // "Smart Nutrition App for PKU <sep> PKU Tools" — using the site's own
  // separator so it stays consistent with every other page, and including both
  // the key phrase and the brand (better for SEO than the brand alone).
  title: () => t('app.description'),
  description: () => t('home.description')
})

defineOgImage('Default', {
  title: 'PKU Tools',
  description: () => t('app.description')
})
</script>

<template>
  <div>
    <!-- Logo, name and food search on top, the app section follows below -->
    <div class="pt-2 pb-7 sm:px-6 sm:pt-14 sm:pb-10 lg:px-8 lg:pt-12">
      <!-- Leads where the top bar's logo leads, as it takes that logo's place -->
      <div ref="brand" class="flex justify-center">
        <NuxtLink
          :to="userIsAuthenticated ? $localePath('diary') : $localePath('index')"
          class="flex items-center gap-3 sm:gap-4"
        >
          <img class="h-10 w-10 sm:h-12 sm:w-12" src="~/assets/pkutools-logo.svg" alt="" />
          <span
            class="text-3xl font-medium tracking-tight text-gray-900 dark:text-white sm:text-4xl"
          >
            PKU Tools
          </span>
        </NuxtLink>
      </div>
      <div ref="tools" class="mx-auto mt-8 max-w-xl sm:mt-10">
        <FoodSearchBar />
      </div>
      <div class="mt-11 flex justify-center sm:mt-18">
        <NuxtLink
          :to="{ hash: '#more' }"
          :aria-label="$t('common.more')"
          :title="$t('common.more')"
          class="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 hover:bg-black/5 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
        >
          <LucideChevronDown class="h-6 w-6" aria-hidden="true" />
        </NuxtLink>
      </div>
    </div>

    <div
      id="more"
      class="w-screen ml-[calc(50%-50vw)] scroll-mt-16 bg-white dark:bg-gray-900 py-14 sm:py-20"
    >
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="mx-auto max-w-2xl text-center">
          <h1 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
            {{ $t('app.description') }}
          </h1>
          <p class="mt-4 text-lg leading-8 text-gray-600 dark:text-gray-400">
            {{ $t('home.description') }}
          </p>
        </div>
      </div>
      <div class="mt-12 flex justify-center px-6 sm:mt-16 lg:px-8">
        <AppDemo />
      </div>
      <div class="mt-6 flex justify-center px-6">
        <a
          href="https://www.youtube.com/shorts/-bfcvdJ-k1A"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-2 rounded-full bg-sky-500 px-3 py-1.5 text-sm font-semibold text-white shadow-xs hover:bg-sky-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-sky-500 dark:shadow-none dark:hover:bg-sky-400 dark:focus-visible:outline-sky-500"
        >
          <LucidePlay class="h-4 w-4" aria-hidden="true" />
          {{ $t('home.see-in-action') }}
        </a>
      </div>
      <div class="mx-auto max-w-7xl px-6 lg:px-8">
        <div class="mx-auto mt-16 max-w-2xl sm:mt-20 lg:max-w-4xl">
          <ul
            role="list"
            class="grid max-w-xl grid-cols-1 gap-x-8 gap-y-10 lg:max-w-none lg:grid-cols-2 lg:gap-y-16"
          >
            <li v-for="feature in features" :key="feature.name">
              <NuxtLink :to="$localePath(feature.route)" class="relative block h-full pl-16">
                <div class="text-base font-semibold leading-7 text-gray-900 dark:text-white">
                  <div
                    class="absolute left-0 top-0 flex h-10 w-10 items-center justify-center rounded-lg"
                    :class="feature.iconBg"
                  >
                    <component
                      :is="feature.icon"
                      class="h-6 w-6"
                      :class="feature.iconColor"
                      aria-hidden="true"
                    />
                  </div>
                  {{ $t(feature.name) }}
                </div>
                <div class="mt-2 text-base leading-7 text-gray-600 dark:text-gray-400">
                  {{ $t(feature.description) }}
                </div>
              </NuxtLink>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div class="w-screen ml-[calc(50%-50vw)] pt-14 sm:pt-20 pb-10 sm:pb-14">
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="mx-auto max-w-2xl text-center">
          <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
            {{ $t('home.compare') }}
          </h2>
          <p class="mt-4 text-lg leading-8 text-gray-600 dark:text-gray-400">
            {{ $t('home.compare-desc') }}
          </p>
        </div>
        <div
          class="mt-12 -mx-6 overflow-hidden bg-white shadow-sm ring-1 ring-gray-900/8 dark:bg-gray-900 dark:ring-white/10 sm:mx-auto sm:mt-16 sm:max-w-2xl sm:rounded-2xl"
        >
          <div
            class="grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-gray-50 px-4 py-3 dark:bg-gray-800/60 sm:px-6"
          >
            <span
              class="min-w-0 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
            >
              {{ $t('home.compare-before') }}
            </span>
            <span class="w-5" aria-hidden="true" />
            <span
              class="min-w-0 text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400"
            >
              {{ $t('home.compare-after') }}
            </span>
          </div>
          <div class="divide-y divide-gray-100 dark:divide-white/10">
            <NuxtLink
              v-for="row in compareRows"
              :key="row.before"
              :to="$localePath(row.route)"
              class="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-4 transition-colors hover:bg-gray-50 dark:hover:bg-white/5 sm:px-6"
            >
              <div class="flex min-w-0 items-center gap-2 sm:gap-3">
                <span
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 dark:bg-gray-800 sm:h-9 sm:w-9"
                >
                  <component
                    :is="row.beforeIcon"
                    class="h-4 w-4 text-gray-400 dark:text-gray-500 sm:h-5 sm:w-5"
                    aria-hidden="true"
                  />
                </span>
                <span
                  class="min-w-0 text-sm font-medium leading-tight text-gray-500 dark:text-gray-400"
                >
                  {{ $t(row.before) }}
                </span>
              </div>
              <span class="flex items-center justify-center">
                <LucideArrowRight
                  class="h-5 w-5 shrink-0 text-gray-300 dark:text-gray-600"
                  aria-hidden="true"
                />
                <span class="sr-only">{{ $t('home.compare-replaced') }}</span>
              </span>
              <div class="flex min-w-0 items-center gap-2 sm:gap-3">
                <span
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500 sm:h-9 sm:w-9"
                >
                  <component
                    :is="row.afterIcon"
                    class="h-4 w-4 text-white sm:h-5 sm:w-5"
                    aria-hidden="true"
                  />
                </span>
                <span
                  class="min-w-0 text-sm font-semibold leading-tight text-gray-900 dark:text-white"
                >
                  {{ $t(row.after) }}
                </span>
              </div>
            </NuxtLink>
          </div>
        </div>
      </div>
    </div>

    <div class="w-screen ml-[calc(50%-50vw)] py-10 sm:py-14">
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="grid items-center gap-x-10 gap-y-12 lg:grid-cols-2">
          <div class="order-2 lg:order-1">
            <div
              class="relative mx-auto max-w-sm rounded-2xl bg-linear-to-br from-sky-500/10 to-teal-500/10 dark:from-sky-400/10 dark:to-teal-400/10 p-6 ring-1 ring-inset ring-sky-500/20 dark:ring-sky-400/20"
            >
              <div class="flex items-center justify-between gap-3">
                <div
                  class="grid h-20 w-20 shrink-0 grid-cols-2 grid-rows-2 gap-1.5 place-items-center rounded-xl bg-white dark:bg-gray-900 p-2 shadow-sm ring-1 ring-gray-900/5 dark:ring-white/10"
                >
                  <component
                    :is="tool.icon"
                    v-for="tool in pheTools"
                    :key="tool.name"
                    class="h-6 w-6 text-sky-500"
                    aria-hidden="true"
                  />
                </div>
                <LucideArrowRight class="h-6 w-6 text-gray-400 shrink-0" aria-hidden="true" />
                <div
                  class="flex h-20 flex-1 items-center justify-center rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-900/5 dark:ring-white/10 relative"
                >
                  <span class="text-lg font-bold text-gray-900 dark:text-white">
                    {{ $t('home.phe-anywhere-badge') }}
                  </span>
                  <LucideSparkles
                    class="absolute -top-2 -right-2 h-5 w-5 text-amber-400"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>
          </div>
          <div class="order-1 lg:order-2 text-center lg:text-left">
            <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
              {{ $t('home.phe-anywhere') }}
            </h2>
            <p class="mt-4 text-lg leading-8 text-gray-600 dark:text-gray-400">
              {{ $t('home.phe-anywhere-desc') }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <div class="w-screen ml-[calc(50%-50vw)] pt-10 sm:pt-14 pb-10 sm:pb-14">
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="grid items-center gap-x-10 gap-y-12 lg:grid-cols-2">
          <div class="text-center lg:text-left">
            <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
              {{ $t('home.weight-photo') }}
            </h2>
            <p class="mt-4 text-lg leading-8 text-gray-600 dark:text-gray-400">
              {{ $t('home.weight-photo-desc') }}
            </p>
          </div>
          <div>
            <div
              class="relative mx-auto max-w-sm rounded-2xl bg-linear-to-br from-teal-500/10 to-sky-500/10 dark:from-teal-400/10 dark:to-sky-400/10 p-6 ring-1 ring-inset ring-teal-500/20 dark:ring-teal-400/20"
            >
              <div class="flex items-center justify-between gap-3">
                <div
                  class="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-900/5 dark:ring-white/10"
                >
                  <LucideCamera
                    class="h-9 w-9 text-gray-700 dark:text-gray-200"
                    aria-hidden="true"
                  />
                </div>
                <LucideArrowRight class="h-6 w-6 text-gray-400 shrink-0" aria-hidden="true" />
                <div
                  class="flex h-20 flex-1 items-center justify-center rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-900/5 dark:ring-white/10 relative"
                >
                  <span class="text-xl font-bold text-gray-900 dark:text-white">
                    {{ $t('home.weight-photo-badge') }}
                  </span>
                  <LucideSparkles
                    class="absolute -top-2 -right-2 h-5 w-5 text-amber-400"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="w-screen ml-[calc(50%-50vw)] py-10 sm:py-14">
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="grid items-center gap-x-10 gap-y-12 lg:grid-cols-2">
          <div class="order-2 lg:order-1">
            <div
              class="mx-auto w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 p-5 sm:p-6 ring-1 ring-gray-900/5 dark:ring-white/10 text-left"
            >
              <!-- A saved food, with where its values came from -->
              <div
                class="flex items-center gap-3 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-3 ring-1 ring-gray-900/5 dark:ring-white/5"
              >
                <span class="text-lg" aria-hidden="true">🍽</span>
                <span class="text-sm font-medium text-gray-900 dark:text-white">
                  {{
                    $t('food-search.value-source', { source: $t('food-search.source-ai-label') })
                  }}
                </span>
              </div>

              <!-- The correction it is offered, in the colours the app uses -->
              <div
                class="mt-3 flex items-start gap-2 rounded-lg bg-sky-50 dark:bg-sky-950/50 px-3 py-3 ring-1 ring-gray-900/5 dark:ring-white/5"
              >
                <LucideSparkles class="mt-0.5 h-4 w-4 shrink-0 text-sky-500" aria-hidden="true" />
                <p class="text-sm text-gray-700 dark:text-gray-300">
                  {{ $t('home.type-check-suggestion') }}
                </p>
              </div>
            </div>
          </div>
          <div class="order-1 lg:order-2 text-center lg:text-left">
            <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
              {{ $t('home.type-check') }}
            </h2>
            <p class="mt-4 text-lg leading-8 text-gray-600 dark:text-gray-400">
              {{ $t('home.type-check-desc') }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <div class="w-screen ml-[calc(50%-50vw)] py-10 sm:py-14">
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="grid items-center gap-x-10 gap-y-12 lg:grid-cols-2">
          <div class="text-center lg:text-left">
            <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
              {{ $t('home.diet-mgmt') }}
            </h2>
            <p class="mt-4 text-lg leading-8 text-gray-600 dark:text-gray-400">
              {{ $t('home.diet-mgmt-desc') }}
            </p>
          </div>
          <div
            class="mx-auto w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 p-5 sm:p-6 ring-1 ring-gray-900/5 dark:ring-white/10 text-left"
          >
            <div
              class="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
            >
              <LucideSparkles class="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>{{ $t('home.diet-mgmt-suggestions') }}</span>
            </div>
            <div class="mt-3 flex flex-wrap gap-2">
              <button
                v-for="entry in suggestionsDemo"
                :key="entry.nameKey"
                type="button"
                class="rounded-full bg-black/5 dark:bg-white/15 px-3 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-300 shadow-xs hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                {{ entry.emoji }} {{ $t(entry.nameKey) }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="w-screen ml-[calc(50%-50vw)] pt-10 sm:pt-14 pb-14 sm:pb-20">
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="grid items-center gap-x-10 gap-y-12 lg:grid-cols-2">
          <div class="order-2 lg:order-1">
            <div
              class="relative mx-auto max-w-md rounded-2xl bg-white dark:bg-gray-900 p-5 sm:p-6 ring-1 ring-gray-900/5 dark:ring-white/10"
            >
              <div class="space-y-3">
                <div
                  class="flex items-center gap-3 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-3 ring-1 ring-gray-900/5 dark:ring-white/5"
                >
                  <LucideCalendar class="h-5 w-5 shrink-0 text-sky-500" aria-hidden="true" />
                  <span class="text-sm font-medium text-gray-900 dark:text-white shrink-0">
                    {{ $t('diary.title') }}
                  </span>
                  <div
                    class="flex-1 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden"
                  >
                    <div
                      class="h-full rounded-full bg-sky-500"
                      :style="{ width: (overviewDiaryTotal / overviewDiaryLimit) * 100 + '%' }"
                    />
                  </div>
                  <span
                    class="text-xs font-medium text-gray-500 dark:text-gray-400 shrink-0 tabular-nums"
                  >
                    {{ overviewDiaryTotal }}/{{ overviewDiaryLimit }}
                  </span>
                </div>

                <div
                  class="flex items-center gap-3 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-3 ring-1 ring-gray-900/5 dark:ring-white/5"
                >
                  <LucideBook class="h-5 w-5 shrink-0 text-sky-500" aria-hidden="true" />
                  <span class="text-sm font-medium text-gray-900 dark:text-white shrink-0">
                    {{ $t('diet-report.title') }}
                  </span>
                  <div class="flex flex-1 items-end gap-1 h-7">
                    <div
                      v-for="(bar, i) in overviewDietBars"
                      :key="i"
                      class="flex-1 rounded-sm bg-sky-400 dark:bg-sky-500"
                      :style="{ height: (bar / overviewDietMax) * 100 + '%' }"
                    />
                  </div>
                </div>

                <div
                  class="flex items-center gap-3 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-3 ring-1 ring-gray-900/5 dark:ring-white/5"
                >
                  <LucideChartLine class="h-5 w-5 shrink-0 text-sky-500" aria-hidden="true" />
                  <span class="text-sm font-medium text-gray-900 dark:text-white shrink-0">
                    {{ $t('blood-values.title') }}
                  </span>
                  <svg
                    viewBox="0 0 100 28"
                    class="h-7 flex-1 text-sky-500"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="overview-blood-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stop-color="currentColor" stop-opacity="0.25" />
                        <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
                      </linearGradient>
                    </defs>
                    <polygon :points.attr="overviewBloodArea" fill="url(#overview-blood-grad)" />
                    <polyline
                      :points.attr="overviewBloodPoints"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      vector-effect="non-scaling-stroke"
                    />
                  </svg>
                </div>
              </div>
            </div>
          </div>
          <div class="order-1 lg:order-2 text-center lg:text-left">
            <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
              {{ $t('home.insights') }}
            </h2>
            <p class="mt-4 text-lg leading-8 text-gray-600 dark:text-gray-400">
              {{ $t('home.insights-desc') }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <div
      class="w-screen ml-[calc(50%-50vw)] bg-white dark:bg-gray-900 pt-14 sm:pt-20 pb-14 sm:pb-20"
    >
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <div class="mx-auto max-w-2xl text-center">
          <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
            {{ $t('home.trust') }}
          </h2>
          <p class="mt-6 text-lg leading-8 text-gray-600 dark:text-gray-400">
            {{ $t('home.about-description') }}
          </p>
        </div>
        <div
          class="mx-auto mt-12 grid max-w-xl grid-cols-1 gap-10 sm:mt-16 sm:max-w-none sm:grid-cols-3"
        >
          <div class="text-center">
            <div class="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500">
              <LucideCode class="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <h3 class="mt-5 text-base font-semibold leading-7 text-gray-900 dark:text-white">
              {{ $t('home.trust-open') }}
            </h3>
            <p class="mt-2 text-base leading-7 text-gray-600 dark:text-gray-400">
              {{ $t('home.trust-open-desc') }}
            </p>
            <a
              href="https://github.com/andrereus/pkutools-3"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-sky-500 hover:text-sky-600"
            >
              {{ $t('home.trust-open-link') }} <span aria-hidden="true">→</span>
            </a>
          </div>
          <div class="text-center">
            <div class="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500">
              <LucideHeart class="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <h3 class="mt-5 text-base font-semibold leading-7 text-gray-900 dark:text-white">
              {{ $t('home.trust-independent') }}
            </h3>
            <p class="mt-2 text-base leading-7 text-gray-600 dark:text-gray-400">
              {{ $t('home.trust-independent-desc') }}
            </p>
          </div>
          <div class="text-center">
            <div class="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500">
              <LucideShieldCheck class="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <h3 class="mt-5 text-base font-semibold leading-7 text-gray-900 dark:text-white">
              {{ $t('home.trust-private') }}
            </h3>
            <p class="mt-2 text-base leading-7 text-gray-600 dark:text-gray-400">
              {{ $t('home.trust-private-desc') }}
            </p>
            <NuxtLink
              :to="$localePath('privacy-policy')"
              class="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-sky-500 hover:text-sky-600"
            >
              {{ $t('home.trust-private-link') }} <span aria-hidden="true">→</span>
            </NuxtLink>
          </div>
        </div>
      </div>
    </div>

    <div class="w-screen ml-[calc(50%-50vw)] py-8 sm:py-14">
      <div class="mx-auto max-w-5xl px-6 lg:px-8">
        <TiersCard />
      </div>
    </div>

    <div
      class="w-screen ml-[calc(50%-50vw)] bg-white dark:bg-gray-900 pt-14 sm:pt-20 pb-10 sm:pb-12"
    >
      <div class="mx-auto max-w-2xl px-6 lg:px-8 text-center">
        <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
          {{ $t('home.signin') }}
        </h2>
        <p class="mx-auto mt-6 max-w-xl text-lg leading-8 text-gray-600 dark:text-gray-400">
          {{ $t('home.signin-desc') }}
        </p>
        <div
          v-if="!userIsAuthenticated"
          class="mt-8 flex flex-col items-center gap-4 sm:flex-row sm:justify-center"
        >
          <NuxtLink
            :to="$localePath('sign-in')"
            class="rounded-full bg-sky-500 px-3 py-1.5 text-sm font-semibold text-white shadow-xs hover:bg-sky-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-sky-500 dark:shadow-none dark:hover:bg-sky-400 dark:focus-visible:outline-sky-500"
          >
            {{ $t('sign-in.title') }}
          </NuxtLink>
        </div>
      </div>
    </div>

    <div
      class="w-screen ml-[calc(50%-50vw)] bg-white dark:bg-gray-900 pt-10 sm:pt-12 pb-14 sm:pb-20"
    >
      <div class="mx-auto max-w-2xl px-6 lg:px-8 text-center">
        <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
          {{ $t('home.install') }}
        </h2>
        <p class="mx-auto mt-6 max-w-xl text-lg leading-8 text-gray-600 dark:text-gray-400">
          {{ $t('home.install-desc') }}
        </p>
        <div class="mt-6 flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
          <NuxtLink
            :to="$localePath({ name: 'help', query: { faq: 'install' } })"
            class="rounded-full bg-sky-500 px-3 py-1.5 text-sm font-semibold text-white shadow-xs hover:bg-sky-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-sky-500 dark:shadow-none dark:hover:bg-sky-400 dark:focus-visible:outline-sky-500"
          >
            {{ $t('app.install') }}
          </NuxtLink>
        </div>
      </div>
    </div>

    <div class="pt-14 sm:pt-20 pb-14 sm:pb-20">
      <div class="mx-auto max-w-3xl px-6 lg:px-8">
        <h2
          class="text-center text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl"
        >
          {{ $t('home.faq.title') }}
        </h2>
        <div class="mt-10">
          <FaqAccordion :items="faqItems" />
        </div>
        <div class="mt-10 text-center">
          <NuxtLink
            :to="$localePath('help')"
            class="rounded-full bg-black/5 dark:bg-white/15 px-3 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-300 shadow-xs hover:bg-black/10 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
          >
            {{ $t('home.faq.more') }} <span aria-hidden="true">→</span>
          </NuxtLink>
        </div>
      </div>
    </div>

    <div class="pt-10 sm:pt-12 pb-8 sm:pb-10">
      <div class="mx-auto max-w-2xl px-6 lg:px-8 text-center">
        <h2 class="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">
          {{ $t('home.social') }}
        </h2>
        <div class="mt-6 flex flex-row items-center gap-4 justify-center">
          <a
            href="https://www.facebook.com/pkutools"
            target="_blank"
            rel="noopener noreferrer"
            class="text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
          >
            <span class="sr-only">Facebook</span>
            <svg fill="currentColor" viewBox="0 0 24 24" class="size-8" aria-hidden="true">
              <path
                fill-rule="evenodd"
                d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z"
                clip-rule="evenodd"
              />
            </svg>
          </a>
          <a
            href="https://www.youtube.com/@pkutools"
            target="_blank"
            rel="noopener noreferrer"
            class="text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
          >
            <span class="sr-only">YouTube</span>
            <svg fill="currentColor" viewBox="0 0 24 24" class="size-8" aria-hidden="true">
              <path
                fill-rule="evenodd"
                d="M19.812 5.418c.861.23 1.538.907 1.768 1.768C21.998 8.746 22 12 22 12s0 3.255-.418 4.814a2.504 2.504 0 0 1-1.768 1.768c-1.56.419-7.814.419-7.814.419s-6.255 0-7.814-.419a2.505 2.505 0 0 1-1.768-1.768C2 15.255 2 12 2 12s0-3.255.417-4.814a2.507 2.507 0 0 1 1.768-1.768C5.744 5 11.998 5 11.998 5s6.255 0 7.814.418ZM15.194 12 10 15V9l5.194 3Z"
                clip-rule="evenodd"
              />
            </svg>
          </a>
        </div>
      </div>
    </div>
  </div>
</template>
