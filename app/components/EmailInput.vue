<script setup lang="ts">
defineProps({
  idName: { type: String, required: true },
  label: { type: String, required: true }
})
const model = defineModel<string | null>({ required: true })
const errorMessage = ref('')
const { t } = useI18n()

const validateEmail = () => {
  const pattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  errorMessage.value = pattern.test(model.value ?? '') ? '' : t('sign-in.invalid-email')
}

watch(model, () => {
  if (!model.value) {
    errorMessage.value = t('sign-in.required')
  } else {
    validateEmail()
  }
})
</script>

<template>
  <div>
    <label
      :for="idName"
      class="block text-sm font-medium leading-6 text-gray-900 dark:text-gray-300"
      >{{ label }}</label
    >
    <div class="mt-1 mb-3">
      <input
        :id="idName"
        v-model="model"
        type="email"
        :name="idName"
        class="block w-full rounded-lg border-0 bg-white py-1.5 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
        @blur="validateEmail"
      />
      <p v-if="errorMessage" class="text-red-600 text-sm mt-1.5">{{ errorMessage }}</p>
    </div>
  </div>
</template>
