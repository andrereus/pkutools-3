<script setup lang="ts">
import { LucideSearch, LucideArrowRight } from '@lucide/vue'
import type { SearchSuggestion } from '../composables/useSearchSuggestions'

// A food search box with suggestions under it while it has focus. A search runs
// on Enter, the arrow button or a picked suggestion. The box then gives up the
// focus, which closes the suggestions and a phone's keyboard.
const props = defineProps<{
  // The food names the search covers, so every suggestion finds something
  names: readonly string[]
}>()
const query = defineModel<string>({ required: true })
const emit = defineEmits<{ submit: [text: string] }>()

const inputId = useId()
const listboxId = useId()
const inputEl = ref<HTMLInputElement | null>(null)
const suggestions = useSearchSuggestions(query, () => props.names)
const listOpen = ref(false)
const activeIndex = ref(-1)
const showList = computed(() => listOpen.value && suggestions.value.length > 0)
const optionId = (index: number) => `${listboxId}-${index}`

watch(suggestions, () => {
  activeIndex.value = -1
})

const closeList = () => {
  listOpen.value = false
  activeIndex.value = -1
}

// On a touch screen the keyboard covers much of the page, so once it is up the
// box scrolls up under the top bar, leaving room for the suggestions. A short
// page grows for that while the box has focus.
const formEl = ref<HTMLFormElement | null>(null)
// The fixed top bar's 64 px and a gap
const SPACE_ABOVE_BOX = 80
let cancelScrollUp: (() => void) | null = null

const scrollBoxUp = () => {
  if (!formEl.value) return
  const top = formEl.value.getBoundingClientRect().top + window.scrollY - SPACE_ABOVE_BOX
  document.body.style.minHeight = `${top + window.innerHeight}px`
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' })
}

// Waits for the keyboard, so the browser's own scrolling for it is done first.
// The timeout covers a keyboard that is already up.
const onFocus = () => {
  listOpen.value = true
  if (!window.matchMedia('(pointer: coarse)').matches) return
  cancelScrollUp?.()
  const viewport = window.visualViewport
  const run = () => {
    cancelScrollUp?.()
    scrollBoxUp()
  }
  const timer = setTimeout(run, 400)
  viewport?.addEventListener('resize', run, { once: true })
  cancelScrollUp = () => {
    clearTimeout(timer)
    viewport?.removeEventListener('resize', run)
    cancelScrollUp = null
  }
}

const resetScrollUp = () => {
  cancelScrollUp?.()
  document.body.style.minHeight = ''
}

const onBlur = () => {
  closeList()
  resetScrollUp()
}

onBeforeUnmount(resetScrollUp)

const submit = () => {
  closeList()
  inputEl.value?.blur()
  emit('submit', query.value.trim())
}

const pick = (suggestion: SearchSuggestion) => {
  query.value = suggestion.typed + suggestion.completion
  submit()
}

// Enter without a highlighted suggestion submits the form as usual
const onKeydown = (event: KeyboardEvent) => {
  if (event.isComposing) return
  if (!showList.value) {
    if (event.key === 'ArrowDown' && suggestions.value.length > 0) {
      event.preventDefault()
      listOpen.value = true
    }
    return
  }
  const count = suggestions.value.length
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = activeIndex.value + 1 < count ? activeIndex.value + 1 : -1
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = activeIndex.value >= 0 ? activeIndex.value - 1 : count - 1
  } else if (event.key === 'Enter' && activeIndex.value >= 0) {
    event.preventDefault()
    pick(suggestions.value[activeIndex.value]!)
  } else if (event.key === 'Escape') {
    // Closes the list first; a second Escape clears the box as usual
    event.preventDefault()
    closeList()
  }
}
</script>

<template>
  <form ref="formEl" role="search" @submit.prevent="submit">
    <label :for="inputId" class="sr-only">{{ $t('food-search.search') }}</label>
    <div class="relative">
      <div class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4">
        <LucideSearch class="h-5 w-5 text-gray-400" aria-hidden="true" />
      </div>
      <!-- Typing reopens a list closed with Escape -->
      <input
        :id="inputId"
        ref="inputEl"
        v-model="query"
        type="search"
        name="q"
        autocomplete="off"
        enterkeyhint="search"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="showList"
        :aria-controls="listboxId"
        :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
        :placeholder="$t('food-search.search')"
        class="block w-full rounded-full border-0 bg-white py-2.5 pl-12 pr-14 text-base text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
        @focus="onFocus"
        @input="listOpen = true"
        @blur="onBlur"
        @keydown="onKeydown"
      />
      <button
        type="submit"
        :aria-label="$t('app.search')"
        :title="$t('app.search')"
        class="absolute inset-y-0 right-1.5 my-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/5 dark:bg-white/15 text-gray-700 dark:text-gray-300 hover:bg-black/10 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
      >
        <LucideArrowRight class="h-5 w-5" aria-hidden="true" />
      </button>
      <!-- Its icons and text line up with the box's. Pressing on it keeps the
           focus in the box, so the list stays open until the tap lands. -->
      <ul
        v-show="showList"
        :id="listboxId"
        role="listbox"
        :aria-label="$t('food-search.search')"
        class="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-2xl bg-white py-2 shadow-lg ring-1 ring-gray-300 dark:bg-gray-800 dark:ring-gray-600"
        @mousedown.prevent
      >
        <li
          v-for="(suggestion, index) in suggestions"
          :id="optionId(index)"
          :key="suggestion.completion"
          role="option"
          :aria-selected="index === activeIndex"
          class="flex cursor-pointer items-center gap-3 px-4 py-2 text-base text-gray-900 hover:bg-black/5 dark:text-gray-300 dark:hover:bg-white/10"
          :class="index === activeIndex ? 'bg-black/5 dark:bg-white/10' : ''"
          @click="pick(suggestion)"
        >
          <LucideSearch class="h-5 w-5 shrink-0 text-gray-400" aria-hidden="true" />
          <span class="truncate">
            <span>{{ suggestion.typed }}</span>
            <span class="font-semibold">{{ suggestion.completion }}</span>
          </span>
        </li>
      </ul>
    </div>
  </form>
</template>
