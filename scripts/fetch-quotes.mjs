// 抓行情 → public/data/quotes.json（GitHub Actions 每個交易日跑數次；本機也可跑）
//
// 每檔打一次 Yahoo chart API（range=3mo 日線，不需 crumb），算出：
//   p 現價、chg/pct 當日漲跌、w1/m1 近 5/21 個交易日漲跌幅、hi52/lo52、spark 近 30 日收盤、t 報價時間
// 失敗的檔沿用上一版（--prev <url或路徑> 指定上一版，Actions 用線上版當底）；
// 成功率低於 60% 就整份放棄、exit 1，讓 workflow 改用上一版，不部署殘缺資料。
//
// 用法：node scripts/fetch-quotes.mjs [--prev https://.../data/quotes.json]
import { join } from 'node:path'
import { DATA, getJson, readJson, writeJson, pmap } from './lib.mjs'

const universe = readJson(join(DATA, 'universe.json'))
const prevArg = process.argv[process.argv.indexOf('--prev') + 1]
let prev = readJson(join(DATA, 'quotes.json'), { quotes: {} })
if (process.argv.includes('--prev') && /^https?:/.test(prevArg)) {
  prev = await getJson(prevArg, { tries: 2 }).catch(() => prev)
}

const round = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d)
const pctFrom = (now, then) => (then ? round((now / then - 1) * 100) : null)

async function quote(symbol) {
  const d = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=3mo&interval=1d`, { tries: 3, timeoutMs: 15000 })
  const r = d.chart.result[0]
  const m = r.meta
  const ts = r.timestamp ?? []
  const raw = r.indicators.quote[0].close ?? []
  // 收盤 null 的日子（Yahoo 偶發缺漏）直接略過，不補值
  const days = ts.map((t, i) => ({ t, c: raw[i] })).filter((x) => x.c != null)
  if (!days.length || m.regularMarketPrice == null) throw new Error('無價格')
  const p = m.regularMarketPrice
  // 最後一根日 K 若就是「今天」（與報價同一天），前一日收盤是倒數第二根
  const sameDay = (a, b) => new Date((a + m.gmtoffset) * 1000).toISOString().slice(0, 10) === new Date((b + m.gmtoffset) * 1000).toISOString().slice(0, 10)
  const lastIsToday = sameDay(days.at(-1).t, m.regularMarketTime)
  const hist = lastIsToday ? days.slice(0, -1) : days // 不含今天的歷史收盤
  const prevClose = hist.at(-1)?.c
  const back = (n) => hist.at(-n)?.c
  return {
    p: round(p, p < 10 ? 3 : 2),
    chg: round(p - prevClose),
    pct: pctFrom(p, prevClose),
    w1: pctFrom(p, back(5)),
    m1: pctFrom(p, back(21)),
    hi52: round(m.fiftyTwoWeekHigh),
    lo52: round(m.fiftyTwoWeekLow),
    spark: [...hist.slice(-29).map((x) => round(x.c)), round(p)],
    t: m.regularMarketTime,
    cur: m.currency,
  }
}

const targets = [...Object.values(universe.companies).map((c) => [c.id, c.yahoo]), ...universe.indices.map((i) => [i.id, i.id])]
const quotes = {}
let ok = 0
await pmap(targets, async ([id, symbol]) => {
  try {
    quotes[id] = await quote(symbol)
    ok++
  } catch (e) {
    if (prev.quotes[id]) quotes[id] = prev.quotes[id]
    console.warn(`⚠️ ${symbol}: ${e.message}`)
  }
}, 6)

const rate = ok / targets.length
console.log(`quotes: ${ok}/${targets.length} 成功（${Math.round(rate * 100)}%）`)
if (rate < 0.6) {
  console.error('成功率過低，不覆寫 quotes.json')
  process.exit(1)
}
writeJson(join(DATA, 'quotes.json'), { generatedAt: new Date().toISOString(), quotes })
