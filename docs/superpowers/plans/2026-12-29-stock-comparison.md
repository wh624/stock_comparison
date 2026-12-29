# 股票比对 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在本仓库交付可运行、接入真实日线的 Vue 股票比对页。

**Architecture:** Vite 开发及预览服务共用本地行情中间件。纯函数处理代码、日线和基准换算，Vue 持有选中状态，ECharts 只接收对齐后的序列。

**Tech Stack:** Vue 3、Vite、ECharts、Node.js 内置测试。

## Global Constraints

两个默认指数（sh000001、sz399006）不占 5 只个股名额。默认近三个月日 K 线，可切换折线。停牌留空，失败不填模拟数据。

---

### 1. 行情与比较逻辑
- [ ] 在 `tests/market.test.js` 断言 `stockSymbol('000001', []) === 'sz000001'`，另测重复、上限、移除补加、无效数据、停牌及百分比。用 `node --test` 确认未实现时失败。
- [ ] 创建 `package.json`、`.gitignore`、`src/market.js`、`server/quotes.js`、`vite.config.js`。`parseQuote(symbol, payload)` 读取 `payload.data[symbol]` 的 `qt` 和 `qfqday ?? day`。`compare(quotes, months)` 返回日期和按日期对齐的序列，`[open, close, low, high]` 分别换算为 `(price / firstClose - 1) * 100`。
- [ ] `npm test` 应全部通过；请求 `/api/quotes/sh000001`、`/api/quotes/sz399006`、`/api/quotes/sz000001` 核对名称、代码与日期。

### 2. 交互及绘图
- [ ] 在 `tests/market.test.js` 检查 `chartOptions` 返回的日 K 与折线值、图例显隐、缺失日及提示内容。
- [ ] 添加 `index.html`、`src/main.js`、`src/App.vue`、`src/ComparisonChart.vue`、`src/chart.js`、`src/style.css`。提交表单先校验，再请求，成功才加入；指数独立加载。图表监听尺寸和模式变化，卸载时释放。
- [ ] `npm run dev` 验证默认展示、回车添加、重复、移除、隐藏、切换与错误重试。运行 `npm test`、`npm run build`，检查预览服务，在 `README.md` 记录启动命令、行情来源及部署要求。
