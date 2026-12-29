import { expect, test } from '@playwright/test'

const instruments = {
  sh000001: '上证指数', sz399006: '创业板指', sz000001: '平安银行', sh600519: '贵州茅台',
  sz300750: '宁德时代', sh600000: '浦发银行', sz002594: '比亚迪', sh601318: '中国平安',
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/quotes/*', async route => {
    const symbol = route.request().url().split('/').pop()
    const name = instruments[symbol]
    if (!name) return route.fulfill({ status: 404, json: { error: '未找到该股票' } })
    const bars = [1, 2, 3].map(i => ({
      date: `2026-12-0${i}`, open: 10, low: 9, high: 14, close: 10 + i,
    }))
    await route.fulfill({ json: { symbol, name, bars, adjusted: true } })
  })
  await page.goto('/')
  await expect(page.locator('tbody tr')).toHaveCount(2)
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
  for (const [index, code] of ['600519', '300750', '600000', '002594'].entries()) {
    await add(code)
    await expect(page.locator('tbody tr')).toHaveCount(4 + index)
  }
  await expect(field).toBeDisabled()
  await page.getByRole('button', { name: '移除平安银行' }).click()
  await add('601318')
  await expect(page.locator('tbody tr')).toHaveCount(7)
  await expect(page.locator('tbody')).toContainText('中国平安')
})

test('窄屏可隐藏指数、切换走势与周期，保留状态', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('canvas').first()).toBeVisible()
  await page.getByRole('button', { name: '隐藏上证指数' }).click()
  const line = page.getByRole('button', { name: '折线' })
  await line.click()
  await page.getByRole('button', { name: '近1月' }).click()
  await expect(line).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '显示上证指数' })).toBeVisible()
  await page.getByRole('button', { name: '隐藏创业板指' }).click()
  await page.getByRole('button', { name: '显示全部' }).click()
  await expect(page.getByRole('button', { name: '隐藏上证指数' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})
