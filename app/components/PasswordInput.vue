<script setup lang="ts">
defineProps({
  idName: { type: String, required: true },
  label: { type: String, required: true }
})
const model = defineModel<string | null>({ required: true })
const showPassword = ref(false)
const errorMessage = ref('')
const { t } = useI18n()

const validatePassword = () => {
  if (model.value && model.value.length >= 8) {
    errorMessage.value = ''
  } else {
    errorMessage.value = t('sign-in.min-length')
  }
}

watch(model, () => {
  if (!model.value) {
    errorMessage.value = t('sign-in.required')
  } else {
    validatePassword()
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
      <div class="relative mt-1.5">
        <input
          :id="idName"
          v-model="model"
          :type="showPassword ? 'text' : 'password'"
          :name="idName"
          class="block w-full rounded-lg border-0 bg-white py-1.5 pr-10 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
          spellcheck="false"
          @blur="validatePassword"
        />
        <button
          type="button"
          :aria-label="showPassword ? t('common.hide-password') : t('common.show-password')"
          :aria-pressed="showPassword"
          class="absolute inset-y-0 right-0 flex items-center pr-3 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
          @click="showPassword = !showPassword"
        >
          <LucideEye v-if="showPassword" class="h-5 w-5 text-gray-400" aria-hidden="true" />
          <LucideEyeOff v-else class="h-5 w-5 text-gray-400" aria-hidden="true" />
        </button>
      </div>
      <p v-if="errorMessage" class="text-red-600 text-sm mt-1.5">{{ errorMessage }}</p>
    </div>
  </div>
</template>
