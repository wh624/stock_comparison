export const INDEXES = [
  { symbol: 'sh000001', name: '上证指数' },
  { symbol: 'sz399006', name: '创业板指' },
]
export const MAX_STOCKS = 10

const indexSymbols = new Set(INDEXES.map(index => index.symbol))
const exchanges = [
  ['sh', /^(600|601|603|605|688|689)/],
  ['sz', /^(000|001|002|003|300|301|302)/],
  ['bj', /^920/],
]

export function stockSymbol(code, selectedSymbols = []) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    throw new Error('请输入六位数字股票代码')
  }
  if (/^(43|83|87|88)/.test(code)) {
    throw new Error('北交所股票请使用 920 开头的现行代码')
  }
  const exchange = exchanges.find(([, pattern]) => pattern.test(code))
  if (!exchange || code === '000000') throw new Error('请输入沪深北 A 股代码')

  const symbol = exchange[0] + code
  if (selectedSymbols.includes(symbol)) throw new Error(`已添加股票 ${code}，请勿重复添加`)
  if (selectedSymbols.filter(item => !indexSymbols.has(item)).length >= MAX_STOCKS) {
    throw new Error(`最多同时比对 ${MAX_STOCKS} 只个股，请先移除一只`)
  }
  return symbol
}

function monthsBefore(date, months) {
  const [year, month, day] = date.split('-').map(Number)
  // 目标月没有同一天时取月末，避免 3 月 31 日倒推一个月溢出到 3 月。
  const end = new Date(Date.UTC(year, month - months, 0))
  end.setUTCDate(Math.min(day, end.getUTCDate()))
  return end.toISOString().slice(0, 10)
}

export function compare(quotes, months) {
  const latest = quotes.map(quote => quote.bars.at(-1)?.date).filter(Boolean).sort().at(-1)
  const start = latest && months !== 'all' ? monthsBefore(latest, months) : ''
  const allDates = new Set()
  const calendars = quotes.map(({ bars, postBars, lastNonPositive }) => {
    const postAdjusted = Boolean(postBars && lastNonPositive >= start)
    const byDate = new Map()
    let priorClose = null
    for (const bar of postAdjusted ? postBars : bars) {
      if (!Number.isFinite(bar.close) || bar.close <= 0) continue
      if (bar.date < start) {
        // 区间首日的涨跌幅仍需使用区间外的前收盘价。
        priorClose = bar.close
        continue
      }
      allDates.add(bar.date)
      byDate.set(bar.date, bar)
    }
    return { byDate, postAdjusted, priorClose }
  })

  const dates = [...allDates].sort()
  const series = quotes.map(({ symbol, name, adjusted, bars }, index) => {
    const { byDate, postAdjusted, priorClose } = calendars[index]
    let previousClose = priorClose
    let base
    const points = dates.map(date => {
      const bar = byDate.get(date)
      if (!bar) return null
      base ??= bar.close
      const { open, close, low, high } = bar
      const values = [open, close, low, high].map(price => (price / base - 1) * 100)
      const dailyChange = previousClose == null ? null : (close - previousClose) / previousClose * 100
      previousClose = close
      return { date, open, close, low, high, values, dailyChange }
    })
    const result = { symbol, name, adjusted, points }
    if (postAdjusted) {
      result.postAdjusted = true
      result.latestPrice = bars.at(-1).close
    }
    return result
  })
  return { dates, series }
}
