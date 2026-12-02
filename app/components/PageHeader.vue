<script setup lang="ts">
defineProps({
  title: { type: String, required: true }
})
</script>

<template>
  <h1 class="text-xl font-semibold text-gray-900 dark:text-white mb-6">
    {{ title }}
  </h1>
</template>
