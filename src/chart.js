export function percent(value) {
  if (value == null) return '—'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
}

export function summary(points) {
  const bars = points.filter(Boolean)
  const last = bars.at(-1)
  if (!last) return null
  return {
    close: last.close,
    change: last.values[1],
    low: Math.min(...bars.map(bar => bar.low)),
    high: Math.max(...bars.map(bar => bar.high)),
    date: last.date,
  }
}

function tooltipContent(date, series, index) {
  const rows = series.map(({ name, color, points, postAdjusted }) => {
    const label = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    const point = points[index]
    return `<div class="tip-row">
      <span style="color:${color}">●</span> <b>${label}</b>${postAdjusted ? '（后复权）' : ''}
      <strong>${point ? `区间 ${percent(point.values[1])}` : '无行情'}</strong>
      ${point ? `<div>开 ${point.open.toFixed(2)}　收 ${point.close.toFixed(2)}　
        低 ${point.low.toFixed(2)}　高 ${point.high.toFixed(2)}</div>` : ''}
    </div>`
  })
  return `<b>${date}</b>${rows.join('')}`
}

export function chartOptions({ dates, series }, mode, narrow = false) {
  const visible = series.filter(item => !item.hidden)
  const isLine = mode === 'line'
  const multiYear = Number(dates.at(-1)?.slice(0, 4)) - Number(dates[0]?.slice(0, 4)) > 1
  const left = multiYear ? (narrow ? 65 : 85) : (narrow ? 48 : 66)
  const right = narrow ? 21 : 32
  return {
    animation: false,
    grid: { left, right, top: 16, bottom: multiYear ? 68 : 35 },
    dataZoom: multiYear ? [{
      type: 'slider', xAxisIndex: 0, left, right, bottom: 4, height: 21,
      showDataShadow: false, brushSelect: false, filterMode: 'filter',
    }] : [],
    tooltip: {
      trigger: 'axis',
      confine: true,
      className: visible.length > 5 ? 'chart-tip compact' : 'chart-tip',
      borderWidth: 0,
      transitionDuration: 0,
      axisPointer: { type: 'line', lineStyle: { color: '#94a3b8', type: 'dashed' } },
      formatter(params) {
        const i = params[0]?.dataIndex
        return i == null ? '' : tooltipContent(dates[i], visible, i)
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      boundaryGap: true,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: {
        color: '#697990',
        margin: 14,
        interval: multiYear ? 'auto' : Math.max(0, Math.ceil(dates.length / (narrow ? 4 : 10)) - 1),
        formatter: date => multiYear ? date.slice(0, 7).replace('-', '/') : date.slice(5).replace('-', '/'),
        hideOverlap: true,
      },
    },
    yAxis: {
      type: 'value',
      splitNumber: 6,
      axisLine: { show: false },
      axisLabel: { color: '#697990', formatter: '{value}%', margin: narrow ? 6 : 14 },
      splitLine: { lineStyle: { color: '#e3e9f2', type: 'dashed' } },
    },
    series: visible.map(({ name, symbol, color, points }) => ({
      id: symbol,
      name,
      type: mode,
      emphasis: { focus: 'series' },
      ...(isLine ? {
        data: points.map(point => point?.values[1] ?? null),
        connectNulls: false,
        showSymbol: points.some((point, i) => point && !points[i - 1] && !points[i + 1]),
        showAllSymbol: true,
        symbol: 'circle',
        symbolSize: (_, { dataIndex: i }) => !points[i - 1] && !points[i + 1] ? 7 : 0,
        lineStyle: { color, width: 2.2 },
        itemStyle: { color },
      } : {
        data: points.map(point => point?.values ?? '-'),
        barMaxWidth: 14,
        itemStyle: {
          color: `${color}1a`, color0: color, borderColor: color, borderColor0: color,
          borderWidth: 1.3,
        },
      }),
    })),
  }
}
