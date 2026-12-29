import assert from 'node:assert/strict'
import test from 'node:test'
import { chartOptions, summary } from '../src/chart.js'

const dates = ['2026-10-12', '2026-10-13', '2026-10-14']
const points = [
  { date: dates[0], open: 9, close: 10, low: 8, high: 11, values: [-10, 0, -20, 10] },
  null,
  { date: dates[2], open: 12, close: 11, low: 10, high: 13, values: [20, 10, 0, 30] },
]
const stock = { symbol: 'sz000001', name: '平安银行', adjusted: true, color: '#2463eb', points }
const data = { dates, series: [stock, { ...stock, symbol: 'sh600000', hidden: true }] }

test('日 K 按开收低高绘制，停牌留空，隐藏序列不绘制', () => {
  const options = chartOptions(data, 'candlestick')
  assert.equal(options.series.length, 1)
  assert.equal(options.series[0].type, 'candlestick')
  assert.deepEqual(options.series[0].data, [points[0].values, '-', points[2].values])
  assert.deepEqual(options.xAxis.data, dates)
})

test('折线只取收盘涨跌幅，不连接停牌日', () => {
  const line = chartOptions(data, 'line').series[0]
  assert.equal(line.type, 'line')
  assert.deepEqual(line.data, [0, null, 10])
  assert.equal(line.connectNulls, false)
})

test('只有一个交易日或孤立交易点时折线仍显示标记', () => {
  for (const bars of [[null, null, points[0]], points]) {
    const [line] = chartOptions({ dates, series: [{ ...stock, points: bars }] }, 'line').series
    assert.equal(line.showSymbol, true)
    assert.equal(line.showAllSymbol, true)
  }
})

test('悬停展示对应交易日、实际价格与涨跌幅，名称不注入 HTML', () => {
  const tooltip = chartOptions({ dates, series: [{ ...stock, name: '<b>银行</b>' }] }, 'line').tooltip
  const content = tooltip.formatter([{ dataIndex: 2 }])
  for (const label of ['2026-10-14', '12.00', '11.00', '10.00', '13.00', '+10.00%']) {
    assert.ok(content.includes(label))
  }
  assert.ok(!content.includes('<b>银行</b>'))
  assert.match(tooltip.formatter([{ dataIndex: 1 }]), /无行情/)
})

test('区间统计忽略停牌，不把无行情视为零', () => {
  assert.deepEqual(summary([...points, null]), { close: 11, change: 10, low: 8, high: 13, date: dates[2] })
  assert.equal(summary([null]), null)
})

test('跨年横轴包含年份，后复权的悬浮报价标明价格口径', () => {
  const options = chartOptions({
    dates: ['1990-12-19', '2010-06-01', '2026-10-14'],
    series: [{ ...stock, postAdjusted: true }],
  }, 'candlestick')
  assert.match(options.xAxis.axisLabel.formatter('1990-12-19'), /1990/)
  assert.match(options.tooltip.formatter([{ dataIndex: 2 }]), /后复权/)
})
