import { INDEXES } from './market.js'

function historyUrl(symbol, history, adjustment) {
  const market = symbol.startsWith('sh') ? 1 : 0
  return `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${market}.${symbol.slice(2)}` +
    '&fields1=f1,f2,f3,f4,f5&fields2=f51,f52,f53,f54,f55&klt=101' +
    `&fqt=${adjustment}&beg=0&end=20500101&lmt=${history ? 20000 : 270}`
}

function parseBars(rows, keepNonPositive = false) {
  if (!Array.isArray(rows)) return []
  const bars = []
  for (const row of rows) {
    if (!Array.isArray(row)) continue
    const [date] = row
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const time = Date.parse(date)
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) continue

    // 两个数据源均返回开、收、高、低，后续成交量等字段不透传。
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

function parseTencent(symbol, data) {
  const quote = data?.[symbol]
  const name = quote?.qt?.[symbol]?.[1]
  const adjustedBars = parseBars(quote?.qfqday, true)
  const adjusted = adjustedBars.length > 0
  return { symbol, name, adjusted, bars: adjusted ? adjustedBars : parseBars(quote?.day) }
}

export class QuoteError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function requestData(url) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) throw new QuoteError(502, '行情服务暂不可用，请稍后重试')
    return (await response.json())?.data
  } catch (error) {
    if (error instanceof QuoteError) throw error
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      throw new QuoteError(504, '请求行情超时，请稍后重试')
    }
    throw new QuoteError(502, '获取行情失败，请稍后重试')
  }
}

export async function fetchQuote(symbol, history = false) {
  // 腾讯短周期接口限制单次条数。多年走势和北交所使用东方财富日线。
  let quote
  if (history || symbol.startsWith('bj')) {
    const adjusted = !INDEXES.some(index => index.symbol === symbol)
    const data = await requestData(historyUrl(symbol, history, adjusted ? 1 : 0))
    quote = { symbol, name: data?.name, adjusted, bars: parseHistory(symbol, data, adjusted) }
  } else {
    const data = await requestData(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,,,270,qfq`)
    quote = parseTencent(symbol, data)
  }
  if (typeof quote.name !== 'string' || !quote.name.trim() || !quote.bars.length) {
    throw new QuoteError(404, '未找到该证券的行情，请检查代码或稍后重试')
  }
  // 保留两套独立序列，由所选区间决定口径，不在同一条走势中拼接复权价。
  const invalid = quote.bars.findLast(bar => Math.min(bar.low, bar.open, bar.close, bar.high) <= 0)
  if (quote.adjusted && invalid) {
    const data = await requestData(historyUrl(symbol, history, 2))
    quote.postBars = parseHistory(symbol, data, false)
    if (!quote.postBars.length) throw new QuoteError(502, '后复权历史行情暂不可用，请重试')
    quote.lastNonPositive = invalid.date
  }
  return quote
}
