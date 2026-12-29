import { INDEXES } from './market.js'

function historyUrl(symbol, history, adjustment) {
  const market = symbol.startsWith('sh') ? 1 : 0
  return `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${market}.${symbol.slice(2)}` +
    '&fields1=f1,f2,f3,f4,f5&fields2=f51,f52,f53,f54,f55&klt=101' +
    `&fqt=${adjustment}&beg=0&end=20500101&lmt=${history ? 20000 : 270}`
}

export function parseBars(rows, keepNonPositive = false) {
  if (!Array.isArray(rows)) return []
  const bars = []
  for (const row of rows) {
    if (!Array.isArray(row)) continue
    const [date] = row
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const time = Date.parse(date)
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) continue

    // 各数据源在调用前统一为日期、开、收、高、低。
    const prices = row.slice(1, 5)
    if (prices.length !== 4 || prices.some(value => value == null || value === '')) continue
    const [open, close, high, low] = prices.map(Number)
    if (![open, close, high, low].every(price => Number.isFinite(price) && (keepNonPositive || price > 0))) continue
    bars.push({ date, open, close, low, high })
  }
  return bars.sort((a, b) => a.date.localeCompare(b.date))
}

function parseHistory(symbol, data, keepNonPositive) {
  const rows = data?.code === symbol.slice(2) && Array.isArray(data.klines)
    ? data.klines.map(line => typeof line === 'string' ? line.split(',') : null)
    : []
  return parseBars(rows, keepNonPositive)
}

export class QuoteError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function requestJson(url) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) throw new QuoteError(502, '行情服务暂不可用，请稍后重试')
    return await response.json()
  } catch (error) {
    if (error instanceof QuoteError) throw error
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      throw new QuoteError(504, '请求行情超时，请稍后重试')
    }
    throw new QuoteError(502, '获取行情失败，请稍后重试')
  }
}

async function requestData(url) {
  return (await requestJson(url))?.data
}

async function eastmoneySeries(symbol, history, post) {
  const adjusted = !INDEXES.some(index => index.symbol === symbol)
  const data = await requestData(historyUrl(symbol, history, adjusted ? (post ? 2 : 1) : 0))
  return {
    symbol, source: '东方财富', name: data?.name, adjusted,
    bars: parseHistory(symbol, data, adjusted && !post),
  }
}

async function tencentSeries(symbol, history, post) {
  const index = INDEXES.some(item => item.symbol === symbol)
  const limit = history ? (index ? 2000 : 640) : 270
  const adjustment = post ? 'hfq' : 'qfq'
  const pages = []
  let end = ''
  let name
  let field

  // 腾讯按截止日向前返回日线。逐页取到上市日，不把单页上限当成全部历史。
  while (true) {
    const param = `${symbol},day,,${end},${limit},${adjustment}`
    const data = await requestData(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${param}`)
    const quote = data?.[symbol]
    name ??= quote?.qt?.[symbol]?.[1]
    if (end && Array.isArray(quote?.day) && !quote.day.length && !quote[`${adjustment}day`]?.length) break
    field ??= quote?.[`${adjustment}day`]?.length ? `${adjustment}day` : 'day'
    const rows = quote?.[field]
    const bars = parseBars(rows, field === 'qfqday')
    if (!bars.length && !end) break
    if (!bars.length || (end && bars.at(-1).date > end) || pages.length >= 32) {
      throw new QuoteError(502, '腾讯历史行情分段异常，请重试')
    }
    pages.push(bars)
    if (!history || rows.length < limit) break
    end = new Date(Date.parse(bars[0].date) - 86400000).toISOString().slice(0, 10)
  }
  if (post && field !== 'hfqday') throw new QuoteError(502, '腾讯后复权行情不可用')
  return { symbol, source: '腾讯行情', name, adjusted: field !== 'day', bars: pages.reverse().flat() }
}

async function loadFrom(provider, symbol, history) {
  const quote = await provider(symbol, history, false)
  if (typeof quote.name !== 'string' || !quote.name.trim() || !quote.bars.length) {
    throw new QuoteError(404, '未找到该证券的行情，请检查代码或稍后重试')
  }
  // 保留两套独立序列，由所选区间决定口径，不在同一条走势中拼接复权价。
  const invalid = quote.bars.findLast(bar => Math.min(bar.low, bar.open, bar.close, bar.high) <= 0)
  if (quote.adjusted && invalid) {
    const postQuote = await provider(symbol, history, true)
    quote.postBars = postQuote.bars
    if (!quote.postBars.length) throw new QuoteError(502, '后复权历史行情暂不可用，请重试')
    quote.lastNonPositive = invalid.date
  }
  return quote
}

export async function fetchPrimary(symbol, history = false) {
  // 北交所在腾讯可能仅有当日数据，不能作为历史数据源。
  if (symbol.startsWith('bj')) return loadFrom(eastmoneySeries, symbol, history)
  if (!history) return loadFrom(tencentSeries, symbol, false)

  try {
    return await loadFrom(eastmoneySeries, symbol, true)
  } catch (error) {
    if (!(error instanceof QuoteError)) throw error
    // 包括后复权失败：整只证券重新加载，避免不同来源的价格混在一起。
    try {
      return await loadFrom(tencentSeries, symbol, true)
    } catch (fallbackError) {
      if (!(fallbackError instanceof QuoteError)) throw fallbackError
      if (error.status === 404 && fallbackError.status === 404) throw fallbackError
      throw new QuoteError(502, '东方财富和腾讯行情均未能加载历史数据，请稍后重试')
    }
  }
}
