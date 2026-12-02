<script setup lang="ts">
import type { PropType } from 'vue'
import { LucideX } from '@lucide/vue'
import type { NotificationOptions } from '../composables/useNotifications'

const props = defineProps({
  show: {
    type: Boolean,
    default: false
  },
  message: {
    type: String,
    required: true
  },
  type: {
    type: String as PropType<NonNullable<NotificationOptions['type']>>,
    default: 'info',
    validator: (value: string) => ['info', 'success', 'error', 'warning'].includes(value)
  },
  undoAction: {
    type: Function as PropType<(() => void) | null>,
    default: null
  },
  undoLabel: {
    type: String,
    default: 'Undo'
  }
})

const emit = defineEmits<{ close: []; undo: [] }>()

let dismissTimeout: ReturnType<typeof setTimeout> | null = null

const handleClose = () => {
  // Clear any pending timeout
  if (dismissTimeout) {
    clearTimeout(dismissTimeout)
    dismissTimeout = null
  }
  emit('close')
}

const handleUndo = () => {
  if (props.undoAction) {
    props.undoAction()
  }
  emit('undo')
  emit('close')
}

// Calculate dismiss duration based on notification type and whether it has undo
const getDismissDuration = () => {
  // Notifications with undo need more time for user to decide
  if (props.undoAction) {
    return 7000 // 7 seconds
  }

  // Type-specific durations
  const durations = {
    success: 4000, // 4 seconds - quick confirmation
    error: 7000, // 7 seconds - needs time to read
    warning: 5000, // 5 seconds - moderate importance
    info: 4000 // 4 seconds - quick info
  }

  return durations[props.type] || 5000
}

// Auto-dismiss with type-specific durations
// Watch show, message, type, and undoAction to reset timer when a new notification appears
watch(
  () => [props.show, props.message, props.type, props.undoAction],
  ([newShow]) => {
    // Always clear any existing timeout first
    if (dismissTimeout) {
      clearTimeout(dismissTimeout)
      dismissTimeout = null
    }

    // Set new timeout if notification is shown
    if (newShow) {
      const duration = getDismissDuration()
      dismissTimeout = setTimeout(() => {
        handleClose()
      }, duration)
    }
  },
  { immediate: true }
)

// Cleanup on unmount
onUnmounted(() => {
  if (dismissTimeout) {
    clearTimeout(dismissTimeout)
  }
})

// Type-specific styling
const typeStyles = {
  info: 'text-gray-900 dark:text-white border-l-4 border-gray-400 dark:border-gray-500',
  success: 'text-gray-900 dark:text-white border-l-4 border-sky-500',
  error: 'text-gray-900 dark:text-white border-l-4 border-red-500',
  warning: 'text-gray-900 dark:text-white border-l-4 border-amber-500'
}

const buttonStyles = {
  info: 'text-gray-600 hover:text-gray-500 dark:text-gray-400 dark:hover:text-gray-300',
  success: 'text-sky-600 hover:text-sky-500 dark:text-sky-400 dark:hover:text-sky-300',
  error: 'text-red-600 hover:text-red-500 dark:text-red-400 dark:hover:text-red-300',
  warning: 'text-amber-600 hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300'
}
</script>

<template>
  <!-- Global notification live region, render this permanently at the end of the document -->
  <Teleport to="body">
    <div
      aria-live="assertive"
      class="pointer-events-none fixed inset-x-0 top-0 z-50 flex items-end px-4 pb-18 pt-6 sm:items-start sm:p-6 lg:pb-6"
      style="bottom: calc(env(safe-area-inset-bottom, 0px))"
    >
      <div class="flex w-full flex-col items-center space-y-4 sm:items-end">
        <!-- Notification panel, dynamically insert this into the live region when it needs to be displayed -->
        <Transition
          enter-active-class="transform ease-out duration-300 transition"
          enter-from-class="translate-y-2 opacity-0 sm:translate-y-0 sm:translate-x-2"
          enter-to-class="translate-y-0 sm:translate-x-0"
          leave-active-class="transition ease-in duration-100"
          leave-from-class="opacity-100"
          leave-to-class="opacity-0"
        >
          <div
            v-if="show"
            :class="[
              'toast-glass pointer-events-auto w-full max-w-md rounded-2xl sm:max-w-sm',
              typeStyles[type]
            ]"
          >
            <div class="flex min-h-14 items-center px-4 py-3">
              <div class="flex w-full items-center">
                <div class="flex w-0 flex-1 justify-between items-center">
                  <p class="w-0 flex-1 text-sm font-medium text-gray-900 dark:text-white">
                    {{ message }}
                  </p>
                  <button
                    v-if="undoAction"
                    type="button"
                    :class="[
                      'ml-3 shrink-0 rounded-full px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 cursor-pointer',
                      buttonStyles[type]
                    ]"
                    @click="handleUndo"
                  >
                    {{ undoLabel }}
                  </button>
                </div>
                <div class="ml-4 flex shrink-0">
                  <button
                    type="button"
                    class="inline-flex rounded-full p-1 text-gray-400 hover:text-gray-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:hover:text-white dark:focus-visible:outline-sky-500 cursor-pointer"
                    @click="handleClose"
                  >
                    <span class="sr-only">Close</span>
                    <LucideX class="size-5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Transition>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Liquid Glass, matching the bottom navigation. Edges are box-shadows so the
   colored left border stays intact.
   Keep -webkit-backdrop-filter before the standard property: the build minifier
   collapses the pair to whichever comes last, and Chromium ignores the prefixed one. */
.toast-glass {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.6) 0%, rgba(255, 255, 255, 0.42) 100%);
  -webkit-backdrop-filter: blur(24px) saturate(200%);
  backdrop-filter: blur(24px) saturate(200%);
  box-shadow:
    0 0 0 0.5px rgba(255, 255, 255, 0.6),
    0 8px 32px rgba(0, 0, 0, 0.08),
    0 2px 6px rgba(0, 0, 0, 0.05),
    inset 0 1px 0 rgba(255, 255, 255, 0.85),
    inset 0 0 0 0.5px rgba(255, 255, 255, 0.5);
}

:is(.dark *) .toast-glass {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.04) 100%);
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.2),
    0 8px 32px rgba(0, 0, 0, 0.3),
    0 1px 3px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
</style>
