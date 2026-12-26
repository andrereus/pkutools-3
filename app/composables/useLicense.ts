import { getAuth } from 'firebase/auth'
import { useStore } from '../stores/index'

interface License {
  valid: boolean
  premium: boolean
  premiumAI?: boolean
}

// Module scope, not composable scope: every caller of useLicense() shares one
// cache. It holds what the stored license key unlocks; only sign-out and
// Settings clear it.
const licenseCache = ref<License | null>(null)

const isInitializing = ref(false)

export const useLicense = () => {
  const notifications = useNotifications()
  const store = useStore()
  // Use the global $i18n so the composable can be invoked from event handlers
  // (outside of a setup() scope), where useI18n() throws.
  const { $i18n } = useNuxtApp()
  const t = (key: string) => $i18n.t(key)

  // Asks the server what a key unlocks. The cache stays as it is, so a key can
  // be checked before it replaces the stored one.
  const checkLicense = async (licenseKey: string): Promise<License> => {
    try {
      // Get auth token
      const auth = getAuth()
      const user = auth.currentUser
      if (!user) {
        throw new Error('User not authenticated')
      }

      const token = await user.getIdToken()

      // Call license validation API
      return (await $fetch<License>('/api/license/validate', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        },
        body: {
          license: licenseKey
        }
      })) as License
    } catch (error: unknown) {
      console.error('License validation error:', error)
      notifications.error(t('errors.validate-license-failed'))
      throw error
    }
  }

  // The license every page goes by from here on: the checked key is stored
  const applyLicense = (license: License) => {
    licenseCache.value = license
  }

  // Validate a stored license in the background when authenticated and uncached.
  const initializeLicense = async () => {
    // Don't initialize if already initializing or if cache exists
    if (isInitializing.value || licenseCache.value) {
      return
    }

    // Check if user is authenticated and has a license key
    const auth = getAuth()
    const user = auth.currentUser
    if (!user) {
      return
    }

    const settingsLicense = store.settings?.license
    if (!settingsLicense) {
      return
    }

    const licenseKey =
      typeof settingsLicense === 'string' ? settingsLicense : String(settingsLicense)
    if (licenseKey.trim().length === 0) {
      return
    }

    // Initialize in background (don't block UI)
    isInitializing.value = true
    try {
      applyLicense(await checkLicense(licenseKey))
    } catch (error) {
      // Do not rethrow from background initialization; validation already
      // notified the user.
      console.error('Auto-license validation failed:', error)
    } finally {
      isInitializing.value = false
    }
  }

  const isPremium = computed(() => {
    // Only show premium if license was validated and cached as premium
    // We don't assume premium just because a license key exists - it must be validated
    return licenseCache.value?.premium === true
  })

  const isPremiumAI = computed(() => {
    // Check if user has premium+AI license
    return licenseCache.value?.premiumAI === true
  })

  const clearCache = () => {
    licenseCache.value = null
  }

  if (import.meta.client) {
    // Watch for user authentication and settings changes
    watch(
      () => [store.user, store.settings?.license],
      () => {
        if (!store.user) {
          clearCache()
          return
        }
        if (!store.settings?.license || licenseCache.value) {
          return
        }
        const settingsLicense = store.settings.license
        const licenseKey =
          typeof settingsLicense === 'string' ? settingsLicense : String(settingsLicense)
        if (licenseKey.trim().length > 0) {
          initializeLicense()
        }
      },
      { immediate: true }
    )
  }

  return {
    checkLicense,
    applyLicense,
    isPremium,
    isPremiumAI,
    clearCache,
    initializeLicense
  }
}
