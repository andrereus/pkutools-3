// Whether the landing page's own logo and name are on screen. The top bar shows
// its logo and name only once they have scrolled out of view under it.
export const useLandingBrandVisible = () => useState('landing-brand-visible', () => true)
