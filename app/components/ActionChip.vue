<script setup lang="ts">
// A small link as a borderless pill with a light fill.
defineProps({
  to: { type: String, required: true }
})
</script>

<template>
  <NuxtLink
    :to="to"
    class="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-gray-100 px-3 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-200 hover:text-gray-900 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-white/15 dark:hover:text-white"
  >
    <slot />
  </NuxtLink>
</template>
