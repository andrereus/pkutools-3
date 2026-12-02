// PostHog is loaded by a script tag in nuxt.config.ts, so there is no package
// that brings its types. Only what the app calls is described.
interface Window {
  posthog?: {
    set_config: (config: { persistence: 'localStorage+cookie' | 'memory' }) => void
  }
}
