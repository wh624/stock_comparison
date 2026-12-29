import { INDEXES, stockSymbol } from '../src/market.js'

function quoteUrl(symbol) {
  // 腾讯的北交所接口可能仅有当天一根日 K，改用东方财富的前复权日线。
  if (symbol.startsWith('bj')) {
    return `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=0.${symbol.slice(2)}` +
      '&fields1=f1,f2,f3,f4,f5&fields2=f51,f52,f53,f54,f55,f56&klt=101&fqt=1&end=20500101&lmt=270'
  }
  return `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,,,270,qfq`
}

function isSupported(symbol) {
  if (INDEXES.some(index => index.symbol === symbol)) return true
  try {
    return stockSymbol(symbol.slice(2)) === symbol
  } catch {
    return false
  }
}

function parseBars(rows) {
  if (!Array.isArray(rows)) return []
  const bars = []
  for (const row of rows) {
    if (!Array.isArray(row)) continue
    const [date] = row
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const time = Date.parse(date)
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) continue

    // 两个数据源均返回开、收、高、低，后续成交量等字段不透传。
    const [open, close, high, low] = row.slice(1, 5).map(Number)
    if (![open, close, high, low].every(price => Number.isFinite(price) && price > 0)) continue
    bars.push({ date, open, close, low, high })
  }
  return bars.sort((a, b) => a.date.localeCompare(b.date))
}

function parseQuote(symbol, data) {
  if (symbol.startsWith('bj')) {
    const rows = data?.code === symbol.slice(2) && Array.isArray(data.klines)
      ? data.klines.map(line => typeof line === 'string' ? line.split(',') : null)
      : []
    return { symbol, name: data?.name, adjusted: true, bars: parseBars(rows) }
  }
  const quote = data?.[symbol]
  const name = quote?.qt?.[symbol]?.[1]
  const adjustedBars = parseBars(quote?.qfqday)
  const adjusted = adjustedBars.length > 0
  return { symbol, name, adjusted, bars: adjusted ? adjustedBars : parseBars(quote?.day) }
}

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

export async function quotesMiddleware(req, res, next) {
  const [path] = req.url.split('?')
  if (!path.startsWith('/api/quotes/')) return next()
  if (req.method !== 'GET') return send(res, 405, { error: '行情接口仅支持 GET 请求' })

  const symbol = path.slice('/api/quotes/'.length)
  if (!isSupported(symbol)) return send(res, 400, { error: '无效的证券代码，请检查交易所和代码' })

  let data
  try {
    const response = await fetch(quoteUrl(symbol), {
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return send(res, 502, { error: '行情服务暂不可用，请稍后重试' })
    data = await response.json()
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return send(res, 504, { error: '请求行情超时，请稍后重试' })
    }
    return send(res, 502, { error: '获取行情失败，请稍后重试' })
  }

  const quote = parseQuote(symbol, data?.data)
  if (typeof quote.name !== 'string' || !quote.name.trim() || !quote.bars.length) {
    return send(res, 404, { error: '未找到该证券的行情，请检查代码或稍后重试' })
  }
  return send(res, 200, quote)
}
