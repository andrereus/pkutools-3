// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
  rules: {
    // Prettier writes void elements as <input />, which the rule's default
    // rejects; the formatter decides how they close.
    'vue/html-self-closing': ['warn', { html: { void: 'any' } }]
  }
})
