<script setup>
import { computed, markRaw, nextTick, onMounted, ref } from 'vue'
import {
  CalendarDays, ChartCandlestick, ChartLine, Check, EyeOff, Info,
  LoaderCircle, Maximize2, Minimize2, Plus, RefreshCw, Search, X,
} from 'lucide-vue-next'
import ComparisonChart from './ComparisonChart.vue'
import { INDEXES, MAX_STOCKS, compare, stockSymbol } from './market.js'
import { fetchQuote } from './quotes.js'
import { chooseQuote, covers, resolveQuote } from './quoteCache.js'
import { percent, summary } from './chart.js'

const colors = [
  '#3268ec', '#ef8a20', '#9054db', '#00967c', '#d74073', '#119aba',
  '#916333', '#6b8c16', '#c94327', '#384885', '#c18d06', '#b03fa7',
]
const ranges = [[3, '近3月'], [6, '近6月'], [12, '近1年'], [36, '近3年'], [60, '近5年'], ['all', '全部']]
const months = ref(3)
const mode = ref('candlestick')
const expanded = ref(false)
const code = ref('')
const field = ref(null)
const adding = ref(false)
const inputError = ref('')
const items = ref(INDEXES.map((index, i) => ({ ...index, color: colors[i], fixed: true })))
const stockCount = computed(() => items.value.length - INDEXES.length)
const full = computed(() => stockCount.value >= MAX_STOCKS)
const refreshing = computed(() => items.value.some(item => item.loading))
const failures = computed(() => items.value.filter(item => item.error))
const loaded = computed(() => items.value.filter(hasData))
const comparison = computed(() => compare(loaded.value.map(item => item.quote), months.value))
const chartData = computed(() => {
  const result = comparison.value
  return {
    dates: result.dates,
    series: result.series.map((series, i) => ({
      ...series,
      color: loaded.value[i].color,
      hidden: loaded.value[i].hidden,
      fixed: loaded.value[i].fixed,
      source: loaded.value[i].quote.source,
      origin: loaded.value[i].quote.origin,
      partial: loaded.value[i].quote.partial,
      stats: summary(series.points),
    })),
  }
})
const latest = computed(() => chartData.value.dates.at(-1))
const backupCount = computed(() => loaded.value.filter(item => item.quote.origin).length)
const limited = computed(() => loaded.value.filter(item => item.quote.partial))
const visible = computed(() => chartData.value.series.some(item => !item.hidden && item.stats))
const hoverIndex = ref(null)
const dailyDate = computed(() => chartData.value.dates.at(hoverIndex.value ?? -1))
// 移动鼠标只更新表格，不重建图表或重置用户选择的缩放范围。
const performanceRows = computed(() => chartData.value.series.map(item => ({
  ...item,
  dailyChange: item.points.at(hoverIndex.value ?? -1)?.dailyChange,
})))

function hasData(item) {
  return covers(item.quote, months.value)
}

function selectRange(value) {
  months.value = value
  for (const item of items.value) {
    // 近期快照可能比完整历史新一个交易日，切换区间时按覆盖范围分别保留。
    if (item.quote) {
      const key = item.quote.history ? 'full' : item.quote.maxMonths ? 'limited' : 'recent'
      item.quotes ??= {}
      item.quotes[key] = item.quote
    }
    const match = chooseQuote(item.symbol, value, Object.values(item.quotes ?? {}))
    if (!match) {
      refresh(item)
      continue
    }
    item.quote = match
    item.name = match.name
    item.error = ''
  }
}

async function requestQuote(symbol, history) {
  if (import.meta.env.MODE === 'pages') return fetchQuote(symbol, history)
  let response
  try {
    response = await fetch(`/api/quotes/${symbol}${history ? '?history=1' : ''}`, {
      cache: 'no-store', signal: AbortSignal.timeout(history ? 55000 : 30000),
    })
  } catch {
    throw new Error('连接行情服务失败，请检查网络后重试')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.bars?.length) throw new Error(data?.error || '暂无行情，请稍后重试')
  return data
}

async function loadQuote(symbol, previous) {
  const quote = await resolveQuote(symbol, months.value, requestQuote, previous)
  // 行情只整批替换，避免为数万条历史记录创建 Vue 深层响应式代理。
  return markRaw(quote)
}

async function refresh(item) {
  if (item.loading) return
  item.loading = true
  item.error = ''
  try {
    item.quote = await loadQuote(item.symbol, item.quote)
    item.name = item.quote.name
  } catch (error) {
    item.error = error.message
  } finally {
    item.loading = false
  }
}

function refreshAll() {
  items.value.forEach(refresh)
}
onMounted(refreshAll)

async function addStock() {
  if (adding.value || full.value) return
  inputError.value = ''
  try {
    const symbol = stockSymbol(code.value.trim(), items.value.map(item => item.symbol))
    adding.value = true
    const quote = await loadQuote(symbol)
    const color = colors.find(value => !items.value.some(item => item.color === value))
    items.value.push({ symbol, name: quote.name, quote, color })
    code.value = ''
  } catch (error) {
    inputError.value = error.message
  } finally {
    adding.value = false
    await nextTick()
    field.value?.focus()
  }
}

function remove(item) {
  if (item.fixed) return
  items.value = items.value.filter(other => other.symbol !== item.symbol)
  inputError.value = ''
}

function showAll() {
  items.value.forEach(item => { item.hidden = false })
}
</script>

<template>
  <header class="topbar">
    <div class="wrap top-inner">
      <h1><span class="brand-icon"><ChartCandlestick :size="24" /></span>股票比对</h1>
      <form class="search" @submit.prevent="addStock">
        <div class="field">
          <Search :size="18" />
          <input ref="field" v-model="code" aria-label="股票代码" inputmode="numeric"
            :disabled="full || adding" :placeholder="full ? `已达到 ${MAX_STOCKS} 只上限` : '输入 6 位股票代码'"
            :aria-invalid="!!inputError" @input="inputError = ''" />
          <span class="count" title="已添加个股 / 个股上限">{{ stockCount }} / {{ MAX_STOCKS }}</span>
        </div>
        <button class="primary" :disabled="full || adding" type="submit">
          <LoaderCircle v-if="adding" class="spin" :size="17" />
          <Plus v-else :size="17" />{{ adding ? '加载中' : '添加对比' }}
        </button>
        <div v-if="inputError" role="alert" class="input-error">
          {{ inputError }}
          <button type="button" aria-label="关闭提示" @click="inputError = ''"><X :size="14" /></button>
        </div>
      </form>
      <div class="status">
        <span v-if="latest">行情日期 <time>{{ latest }}</time></span>
        <span v-else>{{ refreshing ? '正在获取行情' : '暂无行情' }}</span>
        <button class="tool" aria-label="刷新行情" title="刷新行情" :disabled="refreshing" @click="refreshAll">
          <RefreshCw :class="{ spin: refreshing }" :size="17" />
        </button>
      </div>
    </div>
  </header>

  <main class="wrap">
    <section class="panel plot" :class="{ expanded }" @keydown.esc="expanded = false">
      <div class="toolbar">
        <h2>走势对比</h2>
        <div class="ranges" role="group" aria-label="时间范围">
          <button v-for="[value, label] in ranges" :key="value" :aria-pressed="months === value"
            :disabled="adding || refreshing" @click="selectRange(value)">{{ label }}</button>
        </div>
        <div class="modes" role="group" aria-label="图表类型">
          <button :aria-pressed="mode === 'candlestick'" @click="mode = 'candlestick'">
            <ChartCandlestick :size="16" />日 K 线
          </button>
          <button :aria-pressed="mode === 'line'" @click="mode = 'line'">
            <ChartLine :size="16" />折线
          </button>
        </div>
        <button class="tool expand" :aria-label="expanded ? '退出全屏' : '全屏显示'" @click="expanded = !expanded">
          <Minimize2 v-if="expanded" :size="17" /><Maximize2 v-else :size="17" />
        </button>
      </div>
      <div class="legend">
        <div v-for="item in items" :key="item.symbol" class="legend-item"
          :class="{ muted: item.hidden }" :style="{ '--series': item.color }">
          <button :aria-label="(item.hidden ? '显示' : '隐藏') + item.name"
            :disabled="!hasData(item)" :title="item.hidden ? '点击显示' : '点击隐藏'" @click="item.hidden = !item.hidden">
            <span class="swatch"><Check v-if="!item.hidden" :size="12" :stroke-width="3.5" /></span>
            {{ item.name }}
            <span v-if="item.name !== item.symbol.toUpperCase()" class="ticker">{{ item.symbol.toUpperCase() }}</span>
          </button>
          <button v-if="!item.fixed" class="remove" :title="'移除' + item.name" :aria-label="'移除' + item.name" @click="remove(item)">
            <X :size="16" />
          </button>
        </div>
      </div>
      <div v-for="item in failures" :key="item.symbol" role="alert" class="notice">
        {{ item.name }}：{{ item.error }}{{ hasData(item) ? '（保留上次行情）' : '' }}
        <button @click="refresh(item)">重试</button>
      </div>
      <div v-if="backupCount || limited.length" class="backup-note" role="status">
        <Info :size="15" />
        <span>
          <template v-if="backupCount">{{ backupCount }} 项使用已保存行情，数据日期见下表。</template>
          <template v-for="item in limited" :key="item.symbol">
            {{ item.name }} 仅有最近 {{ item.quote.bars.length }} 条日线，涨跌幅按可用区间计算。
          </template>
        </span>
        <button :disabled="refreshing" @click="refreshAll">刷新</button>
      </div>
      <ComparisonChart v-if="visible" :data="chartData" :mode="mode" @hover-index="hoverIndex = $event" />
      <div v-else class="chart empty">
        <template v-if="refreshing"><LoaderCircle class="spin" />正在加载行情…</template>
        <template v-else-if="chartData.series.some(item => item.stats)">
          <EyeOff />当前走势已隐藏<button @click="showAll">显示全部</button>
        </template>
        <template v-else>暂无可展示的行情<button @click="refreshAll">重新加载</button></template>
      </div>
      <div class="caption">
        <span><Info :size="15" />以各自区间首个交易日的收盘价为 0%</span>
        <span v-if="mode === 'candlestick'" class="candle-key">
          <i></i>收高于开<i></i>收低于开
        </span>
      </div>
    </section>

    <section v-if="chartData.series.length" class="panel performance">
      <div class="table-heading">
        <h2>区间表现</h2>
        <span v-if="latest"><CalendarDays :size="15" />{{ chartData.dates[0] }} 至 {{ latest }}</span>
      </div>
      <div class="table-scroll">
        <table :class="{ tracking: hoverIndex !== null }">
          <thead><tr>
            <th>名称 / 代码</th>
            <th class="daily" title="相对上一有效交易日收盘价的涨跌幅">
              当日涨跌幅 <time :datetime="dailyDate">{{ dailyDate }}</time>
            </th>
            <th>最新价</th><th>区间涨跌幅</th><th>区间最高</th><th>区间最低</th><th>行情口径 / 来源</th>
            <th v-if="stockCount" class="action-cell">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="item in performanceRows" :key="item.symbol">
              <th scope="row">
                <span class="dot" :style="{ background: item.color }"></span>
                {{ item.name }} <span v-if="item.name !== item.symbol.toUpperCase()" class="ticker">{{ item.symbol.toUpperCase() }}</span>
              </th>
              <td class="daily" :class="{ up: item.dailyChange > 0, down: item.dailyChange < 0 }">
                {{ percent(item.dailyChange) }}
              </td>
              <td>{{ (item.latestPrice ?? item.stats?.close)?.toFixed(2) ?? '—' }}
                <small v-if="item.stats && (item.origin || item.partial || item.stats.date !== latest)">{{ item.stats.date }}</small>
              </td>
              <td :class="{ up: item.stats?.change > 0, down: item.stats?.change < 0 }">{{ percent(item.stats?.change) }}</td>
              <td>{{ item.stats?.high.toFixed(2) ?? '—' }}</td>
              <td>{{ item.stats?.low.toFixed(2) ?? '—' }}</td>
              <td class="source">
                {{ item.fixed ? '指数' : item.postAdjusted ? '后复权' : item.adjusted ? '前复权' : '不复权' }} · {{ item.source }}
                <small v-if="item.origin || item.partial">{{ item.origin }}{{ item.partial ? ' 近期数据' : '' }}</small>
              </td>
              <td v-if="stockCount" class="action-cell">
                <button v-if="!item.fixed" class="remove-stock" :aria-label="'从对比中移除' + item.name" @click="remove(item)">
                  移除
                </button>
                <span v-else>—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <footer>数据来源见区间表现 · 行情可能延迟，盘中日 K 线尚未收盘</footer>
  </main>
</template>
