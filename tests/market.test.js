import assert from 'node:assert/strict'
import test from 'node:test'
import { INDEXES, MAX_STOCKS, stockSymbol, compare } from '../src/market.js'
import { quotesMiddleware } from '../server/quotes.js'

test('固定两个指数，000001 个股与上证指数互不冲突', () => {
  assert.deepEqual(INDEXES, [
    { symbol: 'sh000001', name: '上证指数' },
    { symbol: 'sz399006', name: '创业板指' },
  ])
  assert.equal(stockSymbol('000001', INDEXES.map(i => i.symbol)), 'sz000001')
})

test('沪深北 A 股代码段映射到对应交易所', () => {
  for (const symbol of [
    'sh600519', 'sh601318', 'sh603259', 'sh605499', 'sh688981',
    'sz001979', 'sz002594', 'sz003816', 'sz300750', 'sz301269', 'sz302132',
    'bj920799', 'bj920002',
  ]) {
    assert.equal(stockSymbol(symbol.slice(2), []), symbol)
  }
})

test('拒绝北交所历史代码和新三板代码，提示使用现行代码', () => {
  for (const code of ['430047', '830799', '873001', '880001']) {
    assert.throws(() => stockSymbol(code), /920/)
  }
})

test('拒绝非六位字符串、指数、基金、B 股及未知代码段', () => {
  for (const code of [600519, null, '00001', '0000001', '60051x', ' 600519',
    '399006', '510300', '200002', '900901', '666666', '999999']) {
    assert.throws(() => stockSymbol(code, []), /代码/)
  }
})

test('重复和第十一只个股被拒绝，移除后可补加，指数不占名额', () => {
  assert.equal(MAX_STOCKS, 10)
  const selected = [...INDEXES.map(i => i.symbol), 'sh600519', 'sz000001', 'bj920002', 'sz300750']
  assert.throws(() => stockSymbol('000001', selected), /重复|已添加|已存在/)
  for (const code of ['601318', '600000', '000333', '600036', '000858', '600900']) {
    selected.push(stockSymbol(code, selected))
  }
  assert.equal(selected.length, 12)
  assert.throws(() => stockSymbol('002594', selected), /10/)
  selected.pop()
  assert.equal(stockSymbol('002594', selected), 'sz002594')
})

const bar = (date, close, open = close, low = close, high = close) =>
  ({ date, open, close, low, high })

test('按交易日并集对齐，缺失日留空，按区间内各自首个收盘折算开收低高', () => {
  const first = bar('2026-01-05', 8, 7, 6, 9)
  const last = bar('2026-01-07', 10, 9, 8, 12)
  const ipo = bar('2026-01-06', 20, 20, 15, 25)
  const index = { ...INDEXES[1], adjusted: false }
  const stock = { symbol: 'sz000001', name: '平安银行', adjusted: true }
  const quotes = [
    { ...stock, bars: [ipo] },
    { ...index, bars: [bar('2025-12-05', 4), first, last] },
  ]
  assert.deepEqual(compare(quotes, 1), {
    dates: ['2026-01-05', '2026-01-06', '2026-01-07'],
    series: [
      { ...stock, points: [null, { ...ipo, dailyChange: null, values: [0, 0, -25, 25] }, null] },
      { ...index, points: [
        { ...first, dailyChange: 100, values: [-12.5, 0, -25, 12.5] },
        null,
        { ...last, dailyChange: 25, values: [12.5, 25, 0, 50] },
      ] },
    ],
  })
})

test('首日可用区间外前收，停牌后用上一有效收盘，单日涨幅独立于区间涨幅', () => {
  const quotes = [
    { ...INDEXES[0], bars: [
      bar('2026-08-31', 100), bar('2026-09-01', 80), bar('2026-09-04', 90), bar('2026-12-01', 90),
    ] },
    { ...INDEXES[1], bars: [bar('2026-09-02', 50)] },
  ]
  const [first, second] = compare(quotes, 3).series
  assert.deepEqual(first.points.map(point => point?.dailyChange ?? null), [-20, null, 12.5, 0])
  assert.equal(first.points[0].values[1], 0)
  assert.equal(second.points[1].dailyChange, null)
})

test('自然月以全局最新日倒推，包含边界，跨年及闰月按月末截断', () => {
  const dates = ['2023-03-30', '2023-03-31', '2023-09-29', '2023-09-30',
    '2023-12-30', '2023-12-31', '2024-02-28', '2024-02-29', '2024-03-31']
  const quotes = [{ ...INDEXES[0], adjusted: false, bars: dates.map(date => bar(date, 10)) }]
  for (const [months, offset] of [[1, 7], [3, 5], [6, 3], [12, 1]]) {
    assert.deepEqual(compare(quotes, months).dates, dates.slice(offset))
  }
})

test('近3年、近5年、全部分别取自然月边界与最早交易日，重新计算基准', () => {
  const dates = ['1990-12-19', '2021-12-28', '2021-12-29', '2023-12-28', '2023-12-29', '2026-12-29']
  const quotes = [{ ...INDEXES[0], bars: dates.map((date, i) => bar(date, 10 + i)) }]
  for (const [months, offset] of [[36, 4], [60, 2], ['all', 0]]) {
    const view = compare(quotes, months)
    assert.deepEqual(view.dates, dates.slice(offset))
    assert.equal(view.series[0].points[0].values[1], 0)
  }
})

test('长周期请求使用交易所前缀，区分上证指数和同代码深市个股', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: { code: '000001', name: '测试', klines: ['1991-04-03,10,11,12,8'] },
  }))
  for (const [symbol, secid] of [['sh000001', '1.000001'], ['sz000001', '0.000001']]) {
    const result = await request(`/api/quotes/${symbol}?history=1`)
    assert.equal(result.status, 200)
    assert.equal(result.body.source, '东方财富')
    const params = new URL(fetch.mock.calls.at(-1).arguments[0]).searchParams
    assert.equal(params.get('secid'), secid)
    assert.ok(Number(params.get('lmt')) >= 10000)
  }
})

function tencentPage(symbol, rows, field = 'day') {
  return Response.json({ data: { [symbol]: { qt: { [symbol]: ['1', '测试行情'] }, [field]: rows } } })
}

const indexPage = Array.from({ length: 2000 }, (_, i) => [
  new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), 10, 11, 12, 9,
])

test('东方财富断开连接时分段加载腾讯指数，按日期升序返回完整历史', async t => {
  const urls = []
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('eastmoney.com')) throw new TypeError('fetch failed')
    urls.push(new URL(url).searchParams.get('param'))
    return tencentPage('sh000001', urls.length === 1 ? indexPage : [['1990-12-19', 99, 100, 101, 98]])
  })
  const { status, body } = await request('/api/quotes/sh000001?history=1')
  assert.equal(status, 200)
  assert.equal(body.source, '腾讯行情')
  assert.equal(body.bars.length, 2001)
  assert.equal(body.bars[0].date, '1990-12-19')
  assert.equal(body.bars[1].date, '2020-01-01')
  assert.deepEqual(urls, ['sh000001,day,,,2000,qfq', 'sh000001,day,,2019-12-31,2000,qfq'])
})

test('东方财富空响应或无可用记录时切换到腾讯', async t => {
  for (const body of ['', '{"data":null}', '{"data":{"code":"399006","klines":[]}}']) {
    t.mock.method(globalThis, 'fetch', async url => url.includes('eastmoney.com')
      ? new Response(body)
      : tencentPage('sz399006', [['2010-06-02', 99, 100, 101, 98]]))
    const result = await request('/api/quotes/sz399006?history=1')
    assert.equal(result.status, 200)
    assert.equal(result.body.source, '腾讯行情')
    t.mock.restoreAll()
  }
})

test('主源后复权失败时整段切换到腾讯，前后复权不混源', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('eastmoney.com')) {
      if (url.includes('fqt=2')) return new Response(null, { status: 503 })
      return Response.json({ data: { code: '600519', name: '原来源', klines: ['2001-08-27,-1,-1,-1,-1'] } })
    }
    const post = url.endsWith('hfq')
    return tencentPage('sh600519', [
      ['2001-08-27', 1, post ? 10 : -2, 11, post ? 1 : -3],
      ['2026-12-29', 5, post ? 50 : 6, 55, 4],
    ], post ? 'hfqday' : 'qfqday')
  })
  const { body, status } = await request('/api/quotes/sh600519?history=1')
  assert.equal(status, 200)
  assert.equal(body.source, '腾讯行情')
  assert.equal(body.bars[0].close, -2)
  assert.equal(body.postBars[0].close, 10)
  assert.equal(compare([body], 'all').series[0].points.at(-1).values[1], 400)
})

test('备用源分页中断或重复时不返回截断的历史行情', async t => {
  for (const broken of [true, false]) {
    t.mock.method(globalThis, 'fetch', async url => {
      if (url.includes('eastmoney.com') || (broken && url.includes('2019-12-31'))) throw new Error('断开')
      return tencentPage('sh000001', indexPage)
    })
    const result = await request('/api/quotes/sh000001?history=1')
    assert.equal(result.status, 502)
    assert.match(result.body.error, /东方财富.*腾讯/)
    t.mock.restoreAll()
  }
})

test('仅在区间包含非正价格时整段后复权，保留上市首日和最新价', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const post = new URL(url).searchParams.get('fqt') === '2'
    return Response.json({ data: { code: '600519', name: '贵州茅台', klines: post
      ? ['2001-08-27,11,10,12,9', '2025-12-29,25,25,26,24', '2026-12-29,40,40,41,39']
      : ['2001-08-27,1,1,2,-1', '2025-12-29,4,4,5,3', '2026-12-29,8,8,9,7'] } })
  })
  const result = await request('/api/quotes/sh600519?history=1')
  assert.equal(result.status, 200)
  const all = compare([result.body], 'all').series[0]
  assert.equal(all.postAdjusted, true)
  assert.equal(all.points[0].close, 10)
  assert.equal(all.points.at(-1).values[1], 300)
  assert.equal(all.latestPrice, 8)
  const recent = compare([result.body], 60).series[0]
  assert.ok(!recent.postAdjusted)
  assert.equal(recent.points.at(-1).values[1], 100)
})

test('空行情不崩溃，零收盘不能成为基准，区间内无行情的序列保留空位', () => {
  assert.deepEqual(compare([], 3), { dates: [], series: [] })
  const result = compare([
    { ...INDEXES[0], adjusted: false, bars: [bar('2026-01-05', 0), bar('2026-01-06', 10)] },
    { ...INDEXES[1], adjusted: false, bars: [bar('2026-01-05', 20)] },
  ], 3)
  assert.equal(result.series[0].points[0], null)
  assert.equal(result.series[0].points[1].values[1], 0)
  assert.equal(result.series[1].points[1], null)
})

async function request(url, method = 'GET') {
  const headers = {}
  const res = {
    setHeader(key, value) { headers[key.toLowerCase()] = value },
    end(text) { this.body = JSON.parse(text) },
  }
  let passed = false
  await quotesMiddleware({ url, method }, res, () => { passed = true })
  if (passed) return 'next'
  assert.match(headers['content-type'], /application\/json/)
  return { status: res.statusCode, body: res.body }
}

test('仅接管行情路径，拒绝错误前缀、非法代码和非 GET 请求', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('不应发起外部请求'))
  assert.equal(await request('/src/main.js'), 'next')
  assert.equal(await request('/api/quotes-extra'), 'next')
  for (const symbol of ['sz600519', 'sh399006', 'sh999999', 'sh600519,week', '']) {
    const { status, body } = await request(`/api/quotes/${symbol}`)
    assert.equal(status, 400)
    assert.match(body.error, /代码/)
  }
  assert.equal((await request('/api/quotes/sh000001', 'POST')).status, 405)
  assert.equal(fetch.mock.callCount(), 0)
})

test('优先前复权，转换腾讯开收高低、升序排列，丢弃多余字段和无效行', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    code: 0,
    data: { sz000001: {
      qt: { sz000001: ['51', '平安银行', '000001'] },
      qfqday: [
        ['2026-01-06', '9', '10', '12', '8', '12345', {}],
        ['2026-01-05', '7', '8', '9', '6', '321'],
        ['2026-01-07', '8', '-', '9', '6'],
        ['无效日期', '7', '8', '9', '6'],
      ],
      day: [['2026-01-05', '8', '9', '10', '7']],
    } },
  }))
  assert.deepEqual(await request('/api/quotes/sz000001?foo=bar'), {
    status: 200,
    body: {
      symbol: 'sz000001', name: '平安银行', adjusted: true, source: '腾讯行情',
      bars: [bar('2026-01-05', 8, 7, 6, 9), bar('2026-01-06', 10, 9, 8, 12)],
    },
  })
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(String(url), 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz000001,day,,,270,qfq')
  assert.ok(options.signal instanceof AbortSignal)
})

test('两个指数均可返回普通日线，标明未复权', async t => {
  for (const { symbol, name } of INDEXES) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({
      code: 0,
      data: { [symbol]: {
        qt: { [symbol]: ['1', name] }, qfqday: [], day: [['2026-01-05', '7', '8', '9', '6']],
      } },
    }))
    assert.deepEqual(await request(`/api/quotes/${symbol}`), {
      status: 200,
      body: { symbol, name, adjusted: false, source: '腾讯行情', bars: [bar('2026-01-05', 8, 7, 6, 9)] },
    })
    t.mock.restoreAll()
  }
})

test('北交所从东方财富获取前复权历史行情，避免仅返回当日数据', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: { code: '920001', name: '纬达光电', klines: [
      '2026-12-28,8.7,8.6,8.8,8.5,2300',
      '2026-12-29,8.6,8.8,8.9,8.4,4500',
    ] },
  }))
  assert.deepEqual(await request('/api/quotes/bj920001'), {
    status: 200,
    body: {
      symbol: 'bj920001', name: '纬达光电', adjusted: true, source: '东方财富',
      bars: [bar('2026-12-28', 8.6, 8.7, 8.5, 8.8), bar('2026-12-29', 8.8, 8.6, 8.4, 8.9)],
    },
  })
  const url = new URL(fetch.mock.calls[0].arguments[0])
  assert.equal(url.searchParams.get('secid'), '0.920001')
  assert.equal(url.searchParams.get('fqt'), '1')
})

for (const [label, upstream, status, message] of [
  ['代码不存在', () => Response.json({ code: 0, data: {} }), 404, /代码|行情/],
  ['日线为空', () => Response.json({ data: { sz000001: { day: [] } } }), 404, /行情/],
  ['网络中断', () => { throw new Error('connection reset') }, 502, /行情/],
  ['上游错误', () => new Response(null, { status: 503 }), 502, /行情/],
  ['上游超时', () => { throw new DOMException('timeout', 'TimeoutError') }, 504, /超时/],
]) {
  test(`${label}时返回中文 JSON 错误`, async t => {
    t.mock.method(globalThis, 'fetch', upstream)
    const result = await request('/api/quotes/sz000001')
    assert.equal(result.status, status)
    assert.deepEqual(Object.keys(result.body), ['error'])
    assert.match(result.body.error, message)
  })
}
