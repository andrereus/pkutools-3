// Whether the on-screen keyboard is up: a text field has focus and the visible
// part of the page is well below its full height. Some browsers, such as Brave
// on iOS, shrink the page for the keyboard, which lifts bars fixed to the bottom
// on top of it; others let the keyboard cover them. Checking the height as well
// as the focus also catches a keyboard closed while its field keeps the focus,
// as the back gesture on Android does.
export const useKeyboardOpen = () => {
  const keyboardOpen = ref(false)

  // The tallest the page has been at its current width, so a rotation starts over
  let fullHeight = 0
  let fullHeightWidth = 0

  const update = () => {
    const viewport = window.visualViewport
    // Multiplied by the scale, so pinch zoom doesn't count as a smaller page
    const visibleHeight = viewport ? viewport.height * viewport.scale : window.innerHeight
    if (window.innerWidth !== fullHeightWidth) {
      fullHeightWidth = window.innerWidth
      fullHeight = 0
    }
    fullHeight = Math.max(fullHeight, window.innerHeight, visibleHeight)

    const focused = document.activeElement
    const typing =
      focused instanceof HTMLElement &&
      (focused.matches('input, textarea') || focused.isContentEditable)
    keyboardOpen.value = typing && visibleHeight < fullHeight * 0.75
  }

  onMounted(() => {
    update()
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    window.addEventListener('resize', update)
    window.visualViewport?.addEventListener('resize', update)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('focusin', update)
    document.removeEventListener('focusout', update)
    window.removeEventListener('resize', update)
    window.visualViewport?.removeEventListener('resize', update)
  })

  return keyboardOpen
}
