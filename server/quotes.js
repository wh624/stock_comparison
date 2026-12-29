import { INDEXES, stockSymbol } from '../src/market.js'
import { QuoteError } from '../src/quoteSource.js'
import { fetchQuote } from '../src/quotes.js'

function isSupported(symbol) {
  if (INDEXES.some(index => index.symbol === symbol)) return true
  try {
    return stockSymbol(symbol.slice(2)) === symbol
  } catch {
    return false
  }
}

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

export async function quotesMiddleware(req, res, next) {
  const [path, query] = req.url.split('?')
  if (!path.startsWith('/api/quotes/')) return next()
  if (req.method !== 'GET') return send(res, 405, { error: '行情接口仅支持 GET 请求' })

  const symbol = path.slice('/api/quotes/'.length)
  if (!isSupported(symbol)) return send(res, 400, { error: '无效的证券代码，请检查交易所和代码' })

  try {
    const history = new URLSearchParams(query).get('history') === '1'
    return send(res, 200, await fetchQuote(symbol, history))
  } catch (error) {
    if (error instanceof QuoteError) return send(res, error.status, { error: error.message })
    return next(error)
  }
}
