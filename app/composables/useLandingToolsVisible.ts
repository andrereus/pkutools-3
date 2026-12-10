// Whether the landing page's search box and tools are on screen. The top bar
// shows its tabs on desktop only once they have scrolled out of view under it.
export const useLandingToolsVisible = () => useState('landing-tools-visible', () => true)
