// 產生榜單 public/data/universe.json 與月營收 public/data/revenue.json。
//
// 走一遍（以半導體業為例）：
//   1. 抓證交所＋櫃買「公司基本資料」→ 每家的官方產業別代碼、已發行股數
//   2. 抓兩邊「每日收盤」→ 市值 = 股數 × 收盤
//   3. 產業別代碼 24 的公司依市值排序取前 5 → 台股產業榜的「半導體業」
//   4. config 的半導體各環節候選池：先比對官方簡稱（代號打錯就報錯），再依市值取前 10
//   5. 美股候選池：向 Yahoo 抓市值排序取前 N（抓不到就沿用上一版，不拿空資料覆蓋）
//
// 用法：node scripts/build-universe.mjs
import { join } from 'node:path'
import { ROOT, DATA, getJson, readJson, writeJson, yahooSession, pmap, rocDate, todayTW } from './lib.mjs'

const cfg = readJson(join(ROOT, 'config', 'universe-config.json'))
const prev = readJson(join(DATA, 'universe.json'), null)
const num = (s) => {
  const n = Number(String(s ?? '').replace(/[,\s+]/g, ''))
  return Number.isFinite(n) ? n : null
}
const norm = (s) => String(s).replace(/\s/g, '')

// ───── 1+2. 台股官方資料 ─────
const [twseBasic, twseDay, tpexBasic, tpexDay, twseRev, tpexRev] = await Promise.all([
  getJson('https://openapi.twse.com.tw/v1/opendata/t187ap03_L'),
  getJson('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL'),
  getJson('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O'),
  getJson('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes'),
  getJson('https://openapi.twse.com.tw/v1/opendata/t187ap05_L'),
  getJson('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O'),
])

const closeOf = new Map()
for (const r of twseDay) closeOf.set(r.Code, num(r.ClosingPrice))
for (const r of tpexDay) closeOf.set(r.SecuritiesCompanyCode, num(r.Close))
const priceDate = rocDate(twseDay[0]?.Date)
// ETF 不在公司基本資料裡，名稱用每日收盤表核對
const dayName = new Map([...twseDay.map((r) => [r.Code, norm(r.Name)]), ...tpexDay.map((r) => [r.SecuritiesCompanyCode, norm(r.CompanyName)])])
const twseCodes = new Set(twseDay.map((r) => r.Code))

/** code → { id, name, board, indCode, shares, mcap } */
const tw = new Map()
for (const r of twseBasic) {
  tw.set(r['公司代號'], { id: r['公司代號'], name: norm(r['公司簡稱']), board: 'L', indCode: r['產業別'], shares: num(r['已發行普通股數或TDR原股發行股數']) })
}
for (const r of tpexBasic) {
  tw.set(r.SecuritiesCompanyCode, { id: r.SecuritiesCompanyCode, name: norm(r.CompanyAbbreviation), board: 'O', indCode: r.SecuritiesIndustryCode, shares: num(r.IssueShares) })
}
for (const c of tw.values()) {
  const close = closeOf.get(c.id)
  c.mcap = close && c.shares ? Math.round(close * c.shares) : null
}

// 產業別代碼 → 名稱：月營收表同時有公司代號與產業名稱，用它對出來（不手寫對照表）
const indName = new Map()
const revRows = [...twseRev, ...tpexRev]
for (const r of revRows) {
  const c = tw.get(r['公司代號'])
  if (c && r['產業別'] && !indName.has(c.indCode)) indName.set(c.indCode, norm(r['產業別']))
}

// ───── 3. 台股各產業 Top N ─────
const byInd = new Map()
for (const c of tw.values()) {
  const name = indName.get(c.indCode)
  if (!name || cfg.twIndustryExclude.includes(name) || c.mcap == null) continue
  if (!byInd.has(name)) byInd.set(name, [])
  byInd.get(name).push(c)
}
const twIndustries = [...byInd.entries()]
  .map(([name, list]) => {
    list.sort((a, b) => b.mcap - a.mcap)
    return { id: 'tw-' + list[0].indCode, name, total: list.length, mcapSum: list.reduce((s, c) => s + c.mcap, 0), members: list.slice(0, cfg.twIndustryTopN).map((c) => c.id) }
  })
  .sort((a, b) => b.mcapSum - a.mcapSum)

// ───── 4. 半導體各環節 ─────
const problems = []
const semis = cfg.semis.map((seg) => {
  const list = []
  for (const [code, expected] of Object.entries(seg.pool)) {
    const c = tw.get(code)
    if (!c) problems.push(`[${seg.id}] ${code} ${expected}：官方上市櫃名單查無此代號`)
    else if (c.name !== norm(expected)) problems.push(`[${seg.id}] ${code} 預期「${expected}」但官方簡稱是「${c.name}」`)
    else if (c.mcap == null) problems.push(`[${seg.id}] ${code} ${expected}：無收盤價算不出市值`)
    else list.push(c)
  }
  list.sort((a, b) => b.mcap - a.mcap)
  return { id: 'semi-' + seg.id, name: seg.name, desc: seg.desc, total: list.length, members: list.slice(0, cfg.semiTopN).map((c) => c.id) }
})
// 美台對應主題的台股成員：同樣比對官方簡稱
for (const th of cfg.themes) {
  for (const [code, expected] of Object.entries(th.tw)) {
    const c = tw.get(code)
    if (!c) problems.push(`[${th.id}] ${code} ${expected}：官方上市櫃名單查無此代號`)
    else if (c.name !== norm(expected)) problems.push(`[${th.id}] ${code} 預期「${expected}」但官方簡稱是「${c.name}」`)
  }
}
for (const g of cfg.etfs.filter((g) => g.market === 'TW')) {
  for (const [code, expected] of Object.entries(g.pool)) {
    if (!dayName.has(code)) problems.push(`[${g.id}] ${code} ${expected}：每日收盤表查無此代號`)
    else if (dayName.get(code) !== norm(expected)) problems.push(`[${g.id}] ${code} 預期「${expected}」但官方名稱是「${dayName.get(code)}」`)
  }
}
if (problems.length) {
  console.error('候選池與官方資料不符：\n' + problems.join('\n'))
  process.exit(1)
}

// ───── 5. 美股 ─────
const usPools = [...cfg.us.map((g) => g.pool), ...cfg.themes.map((t) => t.us)]
const usTickers = [...new Set(usPools.flatMap((p) => Object.keys(p)))]
const usNameZh = Object.assign({}, ...usPools)
let usCompanies = null
try {
  const y = await yahooSession()
  const rows = await pmap(usTickers, async (t) => {
    const r = await y.summary(t, 'price')
    const mcap = r.price?.marketCap?.raw
    if (!mcap) throw new Error(`${t} 無市值`)
    return { id: t, name: usNameZh[t], nameEn: r.price.shortName ?? t, mcap }
  }, 4)
  usCompanies = new Map(rows.map((r) => [r.id, r]))
} catch (e) {
  if (!prev) throw e
  console.warn(`⚠️ 美股市值抓取失敗（${e.message}），沿用上一版美股榜單`)
}
let us
if (usCompanies) {
  us = cfg.us.map((g) => {
    const list = Object.keys(g.pool).map((t) => usCompanies.get(t)).sort((a, b) => b.mcap - a.mcap)
    return { id: g.id, name: g.name, total: list.length, members: list.slice(0, g.topN).map((c) => c.id) }
  })
} else {
  us = prev.us
}

// ───── 組裝 ─────
const companies = {}
const addTw = (id) => {
  const c = tw.get(id)
  companies[id] = { id, market: 'TW', name: c.name, yahoo: `${id}.${c.board === 'L' ? 'TW' : 'TWO'}`, board: c.board, industry: indName.get(c.indCode), shares: c.shares, mcap: c.mcap }
}
twIndustries.forEach((g) => g.members.forEach(addTw))
semis.forEach((g) => g.members.forEach(addTw))
for (const g of us) {
  for (const id of g.members) {
    const c = usCompanies?.get(id) ?? prev.companies[id]
    companies[id] = { id, market: 'US', name: c.name, nameEn: c.nameEn, yahoo: id, mcap: c.mcap }
  }
}
// 美台對應主題：成員不一定在榜單內，一併收進 companies（有行情、有公司頁、說明排在輪替後段）
const themes = cfg.themes.map((th) => ({ id: th.id, name: th.name, desc: th.desc, us: Object.keys(th.us), tw: Object.keys(th.tw) }))
for (const th of themes) {
  th.tw.forEach((id) => companies[id] || addTw(id))
  for (const id of th.us) {
    if (companies[id]) continue
    const c = usCompanies?.get(id) ?? prev?.companies[id]
    if (c) companies[id] = { id, market: 'US', name: c.name, nameEn: c.nameEn, yahoo: id, mcap: c.mcap }
  }
  th.us = th.us.filter((id) => companies[id])
}
// ETF：只有行情與線圖，不寫公司說明（etf: true），依設定順序排列
const etfs = cfg.etfs.map((g) => {
  for (const [id, name] of Object.entries(g.pool)) {
    companies[id] = g.market === 'TW'
      ? { id, market: 'TW', name, yahoo: `${id}.${twseCodes.has(id) ? 'TW' : 'TWO'}`, industry: 'ETF', mcap: null, etf: true }
      : { id, market: 'US', name, nameEn: id, yahoo: id, mcap: null, etf: true }
  }
  return { id: g.id, name: g.name, desc: g.desc, total: Object.keys(g.pool).length, members: Object.keys(g.pool) }
})
for (const c of Object.values(companies)) c.groups = []
// 每家公司反查所屬榜單，公司頁用
for (const g of [...twIndustries, ...semis, ...us, ...etfs]) for (const id of g.members) companies[id].groups.push(g.id)

writeJson(join(DATA, 'universe.json'), { generatedAt: new Date().toISOString(), twPriceDate: priceDate, companies, twIndustries, semis, us, etfs, themes, sectors: { benchmark: cfg.sectorBenchmark, etfs: cfg.sectorEtfs }, indices: cfg.indices })

// ───── 月營收（官方，單位千元）：逐月累積，每家留 13 個月 ─────
const revenue = readJson(join(DATA, 'revenue.json'), {})
for (const r of revRows) {
  const id = r['公司代號']
  if (companies[id]?.market !== 'TW') continue
  const ym = String(Number(r['資料年月'].slice(0, 3)) + 1911) + '-' + r['資料年月'].slice(3)
  const row = { ym, rev: num(r['營業收入-當月營收']), mom: num(r['營業收入-上月比較增減(%)']), yoy: num(r['營業收入-去年同月增減(%)']), cumYoy: num(r['累計營業收入-前期比較增減(%)']) }
  const list = (revenue[id] ?? []).filter((x) => x.ym !== ym)
  list.push(row)
  revenue[id] = list.sort((a, b) => (a.ym < b.ym ? 1 : -1)).slice(0, 13)
}
for (const id of Object.keys(revenue)) if (!companies[id]) delete revenue[id]
writeJson(join(DATA, 'revenue.json'), revenue)

const n = Object.values(companies)
console.log(`${todayTW()} universe: 台股產業 ${twIndustries.length} 類、半導體 ${semis.length} 環節、美股 ${us.length} 類；公司 ${n.length} 家（台 ${n.filter((c) => c.market === 'TW').length}／美 ${n.filter((c) => c.market === 'US').length}），收盤日 ${priceDate}`)
