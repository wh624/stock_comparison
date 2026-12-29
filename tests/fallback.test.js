import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchQuote } from '../src/quotes.js'
import { chooseQuote } from '../src/quoteCache.js'
import { exchangeSeries, buildSnapshot } from '../scripts/snapshots.js'

const day = '2026-12-28'
const bar = { date: day, open: 8, close: 9, low: 7, high: 10 }
const quote = { symbol: 'sh000001', name: '上证指数', source: '新浪财经', adjusted: false, bars: [bar] }

test('两个原行情源不可用时，长周期选用新浪普通日线，升序且不混用复权', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (!url.includes('sina.com.cn')) return new Response(null, { status: 501 })
    assert.equal(new URL(url).searchParams.get('datalen'), '9000')
    return Response.json([
      { day, open: '8', close: '9', high: '10', low: '7' },
      { day: '2001-08-27', open: '5', close: '6', high: '6', low: '4' },
    ])
  })
  const data = await fetchQuote('sh600519', true)
  assert.equal(data.source, '新浪财经')
  assert.equal(data.adjusted, false)
  assert.equal(data.bars[0].date, '2001-08-27')
  assert.deepEqual(data.bars[1], bar)
})

test('短周期所有普通来源失败后使用 AShareAPI，标出有限条数并正确解析 last', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (!url.includes('ashareapi.com')) throw new TypeError('网络断开')
    return Response.json({ ok: true, data: [{ ...bar, close: undefined, last: 9 }] })
  })
  const data = await fetchQuote('sh000001')
  assert.equal(data.name, '上证指数')
  assert.equal(data.partial, true)
  assert.equal(data.source, 'AShareAPI')
  assert.deepEqual(data.bars, [bar])
  await assert.rejects(fetchQuote('sh000001', true), /东方财富.*腾讯/)
})

test('相同代码的上证指数与深市个股不能共用缓存，短周期缓存不能充当完整历史', () => {
  const stock = { ...quote, symbol: 'sz000001', history: true }
  assert.equal(chooseQuote('sh000001', 60, [quote, stock]), undefined)
  assert.equal(chooseQuote('sh000001', 'all', [{ ...quote, partial: true, history: true }]), undefined)
  assert.equal(chooseQuote('sh000001', 12, [{ ...quote, maxMonths: 6 }]), undefined)
  assert.equal(chooseQuote('sh000001', 3, [{ ...quote, bars: [] }]), undefined)
})

test('优先完整覆盖，再按最后交易日选择，日期相同优先在线结果', () => {
  const newer = { ...quote, bars: [{ ...bar, date: '2026-12-29' }], origin: '快照' }
  const partial = { ...newer, partial: true }
  assert.equal(chooseQuote('sh000001', 3, [partial, quote]), quote)
  assert.equal(chooseQuote('sh000001', 3, [quote, newer]), newer)
  assert.equal(chooseQuote('sh000001', 3, [{ ...quote, origin: '缓存' }, quote]), quote)
})

test('交易所快照正确转换沪深开高低收，深交所近期日线不替代多年历史', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('yunhq.sse')) return Response.json({ code: '000001', kline: [[20261228, 8, 10, 7, 9]] })
    if (url.includes('www.szse')) return Response.json({ data: { code: '399006', picupdata: [[day, 8, 9, 7, 10]] } })
    throw new Error('断网')
  })
  const sh = await exchangeSeries('sh000001')
  const sz = await exchangeSeries('sz399006')
  assert.deepEqual(sh.bars, [bar])
  assert.deepEqual(sz.bars, [bar])
  assert.equal(sz.maxMonths, 6)
  const previous = { ...quote, symbol: 'sz399006', name: '创业板指', history: true }
  const result = await buildSnapshot('sz399006', { full: previous })
  assert.deepEqual(result.full, previous)
})
