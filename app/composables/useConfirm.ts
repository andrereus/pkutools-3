export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'destructive' | 'default'
}

// Singleton state for confirm dialog
const confirmState = ref<ConfirmOptions | null>(null)
const showConfirm = ref(false)
let resolvePromise: ((value: boolean | null) => void) | null = null
// Keep the state through the closing animation without clearing a newer dialog.
let clearStateTimer: ReturnType<typeof setTimeout> | null = null

// The open dialogs, the last opened on top. A question asked while one is open
// is rendered inside it: headlessui takes a tap or Esc outside a dialog's own
// component tree as leaving it, and would close the dialog under the question.
const openHosts: symbol[] = []
// The dialog that shows the current question, null for the layout
const confirmHost = ref<symbol | null>(null)

// Called by a dialog when it opens; returns the function to call when it closes.
const registerConfirmHost = (host: symbol): (() => void) => {
  openHosts.push(host)
  return () => {
    const index = openHosts.lastIndexOf(host)
    if (index !== -1) openHosts.splice(index, 1)
    // A question can't outlive the dialog that shows it
    if (confirmHost.value === host) settle(null)
  }
}

const clearStateAfterAnimation = () => {
  if (clearStateTimer) clearTimeout(clearStateTimer)
  clearStateTimer = setTimeout(() => {
    confirmState.value = null
    clearStateTimer = null
  }, 300)
}

const confirm = (options: ConfirmOptions): Promise<boolean | null> => {
  return new Promise((resolve) => {
    if (clearStateTimer) {
      clearTimeout(clearStateTimer)
      clearStateTimer = null
    }
    // Replacing a question declines the previous one.
    if (resolvePromise) resolvePromise(false)
    resolvePromise = resolve
    confirmHost.value = openHosts.at(-1) ?? null
    confirmState.value = {
      confirmLabel: 'Confirm',
      cancelLabel: 'Cancel',
      ...options
    }
    showConfirm.value = true
  })
}

// Ignore duplicate close events for an already answered question.
const settle = (answer: boolean | null) => {
  if (!resolvePromise) return
  resolvePromise(answer)
  resolvePromise = null
  showConfirm.value = false
  clearStateAfterAnimation()
}

const handleConfirm = () => settle(true)

const handleCancel = () => settle(false)

const handleDismiss = () => settle(null)

export const useConfirm = () => {
  return {
    confirmState: readonly(confirmState),
    showConfirm: readonly(showConfirm),
    confirmHost: readonly(confirmHost),
    registerConfirmHost,
    confirm,
    handleConfirm,
    handleCancel,
    handleDismiss
  }
}
