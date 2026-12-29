import { expect, test } from '@playwright/test'

const day = '2026-12-28'
const bar = { date: day, open: 8, high: 10, low: 7, close: 9 }

test.beforeEach(async ({ page, context }) => {
  // 隔离帧由浏览器独立加载，在网络请求发出前就替换为固定回调。
  await context.addInitScript(() => {
    const prototype = HTMLIFrameElement.prototype
    const srcdoc = Object.getOwnPropertyDescriptor(prototype, 'srcdoc')
    Object.defineProperty(prototype, 'srcdoc', {
      ...srcdoc,
      set(value) {
        const body = value.replace(/<script src="https:\/\/money\.finance\.sina\.com\.cn\/[^>]+><\/script>/,
          `<script>stockDaily(${sessionStorage.getItem('sinaFixture') || 'null'})</script>`)
        srcdoc.set.call(this, body)
      },
    })
  })
  await page.route('https://web.ifzq.gtimg.cn/**', route => route.fulfill({ status: 501 }))
  await page.route('https://push2his.eastmoney.com/**', route => route.abort())
  await page.route('https://api.ashareapi.com/**', route => route.abort())
  await page.route('**/quotes/*.json', route => route.fulfill({ status: 404 }))
})

test('新浪在隔离环境加载，之后全部来源失败仍能跨刷新读取浏览器缓存', async ({ page }) => {
  await page.addInitScript(rows => {
    if (window === window.top && !sessionStorage.getItem('offline')) {
      sessionStorage.setItem('sinaFixture', JSON.stringify(rows))
    }
  }, [{ ...bar, day }])
  await page.goto('./')
  await expect(page.locator('tbody tr').filter({ hasText: '新浪财经' })).toHaveCount(2)
  expect(await page.evaluate(() => typeof window.stockDaily)).toBe('undefined')
  await page.evaluate(() => {
    sessionStorage.removeItem('sinaFixture')
    sessionStorage.setItem('offline', 'true')
  })
  await page.reload()
  await expect(page.locator('tbody tr').filter({ hasText: '缓存' })).toHaveCount(2)
  await expect(page.locator('.status')).toContainText(day)
  await page.getByRole('button', { name: '近5年' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(2)
})

test('首次访问所有在线来源不可用时，Pages 子目录的指数快照仍可展示', async ({ page }) => {
  await page.route('**/quotes/*.json', route => {
    const symbol = route.request().url().split('/').pop().replace('.json', '')
    const name = symbol === 'sh000001' ? '上证指数' : '创业板指'
    const full = {
      symbol, name, history: true, source: '新浪财经', adjusted: false,
      bars: [{ ...bar, date: '2010-06-01' }, bar],
    }
    const recent = symbol === 'sz399006' ? {
      symbol, name, history: false, source: '深交所', maxMonths: 6,
      bars: [bar, { ...bar, date: '2026-12-29' }],
    } : null
    return route.fulfill({ json: { full, recent } })
  })
  await page.goto('./')
  await expect(page.locator('tbody tr').filter({ hasText: '快照' })).toHaveCount(2)
  await expect(page.locator('.status')).toContainText('2026-12-29')
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await expect(page.locator('.table-heading')).toContainText('2010-06-01 至 2026-12-28')
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await page.getByRole('button', { name: '近3月' }).click()
  await expect(page.locator('.status')).toContainText('2026-12-29')
  await expect(page.locator('tbody')).toContainText('深交所')
})

test('只有 AShareAPI 时明确标记覆盖范围，不用短数据填充多年区间', async ({ page }) => {
  await page.route('https://api.ashareapi.com/**', route => route.fulfill({
    json: { ok: true, data: [{ ...bar, last: 9 }] },
  }))
  await page.goto('./')
  await expect(page.locator('tbody tr').filter({ hasText: 'AShareAPI' })).toHaveCount(2)
  await expect(page.locator('.backup-note')).toContainText('仅有最近 1 条日线')
  await page.getByRole('button', { name: '近3年' }).click()
  await expect(page.getByRole('alert')).toHaveCount(2)
  await expect(page.locator('tbody tr')).toHaveCount(0)
})
