import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { INDEXES } from '../src/market.js'
import { parseBars, requestJson } from '../src/quoteSource.js'
import { sinaSeries } from '../src/quotes.js'
import { chooseQuote } from '../src/quoteCache.js'

export async function exchangeSeries(symbol) {
  const index = INDEXES.find(item => item.symbol === symbol)
  if (!index) throw new Error('仅生成两个默认指数快照')
  const sh = symbol === 'sh000001'
  const url = sh
    ? 'https://yunhq.sse.com.cn:32042/v1/sh1/dayk/000001?select=date,open,high,low,close,volume&begin=0&end=-1'
    : 'https://www.szse.cn/api/market/ssjjhq/getHistoryData?marketId=1&code=399006&cycleType=32'
  const response = await requestJson(url)
  const data = sh ? response : response?.data
  if (data?.code !== symbol.slice(2)) throw new Error('交易所返回的指数代码不匹配')
  const rows = sh
    ? data.kline.map(([date, open, high, low, close]) => [
        String(date).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'), open, close, high, low,
      ])
    : data.picupdata.map(([date, open, close, low, high]) => [date, open, close, high, low])
  return {
    ...index, source: sh ? '上交所' : '深交所', adjusted: false,
    bars: parseBars(rows), history: sh, ...(!sh && { maxMonths: 6 }),
  }
}

export async function buildSnapshot(symbol, previous = {}) {
  const exchange = await exchangeSeries(symbol).catch(() => null)
  const full = []
  const firstYear = symbol === 'sh000001' ? '1990' : '2010'
  if (exchange?.history && exchange.bars[0]?.date.startsWith(firstYear)) full.push(exchange)
  if (!full.length) {
    const sina = await sinaSeries(symbol, true).catch(() => null)
    if (sina?.bars[0]?.date.startsWith(firstYear)) full.push({ ...sina, history: true })
  }
  const history = chooseQuote(symbol, 'all', [...full, previous.full])
  // 深交所只提供约 201 根日 K，单独存放，不能覆盖或拼接完整历史。
  const recent = chooseQuote(symbol, 6, [
    exchange?.maxMonths && exchange.bars.length >= 130 ? exchange : null, previous.recent,
  ])
  return { full: history, recent }
}

async function generate() {
  const folder = new URL('../public/quotes/', import.meta.url)
  await mkdir(folder, { recursive: true })
  for (const { symbol, name } of INDEXES) {
    const file = new URL(`${symbol}.json`, folder)
    const previous = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}))
    const data = await buildSnapshot(symbol, previous)
    if (!data.full && !data.recent) {
      console.warn(`${name} 无可用快照，保留线上请求和浏览器缓存`)
      continue
    }
    await writeFile(file, JSON.stringify(data))
    for (const item of [data.full, data.recent].filter(Boolean)) {
      console.log(name, item.source, item.bars.length, item.bars[0].date, item.bars.at(-1).date)
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await generate()
