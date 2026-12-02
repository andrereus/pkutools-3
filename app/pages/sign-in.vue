<script setup lang="ts">
import { useStore } from '../stores/index'

const store = useStore()
const { t } = useI18n()
const localePath = useLocalePath()
const notifications = useNotifications()
const { handleError } = useErrorHandler()

// Reactive state
const name = ref<string | null>(null)
const email = ref('')
const password = ref('')

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)

// Methods
const signInGoogle = async () => {
  try {
    await store.signInGoogle()
  } catch (error) {
    handleError(error, 'Google sign in')
  }
}

const registerEmailPassword = async () => {
  try {
    await store.registerWithEmail(email.value, password.value, name.value)
  } catch (error) {
    handleError(error, 'email registration')
  }
}

const signInEmailPassword = async () => {
  try {
    await store.signInWithEmail(email.value, password.value)
  } catch (error) {
    handleError(error, 'email sign in')
  }
}

// The settings arrive from Firebase after the sign-in call resolves, so the
// destination can only be picked once they are loaded. Deciding earlier is what
// forced this page to always send everyone to getting-started.
watch(
  () => [store.user, store.settingsLoaded],
  ([user, settingsLoaded]) => {
    if (!user || !settingsLoaded) return
    const onboarded =
      store.settings.healthDataConsent === true || store.settings.gettingStartedCompleted === true
    navigateTo(localePath(onboarded ? 'diary' : 'getting-started'))
  }
)

const resetPassword = async () => {
  try {
    await store.resetPassword(email.value)
    notifications.success(t('sign-in.password-sent'))
  } catch (error) {
    handleError(error, 'password reset')
  }
}

definePageMeta({
  i18n: {
    paths: {
      en: '/sign-in',
      de: '/anmelden',
      es: '/iniciar-sesion',
      fr: '/connexion'
    }
  }
})

useSeoMeta({
  title: () => t('sign-in.title')
})

defineOgImage('Default', {
  title: () => t('sign-in.title') + ' - PKU Tools'
})
</script>

<template>
  <div class="max-w-2xl">
    <div v-if="userIsAuthenticated">
      <h2 class="text-xl font-semibold text-gray-900 dark:text-white mb-6">
        <LucideBadgeCheck class="h-6 w-6 text-sky-500 inline-block ml-2 mr-1" aria-hidden="true" />
        {{ $t('sign-in.signedin') }}
      </h2>
    </div>

    <div v-if="!userIsAuthenticated">
      <a
        class="flex w-full items-center justify-center gap-3 rounded-full bg-white px-3 py-2 text-sm font-semibold text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus-visible:ring-transparent cursor-pointer my-4"
        @click.prevent="signInGoogle"
      >
        <svg class="h-5 w-5" aria-hidden="true" viewBox="0 0 24 24">
          <path
            d="M12.0003 4.75C13.7703 4.75 15.3553 5.36002 16.6053 6.54998L20.0303 3.125C17.9502 1.19 15.2353 0 12.0003 0C7.31028 0 3.25527 2.69 1.28027 6.60998L5.27028 9.70498C6.21525 6.86002 8.87028 4.75 12.0003 4.75Z"
            fill="#EA4335"
          />
          <path
            d="M23.49 12.275C23.49 11.49 23.415 10.73 23.3 10H12V14.51H18.47C18.18 15.99 17.34 17.25 16.08 18.1L19.945 21.1C22.2 19.01 23.49 15.92 23.49 12.275Z"
            fill="#4285F4"
          />
          <path
            d="M5.26498 14.2949C5.02498 13.5699 4.88501 12.7999 4.88501 11.9999C4.88501 11.1999 5.01998 10.4299 5.26498 9.7049L1.275 6.60986C0.46 8.22986 0 10.0599 0 11.9999C0 13.9399 0.46 15.7699 1.28 17.3899L5.26498 14.2949Z"
            fill="#FBBC05"
          />
          <path
            d="M12.0004 24.0001C15.2404 24.0001 17.9654 22.935 19.9454 21.095L16.0804 18.095C15.0054 18.82 13.6204 19.245 12.0004 19.245C8.8704 19.245 6.21537 17.135 5.2654 14.29L1.27539 17.385C3.25539 21.31 7.3104 24.0001 12.0004 24.0001Z"
            fill="#34A853"
          />
        </svg>
        <span class="text-sm/6 font-semibold">{{ $t('app.signin-google') }}</span>
      </a>

      <div class="relative my-8">
        <div class="absolute inset-0 flex items-center" aria-hidden="true">
          <div class="w-full border-t-2 border-gray-200 dark:border-gray-600" />
        </div>
        <div class="relative flex justify-center text-sm/6 font-medium">
          <span class="bg-gray-50 dark:bg-gray-950 px-6 text-gray-900 dark:text-gray-300">{{
            $t('sign-in.or')
          }}</span>
        </div>
      </div>

      <h2 class="text-xl font-semibold text-gray-900 dark:text-white mb-6">
        {{ $t('sign-in.signin-with-email') }}
      </h2>

      <HeadlessTabGroup>
        <HeadlessTabList class="mb-6">
          <!-- as="template" is load-bearing on all three tabs: Tab renders its own
               <button> by default, so without it each becomes a button inside a button.
               That is invalid HTML, the parser un-nests it, and hydration then finds
               fewer children in the server DOM than the client expects. -->
          <HeadlessTab v-slot="{ selected }" as="template">
            <button
              :class="[
                'rounded-lg px-3 py-2 text-sm font-medium dark:text-gray-300 cursor-pointer',
                selected
                  ? 'bg-black/5 dark:bg-white/15 text-gray-700'
                  : 'text-gray-500 hover:text-gray-700'
              ]"
            >
              {{ $t('sign-in.signin') }}
            </button>
          </HeadlessTab>
          <HeadlessTab v-slot="{ selected }" as="template">
            <button
              :class="[
                'rounded-lg px-3 py-2 text-sm font-medium dark:text-gray-300 cursor-pointer',
                selected
                  ? 'bg-black/5 dark:bg-white/15 text-gray-700'
                  : 'text-gray-500 hover:text-gray-700'
              ]"
            >
              {{ $t('sign-in.register') }}
            </button>
          </HeadlessTab>
          <HeadlessTab v-slot="{ selected }" as="template">
            <button
              :class="[
                'rounded-lg px-3 py-2 text-sm font-medium dark:text-gray-300 cursor-pointer',
                selected
                  ? 'bg-black/5 dark:bg-white/15 text-gray-700'
                  : 'text-gray-500 hover:text-gray-700'
              ]"
            >
              {{ $t('sign-in.forgot-password') }}
            </button>
          </HeadlessTab>
        </HeadlessTabList>
        <HeadlessTabPanels>
          <HeadlessTabPanel>
            <form @submit.prevent="signInEmailPassword">
              <EmailInput v-model="email" id-name="email" :label="$t('sign-in.email')" />
              <PasswordInput
                v-model="password"
                id-name="password"
                :label="$t('sign-in.password')"
              />

              <PrimaryButton :text="$t('sign-in.signin')" class="mt-4" type="submit" />
            </form>
          </HeadlessTabPanel>
          <HeadlessTabPanel>
            <p class="mt-2 mb-6">{{ $t('sign-in.register-note') }}</p>

            <form @submit.prevent="registerEmailPassword">
              <TextInput v-model="name" id-name="name" :label="$t('sign-in.name')" />
              <EmailInput v-model="email" id-name="register-email" :label="$t('sign-in.email')" />
              <PasswordInput
                v-model="password"
                id-name="register-password"
                :label="$t('sign-in.password')"
              />

              <PrimaryButton :text="$t('sign-in.register')" class="mt-4" type="submit" />
            </form>
          </HeadlessTabPanel>
          <HeadlessTabPanel>
            <p class="mt-2 mb-6">{{ $t('sign-in.reset-note') }}</p>

            <form @submit.prevent="resetPassword">
              <EmailInput v-model="email" id-name="reset-email" :label="$t('sign-in.email')" />

              <PrimaryButton :text="$t('sign-in.reset-password')" class="mt-4" type="submit" />
            </form>
          </HeadlessTabPanel>
        </HeadlessTabPanels>
      </HeadlessTabGroup>

      <!-- Sign-in is the only place in the app that authenticates, so this notice
           belongs here and nowhere else. -->
      <p class="mt-6 text-sm text-gray-500 dark:text-gray-400">
        <i18n-t keypath="terms.notice" tag="span" scope="global">
          <template #terms>
            <NuxtLink
              :to="$localePath('terms-of-service')"
              class="text-sky-600 dark:text-sky-400 hover:underline"
              >{{ $t('terms.title') }}</NuxtLink
            >
          </template>
          <template #privacy>
            <NuxtLink
              :to="$localePath('privacy-policy')"
              class="text-sky-600 dark:text-sky-400 hover:underline"
              >{{ $t('privacy-policy.title') }}</NuxtLink
            >
          </template>
        </i18n-t>
      </p>
    </div>
  </div>
</template>
