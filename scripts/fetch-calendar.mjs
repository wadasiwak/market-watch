// 抓財報日與基本數字 → public/data/calendar.json、public/data/fundamentals.json
//
// 來源：
//   - Yahoo quoteSummary（需 crumb，所以只在本機跑，不進 GitHub Actions）：
//     下次財報日、近四季 EPS（實際 vs 市場預估）、近四季 EPS 合計、年配息、除息日；美股的本益比／殖利率／股價淨值比
//   - 證交所 BWIBBU_ALL、櫃買 peratio_analysis（官方）：台股的本益比／殖利率／股價淨值比（官方優先，蓋過 Yahoo）
// 三態：有值；null=查過確定沒有；抓失敗=保留上一版的值（不把暫時失敗寫死成沒有）。
// 用法：node scripts/fetch-calendar.mjs
import { join } from 'node:path'
import { DATA, getJson, readJson, writeJson, yahooSession, pmap, todayTW, rocDate } from './lib.mjs'

const universe = readJson(join(DATA, 'universe.json'))
const prevCal = readJson(join(DATA, 'calendar.json'), { earnings: {} })
const prevFun = readJson(join(DATA, 'fundamentals.json'), { items: {} })
const today = todayTW()
const round = (n, d = 2) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null)
const num = (s) => {
  const n = Number(String(s ?? '').replace(/[,\s]/g, ''))
  return Number.isFinite(n) && String(s ?? '').trim() !== '' ? n : null
}

// ───── 台股官方估值（抓不到就整批略過，沿用 Yahoo／上一版）─────
const official = new Map()
let officialDate = null
try {
  const [twse, tpex] = await Promise.all([
    getJson('https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL'),
    getJson('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis'),
  ])
  officialDate = rocDate(twse[0]?.Date)
  for (const r of twse) official.set(r.Code, { pe: num(r.PEratio), yield: num(r.DividendYield), pb: num(r.PBratio) })
  for (const r of tpex) official.set(r.SecuritiesCompanyCode, { pe: num(r.PriceEarningRatio), yield: num(r.YieldRatio), pb: num(r.PriceBookRatio) })
} catch (e) {
  console.warn(`⚠️ 官方本益比資料抓取失敗：${e.message}`)
}

// ───── Yahoo：財報日＋EPS＋配息 ─────
const y = await yahooSession()
const earnings = {}
const items = {}
let failed = 0

await pmap(Object.values(universe.companies), async (c) => {
  try {
    const r = await y.summary(c.yahoo, 'calendarEvents,summaryDetail,defaultKeyStatistics,earnings')
    // 財報日（ETF 沒有）
    const e = r.calendarEvents?.earnings ?? {}
    const dates = (e.earningsDate ?? []).map((x) => x.fmt?.slice(0, 10)).filter(Boolean).sort()
    const next = dates.find((d) => d >= today)
    // 過去 10 天內剛公布的也留著，財報後解讀要用
    const recent = dates.filter((d) => d < today).pop()
    const keepRecent = recent && (Date.parse(today) - Date.parse(recent)) / 864e5 <= 10 ? recent : null
    const date = next ?? keepRecent
    earnings[c.id] = date && !c.etf ? { date, estimated: e.isEarningsDateEstimate !== false && dates.length > 1 } : null

    const sd = r.summaryDetail ?? {}
    const ks = r.defaultKeyStatistics ?? {}
    const off = c.market === 'TW' ? official.get(c.id) : null
    const quarters = c.etf ? [] : (r.earnings?.earningsChart?.quarterly ?? [])
      .filter((q) => q.actual?.raw != null && /^\dQ\d{4}$/.test(q.date ?? ''))
      .slice(-4)
      .map((q) => ({ q: q.date, eps: round(q.actual.raw), est: round(q.estimate?.raw), end: q.periodEndDate?.fmt ?? null }))
    items[c.id] = {
      pe: off ? off.pe : round(sd.trailingPE?.raw, 1),
      pb: off ? off.pb : round(ks.priceToBook?.raw, 2),
      // 殖利率一律存百分比數字（3.39 代表 3.39%）
      yield: off ? off.yield : round((sd.dividendYield?.raw ?? sd.yield?.raw ?? null) == null ? null : (sd.dividendYield?.raw ?? sd.yield?.raw) * 100),
      epsTtm: c.etf ? null : round(ks.trailingEps?.raw),
      divRate: round(sd.dividendRate?.raw),
      exDiv: sd.exDividendDate?.fmt ?? null,
      quarters,
      official: Boolean(off),
    }
  } catch {
    failed++
    if (prevCal.earnings[c.id] !== undefined) earnings[c.id] = prevCal.earnings[c.id]
    if (prevFun.items[c.id]) items[c.id] = prevFun.items[c.id]
  }
}, 4)

writeJson(join(DATA, 'calendar.json'), { generatedAt: new Date().toISOString(), earnings })
writeJson(join(DATA, 'fundamentals.json'), { generatedAt: new Date().toISOString(), officialDate, items })
const n = Object.values(earnings).filter(Boolean).length
const withEps = Object.values(items).filter((x) => x.quarters?.length).length
console.log(`${today} calendar: ${n} 家有財報日；fundamentals: ${Object.keys(items).length} 檔（${withEps} 檔有季 EPS、官方估值 ${official.size ? '有' : '無'}）；${failed} 檔抓取失敗`)
