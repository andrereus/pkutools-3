// The chart component is registered by plugins/apexcharts.client.ts, so the
// templates are told its type here.
import type VueApexCharts from 'vue3-apexcharts'

declare module 'vue' {
  interface GlobalComponents {
    apexchart: typeof VueApexCharts
  }
}

export {}
