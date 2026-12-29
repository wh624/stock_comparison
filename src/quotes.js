import { INDEXES } from './market.js'
import { fetchPrimary, parseBars, QuoteError, requestJson } from './quoteSource.js'

const sinaBase = 'https://money.finance.sina.com.cn/quotes_service/api/'

// 新浪没有开放 JSON 跨域读取。仅 Pages 使用原生 JSONP，在无同源权限的独立
// iframe 中运行，回调只传数据，不能访问应用 DOM、浏览器缓存或其他请求。
function sinaJsonp(query) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.sandbox = 'allow-scripts'
    frame.referrerPolicy = 'no-referrer'
    const timer = setTimeout(() => finish(null), 8000)
    function receive(event) {
      if (event.source === frame.contentWindow && event.origin === 'null') finish(event.data)
    }
    function finish(data) {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      frame.remove()
      if (Array.isArray(data)) resolve(data)
      else reject(new QuoteError(502, '新浪行情不可用'))
    }
    window.addEventListener('message', receive)
    const url = `${sinaBase}jsonp_v2.php/stockDaily/CN_MarketData.getKLineData?${query}`
    frame.srcdoc = `<meta name="referrer" content="no-referrer">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://money.finance.sina.com.cn">
      <script>function stockDaily(rows) { parent.postMessage(rows, '*') }</script>
      <script src="${url}" onerror="stockDaily(null)"></script>`
    document.body.append(frame)
  })
}

function normalize(symbol, rows, source, partial = false) {
  const index = INDEXES.find(item => item.symbol === symbol)
  const bars = parseBars(rows)
  if (!bars.length) throw new QuoteError(404, '未找到该证券的行情')
  return {
    symbol, name: index?.name ?? symbol.toUpperCase(), source, bars,
    adjusted: !index && source === 'AShareAPI',
    ...(partial && { partial: true }),
  }
}

export async function sinaSeries(symbol, history) {
  const query = new URLSearchParams({
    symbol, scale: '240', ma: 'no', datalen: history ? '9000' : '270',
  })
  const rows = typeof document === 'undefined'
    ? await requestJson(`${sinaBase}json_v2.php/CN_MarketData.getKLineData?${query}`)
    : await sinaJsonp(query)
  if (!Array.isArray(rows)) throw new QuoteError(502, '新浪行情不可用')
  return normalize(symbol, rows.map(row => [row?.day, row?.open, row?.close, row?.high, row?.low]), '新浪财经')
}

async function recentSeries(symbol) {
  const result = await requestJson(`https://api.ashareapi.com/v1/kline?code=${symbol}&period=day&count=30`)
  if (!result?.ok || !Array.isArray(result.data)) throw new QuoteError(502, '近期行情不可用')
  const rows = result.data.filter(row => row && (!row.symbol || row.symbol === symbol))
  return normalize(symbol, rows.map(row => [row.date, row.open, row.last, row.high, row.low]), 'AShareAPI', true)
}

export async function fetchQuote(symbol, history = false) {
  try {
    return await fetchPrimary(symbol, history)
  } catch (primaryError) {
    if (!(primaryError instanceof QuoteError)) throw primaryError
    try {
      return await sinaSeries(symbol, history)
    } catch (error) {
      if (!(error instanceof QuoteError)) throw error
    }
    // 匿名档仅有约 30 个交易日，不能参与多年走势。
    if (!history) {
      try {
        return await recentSeries(symbol)
      } catch (error) {
        if (!(error instanceof QuoteError)) throw error
      }
    }
    throw primaryError
  }
}
