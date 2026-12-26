<script setup lang="ts">
import type { PropType } from 'vue'

const { t } = useI18n()

const props = defineProps({
  align: {
    type: String as PropType<'center' | 'left'>,
    default: 'center',
    validator: (v: string) => ['center', 'left'].includes(v)
  },
  // The id of the tier to mark as the account's own, none by default
  activeTier: {
    type: String as PropType<'tier-basic' | 'tier-unlimited' | 'tier-premium-ai'>,
    default: undefined
  }
})

const tiers = computed(() => [
  {
    name: t('settings.tier-basic'),
    id: 'tier-basic',
    price: '€0',
    description: t('settings.tier-basic-desc'),
    features: [
      t('settings.tier-basic-feature-1'),
      t('settings.tier-basic-feature-2'),
      t('settings.tier-basic-feature-3'),
      t('settings.tier-basic-feature-ai')
    ],
    notes: [t('settings.tier-basic-note-1')],
    featured: false
  },
  {
    name: t('settings.tier-unlimited'),
    id: 'tier-unlimited',
    price: '€3',
    description: t('settings.tier-unlimited-desc'),
    features: [
      t('settings.tier-unlimited-feature-1'),
      t('settings.tier-unlimited-feature-2'),
      t('settings.tier-unlimited-feature-3'),
      t('settings.tier-unlimited-feature-ai'),
      t('settings.tier-unlimited-feature-icon')
    ],
    featured: false
  },
  {
    name: t('settings.tier-premium-ai'),
    id: 'tier-premium-ai',
    price: '€5',
    description: t('settings.tier-premium-ai-desc'),
    features: [
      t('settings.tier-premium-ai-feature-all'),
      t('settings.tier-premium-ai-feature-ai'),
      t('settings.tier-unlimited-feature-icon')
    ],
    featured: true
  }
])
</script>

<template>
  <div
    :class="[
      props.align === 'center' ? 'mx-auto' : '',
      'my-6 grid max-w-lg grid-cols-1 items-center gap-6 lg:max-w-5xl lg:gap-x-4 lg:grid-cols-3'
    ]"
  >
    <div
      v-for="tier in tiers"
      :key="tier.id"
      :class="[
        tier.featured ? 'relative' : '',
        'rounded-xl bg-white p-8 lg:px-6 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-700'
      ]"
    >
      <h3
        :id="tier.id"
        :class="[tier.featured ? '' : '', 'text-sky-500 text-base/7 font-semibold']"
      >
        {{ tier.name }}
      </h3>
      <p class="mt-4 flex items-baseline gap-x-1">
        <span :class="[tier.featured ? '' : '', 'text-xl font-semibold tracking-tight']">{{
          tier.price
        }}</span>
        <span
          v-if="tier.id === 'tier-unlimited' || tier.id === 'tier-premium-ai'"
          class="text-gray-500 dark:text-gray-400 text-base"
          >{{ $t('settings.per-month') }}</span
        >
      </p>
      <p :class="[tier.featured ? '' : '', 'text-gray-500 dark:text-gray-400 mt-4 text-base/7']">
        {{ tier.description }}
      </p>
      <ul
        role="list"
        :class="[
          tier.featured ? '' : '',
          'text-gray-500 dark:text-gray-400 mt-4 space-y-1 text-sm/6'
        ]"
      >
        <li v-for="feature in tier.features" :key="feature" class="flex gap-x-2">
          <LucideCheck
            :class="[tier.featured ? '' : '', 'text-sky-500 h-6 w-5 flex-none']"
            aria-hidden="true"
          />
          {{ feature }}
        </li>
      </ul>
      <div v-if="tier.notes" class="text-gray-500 dark:text-gray-400 mt-4 space-y-1 text-xs/5">
        <p v-for="note in tier.notes" :key="note">{{ note }}</p>
      </div>
      <!-- In place of the button and as tall, so the card keeps its height -->
      <p
        v-if="tier.id === props.activeTier"
        class="mt-6 rounded-full bg-sky-100 px-3 py-1.5 text-center text-sm font-semibold text-sky-800 dark:bg-sky-900/30 dark:text-sky-300"
      >
        {{ $t('settings.tier-active') }}
      </p>
      <a
        v-else-if="tier.id === 'tier-unlimited' || tier.id === 'tier-premium-ai'"
        href="https://ko-fi.com/andrereus/tiers"
        target="_blank"
        class="bg-sky-500 text-white shadow-xs hover:bg-sky-400 focus-visible:outline-sky-500 mt-6 block rounded-full px-3 py-1.5 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 dark:bg-sky-500 dark:shadow-none dark:hover:bg-sky-400 dark:focus-visible:outline-sky-500"
        >{{ $t('settings.subscribe') }}</a
      >
    </div>
  </div>
</template>
