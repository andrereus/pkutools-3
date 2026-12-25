<script setup lang="ts">
import { useStore } from '../stores/index'
import {
  LucideCircleUser,
  LucideUser,
  LucideHouse,
  LucideSearch,
  LucideCalculator,
  LucideScanBarcode,
  LucideApple,
  LucideBook,
  LucideLogIn,
  LucideLogOut,
  LucideSettings,
  LucideLifeBuoy,
  LucideInfo,
  LucideCalendar,
  LucideChartLine,
  LucidePlus,
  LucideSparkles,
  LucideNewspaper,
  LucideBell,
  LucideShield
} from '@lucide/vue'

const store = useStore()
const { locale, locales, setLocale } = useI18n()
const route = useRoute()
const localePath = useLocalePath()
const getRouteBaseName = useRouteBaseName()

// The landing page shows the logo and app name above its search box, and the
// tools below it. The bar shows its own logo and name, and on desktop its tabs,
// only once those have scrolled out of view.
const isLandingPage = computed(() => getRouteBaseName(route) === 'index')
const landingBrandVisible = useLandingBrandVisible()
const landingToolsVisible = useLandingToolsVisible()
const showBarBrand = computed(() => !isLandingPage.value || !landingBrandVisible.value)
const showBarTabs = computed(() => !isLandingPage.value || !landingToolsVisible.value)

// At the very top of the landing page the bar has no glass, so its buttons sit
// on the search section. The glass returns as soon as the page scrolls under it.
const pageAtTop = ref(true)
const updatePageAtTop = () => {
  pageAtTop.value = window.scrollY <= 0
}
const flatBar = computed(() => isLandingPage.value && pageAtTop.value)

// The bottom navigation steps aside while the keyboard is up, so it never sits
// on top of the keyboard
const keyboardOpen = useKeyboardOpen()

// The shared notification and confirmation state, which the toast and the
// confirm dialog at the end of the layout show for every page
const notifications = useNotifications()
const confirm = useConfirm()

// Reactive state
const showCookieBanner = ref(false)

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)
const userPhotoUrl = computed(() => (store.user ? store.user.photoUrl : null))
const user = computed(() => store.user)

const pageDirection = usePageDirection()
const toolPageShown = useToolPageShown()
const showToolSwitcher = computed(() => userIsAuthenticated.value && toolPageShown.value)
const pinToolSwitcher = (el: Element) => {
  // The tool switcher's root is an HTML element.
  if (pageDirection.value) pinLeavingElement(el as HTMLElement)
}

interface NavItem {
  name: string
  icon: keyof typeof iconMap
  route: string
}

const navigation = computed((): NavItem[] => {
  return [
    { name: 'app.start', icon: 'LucideHouse', route: 'index' },
    { name: 'food-search.title', icon: 'LucideSearch', route: 'food-search' },
    { name: 'barcode-scanner.title', icon: 'LucideScanBarcode', route: 'barcode-scanner' },
    { name: 'ai-calculator.title', icon: 'LucideSparkles', route: 'ai-calculator' },
    { name: 'phe-calculator.title', icon: 'LucideCalculator', route: 'phe-calculator' },
    { name: 'diary.title', icon: 'LucideCalendar', route: 'diary' },
    { name: 'diet-report.title', icon: 'LucideBook', route: 'diet-report' },
    { name: 'blood-values.title', icon: 'LucideChartLine', route: 'blood-values' },
    { name: 'own-food.title', icon: 'LucideApple', route: 'own-food' }
  ]
})

// Built from the same rule the news page applies, so a dot always corresponds
// to something the page will actually show. Notes reduce to one revision here
// rather than the whole changelog, which every page would otherwise carry.
const { hasUnread } = useNewsBadge()

const tabNavigation = computed((): NavItem[] => {
  if (userIsAuthenticated.value) {
    return [
      { name: 'home.title', icon: 'LucideHouse', route: 'diary' },
      { name: 'diet-report.tab-title', icon: 'LucideBook', route: 'diet-report' },
      {
        name: 'common.add',
        icon: 'LucidePlus',
        route: store.settings.preferredTool || 'food-search'
      },
      { name: 'blood-values.tab-title', icon: 'LucideChartLine', route: 'blood-values' },
      { name: 'own-food.tab-title', icon: 'LucideApple', route: 'own-food' }
    ]
  } else {
    return [
      { name: 'home.title', icon: 'LucideHouse', route: 'index' },
      { name: 'app.search', icon: 'LucideSearch', route: 'food-search' },
      { name: 'app.scanner', icon: 'LucideScanBarcode', route: 'barcode-scanner' },
      { name: 'app.ai-calculator', icon: 'LucideSparkles', route: 'ai-calculator' },
      { name: 'app.calculator', icon: 'LucideCalculator', route: 'phe-calculator' }
    ]
  }
})

const userNavigation = computed((): NavItem[] => {
  return [
    { name: 'settings.title', icon: 'LucideSettings', route: 'settings' },
    { name: 'news.title', icon: 'LucideNewspaper', route: 'news' },
    { name: 'help.title', icon: 'LucideLifeBuoy', route: 'help' },
    { name: 'imprint.title', icon: 'LucideInfo', route: 'imprint' },
    { name: 'terms.title', icon: 'LucideInfo', route: 'terms-of-service' },
    { name: 'privacy-policy.title', icon: 'LucideInfo', route: 'privacy-policy' }
  ]
})

const footerNavigation = computed(() => {
  return {
    tools: [
      { name: 'food-search.title', route: 'food-search' },
      { name: 'barcode-scanner.title', route: 'barcode-scanner' },
      { name: 'ai-calculator.title', route: 'ai-calculator' },
      { name: 'phe-calculator.title', route: 'phe-calculator' }
    ],
    features: [
      { name: 'diary.title', route: 'diary' },
      { name: 'diet-report.title', route: 'diet-report' },
      { name: 'blood-values.title', route: 'blood-values' }
    ],
    account: [
      { name: 'sign-in.title', route: 'sign-in' },
      { name: 'own-food.title', route: 'own-food' },
      { name: 'settings.title', route: 'settings' }
    ],
    about: [
      { name: 'app.start', route: 'index' },
      { name: 'news.title', route: 'news' },
      { name: 'help.title', route: 'help' },
      { name: 'imprint.title', route: 'imprint' },
      { name: 'terms.title', route: 'terms-of-service' },
      { name: 'privacy-policy.title', route: 'privacy-policy' }
    ]
  }
})

// The tabs and the menus compare the path alone, so a page opened with a query
// or hash, such as Food Search with ?q=, still marks its entry
const isTabActive = computed(() => (item: { route: string }) => {
  // The Home tab covers the start page and the diary
  const homeRoutes = [localePath('index'), localePath('diary')]
  if (homeRoutes.includes(route.path) && homeRoutes.includes(localePath(item.route))) {
    return true
  }
  // Signed in, the Add tab covers the four tools
  if (userIsAuthenticated.value) {
    const addTabRoutes = [
      localePath('food-search'),
      localePath('barcode-scanner'),
      localePath('phe-calculator'),
      localePath('ai-calculator')
    ]
    if (addTabRoutes.includes(route.path) && addTabRoutes.includes(localePath(item.route))) {
      return true
    }
  }
  // Every other tab is active on its own page only
  return route.path === localePath(item.route)
})

// Methods
const signOut = () => {
  store.signOut()
}

onMounted(() => {
  store.checkAuthState()

  // Remove old local storage items
  const oldItems = ['vuetifyThemeDark', 'vuetifyThemeFromDevice', 'vuetifyCurrentTheme']
  oldItems.forEach((item) => {
    if (localStorage.getItem(item)) {
      localStorage.removeItem(item)
    }
  })

  // Set showCookieBanner based on localStorage
  showCookieBanner.value = !localStorage.getItem('cookie_consent')

  updatePageAtTop()
  window.addEventListener('scroll', updatePageAtTop, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', updatePageAtTop)
})

// Onboarding check for every sign-in path, including the in-page buttons and
// the silent onAuthStateChanged restore. Gated on settingsLoaded: a check
// against a single settings field cannot work, because for a new user the local
// default and the empty snapshot are both null, so nothing ever changes.
watch(
  () => [store.settingsLoaded, store.settings] as const,
  ([settingsLoaded, settings]) => {
    if (!store.user || !settingsLoaded) return
    // Legacy users may have consent without gettingStartedCompleted (and older
    // accounts without healthDataConsentDate), so either flag counts as done.
    if (settings.healthDataConsent === true || settings.gettingStartedCompleted === true) return

    const currentPath = route.path
    if (
      !currentPath.includes('getting-started') &&
      !currentPath.includes('erste-schritte') &&
      !currentPath.includes('primeros-pasos') &&
      !currentPath.includes('premiers-pas')
    ) {
      navigateTo(localePath('getting-started'))
    }
  }
)

// Add an icon map to reference the actual icon components
const iconMap = {
  LucideHouse,
  LucideSearch,
  LucideCalculator,
  LucideScanBarcode,
  LucideApple,
  LucideBook,
  LucideSettings,
  LucideLifeBuoy,
  LucideInfo,
  LucideCalendar,
  LucideChartLine,
  LucidePlus,
  LucideSparkles,
  LucideNewspaper,
  LucideShield
}

const handleCookieConsent = (consent: 'yes' | 'no') => {
  if (window.posthog) {
    window.posthog.set_config({ persistence: consent === 'yes' ? 'localStorage+cookie' : 'memory' })
  }
  localStorage.setItem('cookie_consent', consent)
  showCookieBanner.value = false
}
</script>

<template>
  <div class="min-h-screen flex flex-col app-container-safe-area dark:text-white">
    <div
      as="nav"
      class="fixed top-0 left-0 right-0 z-50 liquid-glass-top"
      :class="{ 'liquid-glass-top-flat': flatBar }"
      style="padding-left: env(safe-area-inset-left); padding-right: env(safe-area-inset-right)"
    >
      <div class="mx-auto max-w-7xl px-2 sm:px-4 lg:px-8">
        <div class="relative flex h-16 justify-between">
          <div class="relative inset-y-0 left-0 flex items-center">
            <HeadlessMenu as="div" class="relative">
              <div>
                <HeadlessMenuButton
                  class="relative rounded-full p-1 text-gray-600 hover:text-black focus:outline-hidden focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 dark:text-gray-200 dark:hover:text-white cursor-pointer"
                >
                  <span class="absolute -inset-1.5" />
                  <span class="sr-only">{{ $t('app.main-menu') }}</span>
                  <LucideMenu class="h-6 w-6" aria-hidden="true" />
                </HeadlessMenuButton>
              </div>
              <transition
                enter-active-class="transition ease-out duration-200"
                enter-from-class="transform opacity-0 scale-95"
                enter-to-class="transform opacity-100 scale-100"
                leave-active-class="transition ease-in duration-75"
                leave-from-class="transform opacity-100 scale-100"
                leave-to-class="transform opacity-0 scale-95"
              >
                <HeadlessMenuItems
                  class="liquid-glass absolute left-0 z-10 mt-4 w-64 origin-top-left overflow-hidden rounded-xl py-1 focus:outline-hidden"
                >
                  <HeadlessMenuItem
                    v-for="item in navigation"
                    :key="item.name"
                    v-slot="{ active, close }"
                  >
                    <a
                      :class="[
                        active ? 'bg-black/5 dark:bg-white/10' : '',
                        route.path === $localePath(item.route) ? 'bg-black/5 dark:bg-white/10' : '',
                        'group flex items-center px-6 py-3 text-gray-700 cursor-pointer dark:text-gray-300'
                      ]"
                      @click.prevent="
                        () => {
                          navigateTo($localePath(item.route))
                          close()
                        }
                      "
                    >
                      <component
                        :is="iconMap[item.icon]"
                        class="mr-3 h-5 w-5 text-gray-700 group-hover:text-gray-500 dark:text-gray-300 dark:group-hover:text-gray-300"
                        aria-hidden="true"
                      />{{ $t(item.name) }}
                    </a>
                  </HeadlessMenuItem>
                </HeadlessMenuItems>
              </transition>
            </HeadlessMenu>
          </div>

          <div class="flex flex-1 items-stretch justify-start ml-3">
            <NuxtLink
              :to="userIsAuthenticated ? $localePath('diary') : $localePath('index')"
              class="flex shrink-0 items-center transition-opacity duration-200"
              :class="showBarBrand ? 'opacity-100' : 'opacity-0'"
              :inert="!showBarBrand"
            >
              <img class="h-8 w-auto mr-3" src="~/assets/pkutools-logo.svg" alt="PKU Tools Logo" />
              <span class="dark:text-white">PKU Tools</span>
            </NuxtLink>
          </div>

          <div
            class="absolute inset-y-0 right-0 flex items-center pr-2 sm:static sm:inset-auto sm:ml-6 sm:pr-0"
          >
            <HeadlessMenu as="div" class="relative ml-2">
              <div>
                <HeadlessMenuButton
                  class="relative rounded-full p-1 text-gray-600 hover:text-black focus:outline-hidden focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 uppercase dark:text-gray-200 dark:hover:text-white mr-2 cursor-pointer"
                >
                  {{ locale }}
                </HeadlessMenuButton>
              </div>
              <transition
                enter-active-class="transition ease-out duration-200"
                enter-from-class="transform opacity-0 scale-95"
                enter-to-class="transform opacity-100 scale-100"
                leave-active-class="transition ease-in duration-75"
                leave-from-class="transform opacity-100 scale-100"
                leave-to-class="transform opacity-0 scale-95"
              >
                <HeadlessMenuItems
                  class="liquid-glass absolute right-0 z-10 mt-4 w-40 origin-top-right overflow-hidden rounded-xl py-1 focus:outline-hidden"
                >
                  <HeadlessMenuItem
                    v-for="localeItem in locales"
                    :key="localeItem.code"
                    v-slot="{ active, close }"
                  >
                    <a
                      :class="[
                        active ? 'bg-black/5 dark:bg-white/10' : '',
                        locale === localeItem.code ? 'bg-black/5 dark:bg-white/10' : '',
                        'block px-6 py-3 text-gray-700 cursor-pointer dark:text-gray-300'
                      ]"
                      @click.prevent="
                        () => {
                          setLocale(localeItem.code)
                          close()
                        }
                      "
                    >
                      {{ localeItem.name }}
                    </a>
                  </HeadlessMenuItem>
                </HeadlessMenuItems>
              </transition>
            </HeadlessMenu>

            <NuxtLink
              :to="$localePath('news')"
              class="relative mr-2 rounded-full p-1 text-gray-600 hover:text-black focus:outline-hidden focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 dark:text-gray-200 dark:hover:text-white"
            >
              <span class="sr-only">
                {{ hasUnread ? $t('news.title-unread') : $t('news.title') }}
              </span>
              <LucideBell class="h-6 w-6" aria-hidden="true" />
              <span
                v-if="hasUnread"
                class="absolute right-0 top-0 h-2 w-2 rounded-full bg-sky-500"
                aria-hidden="true"
              />
            </NuxtLink>

            <HeadlessMenu as="div" class="relative ml-1.5">
              <div>
                <HeadlessMenuButton
                  class="relative flex rounded-full text-sm focus:outline-hidden focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 cursor-pointer"
                >
                  <span class="absolute -inset-1.5" />
                  <span class="sr-only">{{ $t('app.account-menu') }}</span>
                  <!-- Placeholder until the sign-in state is known -->
                  <span
                    v-if="!store.authChecked"
                    class="h-6 w-6 animate-pulse rounded-full bg-black/10 dark:bg-white/15"
                    aria-hidden="true"
                  />
                  <LucideCircleUser
                    v-else-if="!userIsAuthenticated"
                    class="h-6 w-6 dark:text-gray-300"
                    aria-hidden="true"
                  />
                  <LucideUser
                    v-if="userIsAuthenticated && !userPhotoUrl"
                    class="h-6 w-6 dark:text-gray-300"
                    aria-hidden="true"
                  />
                  <img
                    v-if="userIsAuthenticated && userPhotoUrl"
                    class="h-8 w-8 rounded-full ph-no-capture"
                    :src="userPhotoUrl"
                    :alt="$t('app.profile-picture')"
                  />
                </HeadlessMenuButton>
              </div>
              <transition
                enter-active-class="transition ease-out duration-200"
                enter-from-class="transform opacity-0 scale-95"
                enter-to-class="transform opacity-100 scale-100"
                leave-active-class="transition ease-in duration-75"
                leave-from-class="transform opacity-100 scale-100"
                leave-to-class="transform opacity-0 scale-95"
              >
                <HeadlessMenuItems
                  class="liquid-glass absolute right-0 z-10 mt-4 w-64 origin-top-right divide-y divide-black/5 overflow-hidden rounded-xl focus:outline-hidden dark:divide-white/10"
                >
                  <div class="py-1">
                    <HeadlessMenuItem v-if="!userIsAuthenticated" v-slot="{ active, close }">
                      <a
                        :class="[
                          active ? 'bg-black/5 dark:bg-white/10' : '',
                          'group flex items-center px-6 py-3 text-gray-700 cursor-pointer dark:text-gray-300'
                        ]"
                        @click.prevent="
                          () => {
                            navigateTo($localePath('sign-in'))
                            close()
                          }
                        "
                      >
                        <LucideLogIn
                          class="mr-3 h-5 w-5 text-gray-700 group-hover:text-gray-500 dark:text-gray-300 dark:group-hover:text-gray-300"
                          aria-hidden="true"
                        />{{ $t('sign-in.title') }}
                      </a>
                    </HeadlessMenuItem>
                    <HeadlessMenuItem v-if="userIsAuthenticated" v-slot="{ active, close }">
                      <a
                        :class="[
                          active ? 'bg-black/5 dark:bg-white/10' : '',
                          'group flex items-center px-6 py-3 text-gray-700 cursor-pointer dark:text-gray-300 ph-no-capture'
                        ]"
                        @click.prevent="
                          () => {
                            navigateTo($localePath('settings'))
                            close()
                          }
                        "
                      >
                        <LucideUser
                          class="mr-3 h-5 w-5 text-gray-700 group-hover:text-gray-500 dark:text-gray-300 dark:group-hover:text-gray-300"
                          aria-hidden="true"
                        />{{ user?.name || user?.email }}
                      </a>
                    </HeadlessMenuItem>
                    <HeadlessMenuItem v-if="userIsAuthenticated" v-slot="{ active, close }">
                      <a
                        :class="[
                          active ? 'bg-black/5 dark:bg-white/10' : '',
                          'group flex items-center px-6 py-3 text-gray-700 cursor-pointer dark:text-gray-300'
                        ]"
                        @click.prevent="
                          () => {
                            signOut()
                            close()
                          }
                        "
                      >
                        <LucideLogOut
                          class="mr-3 h-5 w-5 text-gray-700 group-hover:text-gray-500 dark:text-gray-300 dark:group-hover:text-gray-300"
                          aria-hidden="true"
                        />{{ $t('app.signout') }}
                      </a>
                    </HeadlessMenuItem>
                  </div>
                  <div class="py-1">
                    <HeadlessMenuItem
                      v-for="item in userNavigation"
                      :key="item.name"
                      v-slot="{ active, close }"
                    >
                      <a
                        :class="[
                          active ? 'bg-black/5 dark:bg-white/10' : '',
                          route.path === $localePath(item.route)
                            ? 'bg-black/5 dark:bg-white/10'
                            : '',
                          'group flex items-center px-6 py-3 text-gray-700 cursor-pointer dark:text-gray-300'
                        ]"
                        @click.prevent="
                          () => {
                            navigateTo($localePath(item.route))
                            close()
                          }
                        "
                      >
                        <component
                          :is="iconMap[item.icon]"
                          class="mr-3 h-5 w-5 text-gray-700 group-hover:text-gray-500 dark:text-gray-300 dark:group-hover:text-gray-300"
                          aria-hidden="true"
                        />{{ $t(item.name) }}
                        <template v-if="item.route === 'news' && hasUnread">
                          <span class="ml-2 h-2 w-2 rounded-full bg-sky-500" aria-hidden="true" />
                          <span class="sr-only">{{ $t('news.unread-suffix') }}</span>
                        </template>
                      </a>
                    </HeadlessMenuItem>
                  </div>
                </HeadlessMenuItems>
              </transition>
            </HeadlessMenu>
          </div>

          <nav
            class="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 items-center space-x-1 transition-opacity duration-200"
            :class="showBarTabs ? 'opacity-100' : 'opacity-0'"
            :inert="!showBarTabs"
            aria-label="Global"
          >
            <NuxtLink
              v-for="item in tabNavigation"
              :key="item.name"
              :to="$localePath(item.route)"
              :aria-label="$t(item.name)"
              :class="[
                'relative flex items-center justify-center h-12 w-14 rounded-xl transition-all duration-150 ease-out active:scale-95',
                !store.authChecked
                  ? 'pointer-events-none'
                  : item.icon === 'LucidePlus'
                    ? isTabActive(item)
                      ? 'bottom-nav-add liquid-glass-active text-sky-600 dark:text-sky-300'
                      : 'bottom-nav-add text-sky-600 dark:text-sky-300'
                    : isTabActive(item)
                      ? 'liquid-glass-active text-sky-600 dark:text-sky-400'
                      : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10'
              ]"
            >
              <!-- Placeholder until the sign-in state decides which tabs show -->
              <span
                v-if="!store.authChecked"
                class="h-9 w-9 animate-pulse rounded-lg bg-black/5 dark:bg-white/10"
                aria-hidden="true"
              />
              <component
                :is="iconMap[item.icon]"
                v-else
                :class="item.icon === 'LucidePlus' ? 'h-6 w-6' : 'h-5 w-5'"
                :stroke-width="isTabActive(item) ? 2.5 : 2"
                aria-hidden="true"
              />
            </NuxtLink>
          </nav>
        </div>
      </div>
    </div>

    <div class="pb-24 lg:pb-10 grow pt-20 lg:pt-16">
      <main>
        <!-- The tool row is navigation, so it sits closer to the bar than a page's
             own content does -->
        <div
          class="mx-auto max-w-7xl px-4 pb-4 sm:px-6 lg:pb-8 lg:px-8"
          :class="showToolSwitcher ? 'pt-4 lg:pt-8' : 'pt-6 lg:pt-10'"
        >
          <!-- Outside the page, so the tool row stays in place between tools. It
               floats above its reserved space, so it never pushes a sliding page -->
          <div class="relative" :class="{ 'pt-17': showToolSwitcher }">
            <Transition name="page" @before-leave="pinToolSwitcher">
              <ToolSwitcher v-if="showToolSwitcher" class="absolute inset-x-0 top-0" />
            </Transition>
            <slot />
          </div>
        </div>
      </main>
    </div>

    <footer class="bg-white dark:bg-gray-900 hidden xl:block">
      <div class="mx-auto max-w-7xl px-6 py-12 sm:py-12 lg:px-8 lg:py-12">
        <div class="xl:grid xl:grid-cols-3 xl:gap-8">
          <NuxtLink
            :to="userIsAuthenticated ? $localePath('diary') : $localePath('index')"
            class="hidden lg:block"
          >
            <img class="h-8" src="~/assets/pkutools-logo.svg" alt="PKU Tools Logo" />
          </NuxtLink>
          <div class="lg:mt-12 grid grid-cols-2 gap-8 xl:col-span-2 xl:mt-0">
            <div class="md:grid md:grid-cols-2 md:gap-8">
              <div>
                <h3 class="text-sm/6 font-semibold text-gray-900 dark:text-white">
                  {{ $t('footer.tools') }}
                </h3>
                <ul role="list" class="mt-6 space-y-4">
                  <li v-for="item in footerNavigation.tools" :key="item.name">
                    <NuxtLink
                      :to="$localePath(item.route)"
                      class="text-sm/6 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
                      >{{ $t(item.name) }}</NuxtLink
                    >
                  </li>
                </ul>
              </div>
              <div class="mt-10 md:mt-0">
                <h3 class="text-sm/6 font-semibold text-gray-900 dark:text-white">
                  {{ $t('footer.logs') }}
                </h3>
                <ul role="list" class="mt-6 space-y-4">
                  <li v-for="item in footerNavigation.features" :key="item.name">
                    <NuxtLink
                      :to="$localePath(item.route)"
                      class="text-sm/6 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
                      >{{ $t(item.name) }}</NuxtLink
                    >
                  </li>
                </ul>
              </div>
            </div>
            <div class="md:grid md:grid-cols-2 md:gap-8">
              <div>
                <h3 class="text-sm/6 font-semibold text-gray-900 dark:text-white">
                  {{ $t('footer.account') }}
                </h3>
                <ul role="list" class="mt-6 space-y-4">
                  <li v-for="item in footerNavigation.account" :key="item.name">
                    <NuxtLink
                      :to="$localePath(item.route)"
                      class="text-sm/6 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
                      >{{ $t(item.name) }}</NuxtLink
                    >
                  </li>
                </ul>
              </div>
              <div class="mt-10 md:mt-0">
                <h3 class="text-sm/6 font-semibold text-gray-900 dark:text-white">
                  {{ $t('footer.about') }}
                </h3>
                <ul role="list" class="mt-6 space-y-4">
                  <li v-for="item in footerNavigation.about" :key="item.name">
                    <NuxtLink
                      :to="$localePath(item.route)"
                      class="text-sm/6 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
                      >{{ $t(item.name) }}</NuxtLink
                    >
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>

    <!-- Bottom navigation (mobile) -->
    <div
      v-show="!keyboardOpen"
      class="fixed bottom-0 left-0 right-0 z-50 lg:hidden"
      style="padding-bottom: env(safe-area-inset-bottom)"
    >
      <div class="flex justify-center px-4 pb-2">
        <nav
          class="liquid-glass flex w-full max-w-md justify-around items-center h-14 rounded-2xl p-1"
        >
          <NuxtLink
            v-for="item in tabNavigation"
            :key="item.name"
            :to="$localePath(item.route)"
            :aria-label="$t(item.name)"
            :class="[
              'relative flex items-center justify-center flex-1 h-full mx-0.5 rounded-xl transition-all duration-150 ease-out active:scale-95',
              !store.authChecked
                ? 'pointer-events-none'
                : item.icon === 'LucidePlus'
                  ? isTabActive(item)
                    ? 'bottom-nav-add liquid-glass-active text-sky-600 dark:text-sky-300'
                    : 'bottom-nav-add text-sky-600 dark:text-sky-300'
                  : isTabActive(item)
                    ? 'liquid-glass-active text-sky-600 dark:text-sky-400'
                    : 'text-gray-900 dark:text-white'
            ]"
          >
            <!-- Placeholder until the sign-in state decides which tabs show -->
            <span
              v-if="!store.authChecked"
              class="h-9 w-9 animate-pulse rounded-lg bg-black/5 dark:bg-white/10"
              aria-hidden="true"
            />
            <component
              :is="iconMap[item.icon]"
              v-else
              :class="item.icon === 'LucidePlus' ? 'h-6 w-6' : 'h-5 w-5'"
              :stroke-width="isTabActive(item) ? 2.5 : 2"
              aria-hidden="true"
            />
          </NuxtLink>
        </nav>
      </div>
    </div>

    <div
      v-if="showCookieBanner"
      class="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 mx-auto z-50 max-w-md lg:max-w-xl liquid-glass rounded-2xl px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
    >
      <span class="text-gray-800 dark:text-gray-100 text-sm">
        {{ $t('cookie-consent.message') }}
      </span>
      <div class="flex gap-2 justify-end">
        <button
          class="rounded-full bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold px-3 py-1.5 shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:bg-sky-500 dark:shadow-none dark:hover:bg-sky-400 dark:focus-visible:outline-sky-500 cursor-pointer"
          @click="handleCookieConsent('yes')"
        >
          {{ $t('cookie-consent.accept') }}
        </button>
        <button
          class="rounded-full bg-black/5 dark:bg-white/15 hover:bg-black/10 dark:hover:bg-white/10 text-gray-900 dark:text-gray-300 text-sm font-semibold px-3 py-1.5 shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 cursor-pointer"
          @click="handleCookieConsent('no')"
        >
          {{ $t('cookie-consent.decline') }}
        </button>
      </div>
    </div>

    <!-- Global notification -->
    <NotificationToast
      v-if="notifications.notification.value"
      :show="notifications.showNotification.value"
      :message="notifications.notification.value.message"
      :type="notifications.notification.value.type"
      :undo-action="notifications.notification.value.undoAction"
      :undo-label="notifications.notification.value.undoLabel"
      @close="notifications.close"
      @undo="notifications.close"
    />

    <!-- Global confirm dialog -->
    <ConfirmDialog
      v-if="confirm.confirmState.value"
      :show="confirm.showConfirm.value"
      :title="confirm.confirmState.value.title"
      :message="confirm.confirmState.value.message"
      :confirm-label="confirm.confirmState.value.confirmLabel"
      :cancel-label="confirm.confirmState.value.cancelLabel"
      :variant="confirm.confirmState.value.variant || 'destructive'"
      @confirm="confirm.handleConfirm"
      @cancel="confirm.handleCancel"
      @dismiss="confirm.handleDismiss"
    />
  </div>
</template>

<style scoped>
.app-container-safe-area {
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
    env(safe-area-inset-left);
}

/* Liquid Glass - Top and bottom navigation.
   Keep -webkit-backdrop-filter before the standard property: the build minifier
   collapses the pair to whichever comes last, and Chromium ignores the prefixed one. */
.liquid-glass-top {
  /* Safari on iOS 26+ takes the top bar color from this background-color. Without one
     it samples the bar's pixels, reads the faint dark glass as transparent and blurs the
     top of the screen over the bar. The alpha is just enough to count as a color. */
  background-color: rgb(255 255 255 / 0.01);
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.06),
    0 1px 2px rgba(0, 0, 0, 0.04);
}

/* The top bar's glass sits on a pseudo-element: an element with backdrop-filter
   limits its descendants' backdrop to itself, so the dropdown menus inside the
   bar could not blur the page below it. */
.liquid-glass-top::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.6) 0%, rgba(255, 255, 255, 0.42) 100%);
  -webkit-backdrop-filter: blur(24px) saturate(200%);
  backdrop-filter: blur(24px) saturate(200%);
}

:is(.dark *) .liquid-glass-top {
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.25),
    0 1px 2px rgba(0, 0, 0, 0.15);
}

:is(.dark *) .liquid-glass-top::before {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.04) 100%);
}

/* Without glass at the top of the landing page. The faint background-color
   stays, so Safari keeps taking its top bar color from it. These rules come
   after the dark ones so they win at the same specificity. */
.liquid-glass-top,
.liquid-glass-top::before {
  transition-property: box-shadow, opacity;
  transition-duration: 200ms;
}

.liquid-glass-top.liquid-glass-top-flat {
  box-shadow: none;
}

.liquid-glass-top-flat::before {
  opacity: 0;
}

/* Liquid Glass - Bottom navigation */
.liquid-glass {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.6) 0%, rgba(255, 255, 255, 0.42) 100%);
  -webkit-backdrop-filter: blur(24px) saturate(200%);
  backdrop-filter: blur(24px) saturate(200%);
  border: 0.5px solid rgba(255, 255, 255, 0.6);
  box-shadow:
    0 8px 32px rgba(0, 0, 0, 0.08),
    0 2px 6px rgba(0, 0, 0, 0.05),
    inset 0 1px 0 rgba(255, 255, 255, 0.85),
    inset 0 0 0 0.5px rgba(255, 255, 255, 0.5);
}

:is(.dark *) .liquid-glass {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.04) 100%);
  border: 1px solid rgba(255, 255, 255, 0.2);
  box-shadow:
    0 8px 32px rgba(0, 0, 0, 0.3),
    0 1px 3px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.liquid-glass-active {
  background: linear-gradient(
    180deg,
    color-mix(in oklab, var(--color-sky-400) 12%, transparent) 0%,
    color-mix(in oklab, var(--color-sky-400) 6%, transparent) 100%
  );
  box-shadow: inset 0 1px 0 rgba(0, 0, 0, 0.06);
}

:is(.dark *) .liquid-glass-active {
  background: linear-gradient(
    180deg,
    color-mix(in oklab, var(--color-sky-400) 15%, transparent) 0%,
    color-mix(in oklab, var(--color-sky-400) 8%, transparent) 100%
  );
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--color-sky-400) 50%, transparent),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
}

.bottom-nav-add {
  background-color: transparent;
  border: 1px solid color-mix(in oklab, var(--color-sky-500) 55%, transparent);
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.06),
    0 1px 2px rgba(0, 0, 0, 0.04);
}

:is(.dark *) .bottom-nav-add {
  border: 1px solid color-mix(in oklab, var(--color-sky-400) 65%, transparent);
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.25),
    0 1px 2px rgba(0, 0, 0, 0.15);
}

.bottom-nav-add:hover {
  background-color: color-mix(in oklab, var(--color-sky-200) 40%, transparent);
}

:is(.dark *) .bottom-nav-add:hover {
  background: linear-gradient(
    135deg,
    color-mix(in oklab, var(--color-sky-400) 22%, transparent) 0%,
    color-mix(in oklab, var(--color-sky-400) 12%, transparent) 100%
  );
}
</style>
