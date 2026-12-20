// 抓行情 → public/data/quotes.json（GitHub Actions 每個交易日跑數次；本機也可跑）
//
// 每檔打一次 Yahoo chart API（range=1y 日線，不需 crumb），算出：
//   vol 最新成交量（股）、vr 量比（相對前 20 日均量）、
//   p 現價、chg/pct 當日漲跌、w1/m1 近 5/21 個交易日漲跌幅、hi52/lo52、spark 近 30 日收盤、t 報價時間
// 同一份回應順便寫出 K 線檔 public/data/charts/<id>.json（近一年日線 d/o/h/l/c/v 六個等長陣列，技術指標在前端算）。
// charts/ 不進 git：每次部署現抓；抓不到的檔，前端顯示「線圖暫時無法取得」。
// 失敗的檔沿用上一版（--prev <url或路徑> 指定上一版，Actions 用線上版當底）；
// 成功率低於 60% 就整份放棄、exit 1，讓 workflow 改用上一版，不部署殘缺資料。
//
// 用法：node scripts/fetch-quotes.mjs [--prev https://.../data/quotes.json]
import { join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { DATA, getJson, readJson, pmap } from './lib.mjs'
import { writeJson } from './lib.mjs'

const CHARTS = join(DATA, 'charts')
mkdirSync(CHARTS, { recursive: true })
export const chartFile = (id) => id.replace(/[^\w-]/g, '_')

const universe = readJson(join(DATA, 'universe.json'))
const prevArg = process.argv[process.argv.indexOf('--prev') + 1]
let prev = readJson(join(DATA, 'quotes.json'), { quotes: {} })
if (process.argv.includes('--prev') && /^https?:/.test(prevArg)) {
  prev = await getJson(prevArg, { tries: 2 }).catch(() => prev)
}

const round = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d)
const pctFrom = (now, then) => (then ? round((now / then - 1) * 100) : null)

async function quote(id, symbol) {
  const d = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`, { tries: 3, timeoutMs: 15000 })
  const r = d.chart.result[0]
  const m = r.meta
  const ts = r.timestamp ?? []
  const k = r.indicators.quote[0]
  const raw = k.close ?? []
  // 收盤 null 的日子（Yahoo 偶發缺漏）直接略過，不補值
  const days = ts.map((t, i) => ({ t, c: raw[i] })).filter((x) => x.c != null)
  if (!days.length || m.regularMarketPrice == null) throw new Error('無價格')
  const p = m.regularMarketPrice
  // K 線檔：OHLC 任一缺就略過該日
  const iso = (t) => new Date((t + m.gmtoffset) * 1000).toISOString().slice(0, 10)
  const bars = ts.map((t, i) => [iso(t), k.open?.[i], k.high?.[i], k.low?.[i], k.close?.[i], k.volume?.[i] ?? 0]).filter((b) => b.slice(1, 5).every((x) => x != null))
  const col = (i, dp) => bars.map((b) => (dp == null ? b[i] : round(b[i], dp)))
  const dp = p < 10 ? 3 : 2
  writeFileSync(join(CHARTS, `${chartFile(id)}.json`), JSON.stringify({ d: col(0), o: col(1, dp), h: col(2, dp), l: col(3, dp), c: col(4, dp), v: col(5) }))
  // 最後一根日 K 若就是「今天」（與報價同一天），前一日收盤是倒數第二根
  const sameDay = (a, b) => new Date((a + m.gmtoffset) * 1000).toISOString().slice(0, 10) === new Date((b + m.gmtoffset) * 1000).toISOString().slice(0, 10)
  const lastIsToday = sameDay(days.at(-1).t, m.regularMarketTime)
  const hist = lastIsToday ? days.slice(0, -1) : days // 不含今天的歷史收盤
  const prevClose = hist.at(-1)?.c
  const back = (n) => hist.at(-n)?.c
  // 量能：最新一根的成交量，以及它相對前 20 個交易日均量的倍數（量比）
  const vol = bars.at(-1)?.[5] ?? null
  const prior = bars.slice(-21, -1).map((b) => b[5]).filter((x) => x > 0)
  const avg20 = prior.length >= 10 ? prior.reduce((a, b) => a + b, 0) / prior.length : null
  return {
    p: round(p, p < 10 ? 3 : 2),
    vol,
    vr: vol && avg20 ? round(vol / avg20) : null,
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

const etfs = universe.sectors ? [universe.sectors.benchmark, ...universe.sectors.etfs] : []
// 同一個 id 只抓一次（SPY 既是大盤基準也在 ETF 榜）
const targets = [...new Map([...Object.values(universe.companies).map((c) => [c.id, c.yahoo]), ...[...universe.indices, ...etfs].map((i) => [i.id, i.id])]).entries()]
const quotes = {}
let ok = 0
await pmap(targets, async ([id, symbol]) => {
  try {
    quotes[id] = await quote(id, symbol)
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
