import { INDEXES } from './market.js'

export function needsHistory(months) {
  return months === 'all' || months > 12
}

export function covers(quote, months) {
  if (!quote) return false
  if (needsHistory(months)) return quote.history && !quote.partial && !quote.maxMonths
  return !quote.maxMonths || months <= quote.maxMonths
}

function usable(quote, symbol) {
  return quote?.symbol === symbol && typeof quote.name === 'string' &&
    Array.isArray(quote.bars) && quote.bars.length > 0 &&
    quote.bars.every(bar => typeof bar?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(bar.date) &&
      [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite))
}

export function chooseQuote(symbol, months, choices) {
  return choices.filter(item => usable(item, symbol) && covers(item, months)).sort((a, b) =>
    Number(!!a.partial) - Number(!!b.partial) ||
    b.bars.at(-1).date.localeCompare(a.bars.at(-1).date) ||
    Number(!!a.origin) - Number(!!b.origin)
  )[0]
}

// 使用专用 Cache Storage，短期、完整历史分别保存，避免 localStorage 的同步大对象读写。
async function openCache() {
  try {
    return await globalThis.caches?.open('stock-comparison-quotes-v1')
  } catch {
    return null
  }
}

async function cachedQuote(cache, key) {
  try {
    const response = await cache?.match(key)
    if (response) return { ...await response.json(), origin: '缓存' }
  } catch {
    // 无痕模式、存储损坏时仍允许正常获取在线行情。
  }
}

async function save(cache, key, quote) {
  if (!cache) return
  try {
    await cache.put(key, Response.json(quote))
    const keys = await cache.keys()
    if (keys.length > 48) await Promise.all(keys.slice(0, -48).map(old => cache.delete(old)))
  } catch {
    // 缓存空间不足不应影响本次展示。
  }
}

async function snapshot(symbol) {
  if (!INDEXES.some(item => item.symbol === symbol)) return []
  try {
    const response = await fetch(`./quotes/${symbol}.json`, {
      cache: 'no-cache', signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return []
    const { full, recent } = await response.json()
    return [full, recent].filter(Boolean).map(item => ({ ...item, origin: '快照' }))
  } catch {
    return []
  }
}

export async function resolveQuote(symbol, months, request, current) {
  const history = needsHistory(months)
  const key = `./quotes/cache/${symbol}/${history ? 'full' : 'recent'}`
  const cache = await openCache()
  const stored = cachedQuote(cache, key)
  let live
  let failure
  try {
    live = { ...await request(symbol, history), history }
  } catch (error) {
    failure = error
  }

  // 新浪通常只到上一收盘日，快照可能更新。主数据源正常时不下载快照。
  const checkBackup = !live || live.partial || live.source === '新浪财经'
  const backups = checkBackup ? await snapshot(symbol) : []
  const prior = await stored
  const fullCache = !history && checkBackup
    ? await cachedQuote(cache, `./quotes/cache/${symbol}/full`) : null
  const quote = chooseQuote(symbol, months, [
    live, prior, fullCache, ...backups, current && { ...current, origin: current.origin || '上次行情' },
  ])
  if (!quote) throw failure ?? new Error('没有可用的行情数据，请稍后重试')
  if (quote.name === symbol.toUpperCase()) quote.name = current?.name || prior?.name || quote.name
  if (quote === live) await save(cache, key, quote)
  return quote
}
