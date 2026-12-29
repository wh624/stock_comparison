<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { init, use } from 'echarts/core'
import { CandlestickChart, LineChart } from 'echarts/charts'
import { DataZoomSliderComponent, GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { chartOptions } from './chart.js'

use([GridComponent, TooltipComponent, DataZoomSliderComponent, CandlestickChart, LineChart, CanvasRenderer])

const props = defineProps({
  data: { type: Object, required: true },
  mode: { type: String, required: true },
})
const emit = defineEmits(['hover-index'])
const host = ref(null)
let chart
let observer

function render() {
  emit('hover-index', null)
  chart.setOption(chartOptions(props.data, props.mode, chart.getWidth() < 620), { notMerge: true })
}

onMounted(() => {
  chart = init(host.value)
  // 类目轴的值是原始交易日下标，缩放后也能与区间表现中的日期对齐。
  chart.on('updateAxisPointer', ({ axesInfo }) => {
    const axis = axesInfo?.find(info => info.axisDim === 'x')
    emit('hover-index', axis?.value ?? null)
  })
  chart.getZr().on('globalout', () => emit('hover-index', null))
  chart.on('datazoom', () => emit('hover-index', null))
  render()
  observer = new ResizeObserver(() => {
    if (chart.getWidth() === host.value.clientWidth && chart.getHeight() === host.value.clientHeight) return
    chart.resize()
    render()
  })
  observer.observe(host.value)
})
watch([() => props.data, () => props.mode], render, { flush: 'post' })
onBeforeUnmount(() => {
  emit('hover-index', null)
  observer?.disconnect()
  chart?.dispose()
})
</script>

<template>
  <div ref="host" class="chart" role="img" :aria-label="mode === 'line' ? '收盘涨跌幅折线图' : '区间涨跌幅日 K 线图'"></div>
</template>
