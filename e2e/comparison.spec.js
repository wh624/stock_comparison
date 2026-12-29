import { expect, test } from '@playwright/test'

const instruments = {
  sh000001: '上证指数', sz399006: '创业板指', sz000001: '平安银行', sh600519: '贵州茅台',
  sz300750: '宁德时代', sh600000: '浦发银行', sz002594: '比亚迪', sh601318: '中国平安',
  sz000333: '美的集团', sh600036: '招商银行', sz000858: '五粮液', sh600900: '长江电力', sh601398: '工商银行',
}

test.beforeEach(async ({ page }) => {
  // Pages 只有静态文件，测试时也禁止依赖本机 Node 行情代理。
  await page.route('**/api/quotes/*', route => route.abort())
  // 这些用例只测试腾讯和东方财富；禁止隔离帧访问真实的备用服务。
  await page.route('**/stock_comparison/', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'Content-Security-Policy': "script-src 'self' 'unsafe-inline'" } })
  })
  await page.route('https://api.ashareapi.com/**', route => route.abort())
  await page.route('https://web.ifzq.gtimg.cn/**', async route => {
    const symbol = new URL(route.request().url()).searchParams.get('param').split(',')[0]
    const name = instruments[symbol]
    if (!name) return route.fulfill({ json: { data: {} } })
    const day = [1, 2, 3].map(i => [`2026-12-0${i}`, 10, 10 + i, 14, 9])
    await route.fulfill({ json: { data: { [symbol]: { qt: { [symbol]: ['1', name] }, day } } } })
  })
  await page.goto('./')
  await expect(page.locator('tbody tr')).toHaveCount(2)
})

test('Pages 子目录可加载静态资源并读取北交所行情', async ({ page }) => {
  await page.route('https://push2his.eastmoney.com/**', route => route.fulfill({
    json: { data: { code: '920001', name: '纬达光电', klines: ['2026-12-03,8,9,10,7'] } },
  }))
  await page.getByRole('textbox', { name: '股票代码' }).fill('920001')
  await page.getByRole('button', { name: '添加对比' }).click()
  await expect(page.locator('tbody')).toContainText('纬达光电')
  await expect(page.locator('tbody')).toContainText('前复权')
})

test('两个指数不占名额，加载失败与重复添加不影响已选股票', async ({ page }) => {
  const field = page.getByRole('textbox', { name: '股票代码' })
  async function add(code) {
    await field.fill(code)
    await field.press('Enter')
  }
  await add('600999')
  await expect(page.getByRole('alert')).toContainText('未找到')
  await add('000001')
  await expect(page.locator('tbody')).toContainText('平安银行')
  await add('000001')
  await expect(page.getByRole('alert')).toBeVisible()
  const codes = ['600519', '300750', '600000', '002594', '000333', '600036', '000858', '600900', '601398']
  for (const [index, code] of codes.entries()) {
    await add(code)
    await expect(page.locator('tbody tr')).toHaveCount(4 + index)
  }
  await expect(field).toBeDisabled()
  await expect(page.locator('.count')).toHaveText('10 / 10')
  const colors = await page.locator('.swatch').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor))
  expect(new Set(colors).size).toBe(12)
  await expect(page.locator('tbody button')).toHaveCount(10)
  await page.locator('tbody tr').filter({ hasText: '平安银行' }).getByRole('button', { name: /移除/ }).click()
  await expect(page.locator('.legend')).not.toContainText('平安银行')
  await add('601318')
  await expect(page.locator('tbody tr')).toHaveCount(12)
  await expect(page.locator('tbody')).toContainText('中国平安')
  await page.locator('.legend').getByRole('button', { name: '移除中国平安' }).click()
  await expect(page.locator('tbody')).not.toContainText('中国平安')
  await expect(field).toBeEnabled()
})

test('日 K 和折线悬停同步区间表现的日期与单日涨跌幅，移开后还原', async ({ page }) => {
  await page.getByRole('textbox', { name: '股票代码' }).fill('000001')
  await page.getByRole('button', { name: '添加对比' }).click()
  const row = page.locator('tbody tr').filter({ hasText: '平安银行' })
  const header = page.locator('thead').getByText(/当日涨跌幅/).first()
  await expect(row).toContainText('+8.33%')
  for (const mode of ['日 K 线', '折线']) {
    await page.getByRole('button', { name: mode }).click()
    await page.locator('.chart').hover()
    await expect(header).toContainText('2026-12-02')
    await expect(row).toContainText('+9.09%')
    await expect(row).toContainText('+18.18%')
    await expect(page.locator('tbody tr').filter({ hasText: '+9.09%' })).toHaveCount(3)
    await page.locator('.chart').hover({ position: { x: 110, y: 90 } })
    await expect(header).toContainText('2026-12-01')
    await expect(row).toContainText('—')
    await page.mouse.move(0, 0)
    await expect(header).toContainText('2026-12-03')
    await expect(row).toContainText('+8.33%')
  }
})

test('长周期加载完整历史，按月份截取并复用同一份数据', async ({ page }) => {
  let requests = 0
  await page.route('https://push2his.eastmoney.com/**', route => {
    requests++
    const id = new URL(route.request().url()).searchParams.get('secid')
    const symbol = id === '1.000001' ? 'sh000001' : 'sz399006'
    const dates = ['1990-12-19', '2021-12-03', '2023-12-03', '2026-12-03']
    return route.fulfill({ json: { data: {
      code: symbol.slice(2), name: instruments[symbol], klines: dates.map(day => `${day},10,11,12,9`),
    } } })
  })
  await expect(page.locator('.ranges button')).toHaveText(['近3月', '近6月', '近1年', '近3年', '近5年', '全部'])
  for (const [label, start] of [['近3年', '2023-12-03'], ['近5年', '2021-12-03'], ['全部', '1990-12-19']]) {
    await page.getByRole('button', { name: label, exact: true }).click()
    await expect(page.locator('.table-heading')).toContainText(`${start} 至 2026-12-03`)
  }
  expect(requests).toBe(2)
})

test('Pages 直连东方财富失败时三个长周期自动展示腾讯指数并标明来源', async ({ page }) => {
  await page.route('https://push2his.eastmoney.com/**', route => route.abort('connectionclosed'))
  await page.route('https://web.ifzq.gtimg.cn/**', route => {
    const symbol = new URL(route.request().url()).searchParams.get('param').split(',')[0]
    const day = ['2010-06-02', '2021-12-03', '2023-12-03', '2026-12-03'].map(date => [date, 10, 11, 12, 9])
    return route.fulfill({ json: { data: { [symbol]: { qt: { [symbol]: ['1', instruments[symbol]] }, day } } } })
  })
  for (const [label, start] of [['近3年', '2023-12-03'], ['近5年', '2021-12-03'], ['全部', '2010-06-02']]) {
    await page.getByRole('button', { name: label, exact: true }).click()
    await expect(page.locator('tbody tr').filter({ hasText: '腾讯行情' })).toHaveCount(2)
    await expect(page.locator('.table-heading')).toContainText(`${start} 至 2026-12-03`)
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
})

test('窄屏可隐藏指数、切换走势与周期，保留状态', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('canvas').first()).toBeVisible()
  await page.getByRole('button', { name: '隐藏上证指数' }).click()
  const line = page.getByRole('button', { name: '折线' })
  await line.click()
  await page.getByRole('button', { name: '近6月' }).click()
  await expect(line).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '显示上证指数' })).toBeVisible()
  await page.getByRole('button', { name: '隐藏创业板指' }).click()
  await page.getByRole('button', { name: '显示全部' }).click()
  await expect(page.getByRole('button', { name: '隐藏上证指数' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})
