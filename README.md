# 股票比对

Vue 3 + Vite + ECharts 的 A 股日线对比工具。需要 Node.js 22.13+ 或 24 LTS，以及能访问行情源的网络。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。输入 `000001`（平安银行）、`600519`（贵州茅台）等六位代码，按回车添加。上证指数与创业板指默认保留，另外最多可选 5 只股票。点击图例显隐，点击个股旁的 × 移除。隐藏仍占名额，刷新页面重置选择。

## 数据口径

- 可选近 3 月（默认）、近 6 月、近 1 年、近 3 年、近 5 年和全部。首次切换到多年区间时加载完整日线，随后复用。全部从各证券最早可用交易日开始，上市前留空。
- 每条走势以区间内各自首个有效收盘价为基准，按 `(价格 / 基准价 - 1) × 100%` 绘制。拖动多年图下方滑块仅放大查看局部，不改变涨跌幅基准和区间统计。
- 日 K 空心表示收高于开，实心表示收低于开，颜色区分证券。折线模式仅展示收盘涨跌幅。停牌留空，悬停显示当日价格。
- 沪深短期日线使用腾讯行情，北交所及完整历史使用东方财富。个股优先前复权；若所选区间内出现非正的前复权价格，整段走势和区间高低价使用后复权，最新价仍显示实际价格。实际口径见区间表现。外部接口可能延迟或暂时不可用，盘中当日数据未定稿，点击刷新按钮更新。

## 验证与预览

```sh
npm test
npm run test:e2e
npm run build
npm run preview
```

端到端测试在 `/stock_comparison/` 子目录预览 Pages 构建，行情请求由固定测试数据替代。Windows 默认使用已安装的 Edge，其他系统请先运行 `npx playwright install chromium`。

默认开发和普通生产构建通过 `server/quotes.js` 提供的 `GET /api/quotes/:symbol` 获取行情。自行托管普通构建时需在同源 Node 服务中挂载 `quotesMiddleware`。

## GitHub Pages

1. 首次部署，在仓库 **Settings → Pages → Build and deployment** 中选择 **GitHub Actions**。
2. 将代码及 `.github/workflows/pages.yml` 推送至 `main`。工作流使用 Node.js 24 安装锁定依赖、执行单元测试、构建并发布 `dist/`。也可从 **Actions** 手动运行。
3. 在部署任务的 `github-pages` 环境中查看发布网址。工作流使用 GitHub 自动签发的令牌，无需另配个人令牌。

本地复现静态站点：

```sh
npm run build:pages
npm run preview -- --mode pages --base /stock_comparison/
```

Pages 使用相对资源路径，浏览器直接向腾讯行情和东方财富请求数据，不需要 Node 服务。访问者的网络和数据源的跨域策略会影响行情加载。公开发布前请确认数据源使用许可。
