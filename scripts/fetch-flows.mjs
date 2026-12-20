// 三大法人買賣超（台股）→ public/data/flows.json
//
// 走一遍：
//   1. 交易日清單取自加權指數 K 線（charts/_TWII.json）的最後 KEEP 天
//   2. 只抓還沒有的日期（增量）；第一次跑會回補 BACKFILL 天
//   3. 每個日期三個請求：上市個股（證交所 T86）、上市全市場金額（BFI82U）、上櫃個股（櫃買 dailyTrade）
//      授權狀態（2026-12-20 查 data.gov.tw）：上櫃三大法人明細有開放資料（資料集 11856），當日走 OpenAPI；
//      上市的 T86、BFI82U 沒有列在開放資料平臺，只能打證交所網站端點（網站條款禁止自動擷取，屬已知風險）
//   4. 只留榜單內的公司；單位統一為「股」，前端再換算成張與估計金額
//
// 證交所網站對連續請求很敏感（幾秒內多打幾次就回 403 封一陣子），所以每個請求間隔 4 秒、不平行。
// 只在本機跑（每日 18:40 那班；當日資料約 16:30 後才有）。當天還沒出來的日期會略過，下次再補。
// 用法：node scripts/fetch-flows.mjs
import { join } from 'node:path'
import { existsSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs'
import { ROOT, DATA, readJson, writeJson, sleep, rocDate } from './lib.mjs'

const KEEP = 20
const BACKFILL = 10
const GAP_MS = 6000
const universe = readJson(join(DATA, 'universe.json'))
const idxPath = join(DATA, 'charts', '_TWII.json')
if (!existsSync(idxPath)) {
  console.error('沒有加權指數 K 線（先跑 fetch-quotes）')
  process.exit(1)
}
const tradeDates = readJson(idxPath).d.slice(-KEEP)
const prev = readJson(join(DATA, 'flows.json'), { dates: [], market: {}, items: {} })
const num = (s) => Number(String(s ?? '0').replace(/[,\s]/g, '')) || 0

async function getTable(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }, signal: AbortSignal.timeout(30000) })
  const text = await res.text()
  if (!res.ok || text.trimStart().startsWith('<')) throw new Error(`HTTP ${res.status}（可能被限流）`)
  return JSON.parse(text)
}

/** 上市個股：回傳 Map(code → {f,t,d})；當天沒資料回 null */
async function twseStocks(date) {
  const j = await getTable(`https://www.twse.com.tw/rwd/zh/fund/T86?response=json&date=${date.replaceAll('-', '')}&selectType=ALLBUT0999`)
  if (j.stat !== 'OK' || !j.data?.length) return null
  const col = (name) => {
    const i = j.fields.indexOf(name)
    if (i < 0) throw new Error(`T86 欄位改版，找不到「${name}」`)
    return i
  }
  const [f, t, d] = [col('外陸資買賣超股數(不含外資自營商)'), col('投信買賣超股數'), col('自營商買賣超股數')]
  return new Map(j.data.map((r) => [r[0].trim(), { f: num(r[f]), t: num(r[t]), d: num(r[d]) }]))
}

/** 上市全市場買賣超金額（元） */
async function twseMarket(date) {
  const j = await getTable(`https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json&dayDate=${date.replaceAll('-', '')}&type=day`)
  if (j.stat !== 'OK' || !j.data?.length) return null
  const net = (prefix) => j.data.filter((r) => r[0].startsWith(prefix)).reduce((s, r) => s + num(r[3]), 0)
  return { f: net('外資'), t: net('投信'), d: net('自營商'), total: net('合計') }
}

/** 上櫃個股（官方開放資料 OpenAPI，政府資料開放授權；只給最新一個交易日） */
let tpexOpen // 同一次執行只抓一次
async function tpexOpenApi(date) {
  tpexOpen ??= await getTable('https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading')
  if (!tpexOpen.length || rocDate(tpexOpen[0].Date) !== date) return null
  return new Map(tpexOpen.map((r) => [r.SecuritiesCompanyCode.trim(), { f: num(r['ForeignInvestorsInclude MainlandAreaInvestors-Difference']), t: num(r['SecuritiesInvestmentTrustCompanies-Difference']), d: num(r['Dealers-Difference']) }]))
}

/** 上櫃個股：當日優先用開放資料；回補舊日期才用網站端點。網站端點欄位是固定位置：外資合計買賣超=10、投信=13、自營合計=22 */
async function tpexStocks(date) {
  const open = await tpexOpenApi(date).catch(() => null)
  if (open) return open
  const j = await getTable(`https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=${date.replaceAll('-', '/')}&type=Daily&response=json`)
  const table = j.tables?.[0]
  if (!table?.data?.length) return null
  if (table.fields.length !== 24 || table.fields[23] !== '三大法人買賣超股數合計') throw new Error('櫃買三大法人表欄位改版')
  return new Map(table.data.map((r) => [r[0].trim(), { f: num(r[10]), t: num(r[13]), d: num(r[22]) }]))
}

// ───── 增量抓 ─────
const have = new Set(prev.dates)
const want = tradeDates.filter((d) => !have.has(d)).slice(have.size ? -KEEP : -BACKFILL)
const day = {} // date → { market, stocks: Map }
for (const date of want) {
  try {
    const l = await twseStocks(date)
    await sleep(GAP_MS)
    if (!l) {
      console.log(`${date} 上市資料尚未公布，略過`)
      continue
    }
    const market = await twseMarket(date)
    await sleep(GAP_MS)
    const o = (await tpexStocks(date)) ?? new Map()
    await sleep(GAP_MS)
    day[date] = { market, stocks: new Map([...l, ...o]) }
    console.log(`${date} ✓ 上市 ${l.size}、上櫃 ${o.size}`)
  } catch (e) {
    console.warn(`${date} ✗ ${e.message}（下次再補）`)
    await sleep(GAP_MS * 3)
  }
}

// ───── 合併：dates 由舊到新，每家公司三條等長陣列（沒資料的日子為 0）─────
const dates = [...new Set([...prev.dates, ...Object.keys(day)])].sort().slice(-KEEP)
const market = {}
const items = {}
for (const date of dates) market[date] = day[date]?.market ?? prev.market[date] ?? null
for (const c of Object.values(universe.companies)) {
  if (c.market !== 'TW') continue
  const row = { f: [], t: [], d: [] }
  let any = false
  for (const date of dates) {
    const pi = prev.dates.indexOf(date)
    const v = day[date]?.stocks.get(c.id) ?? (pi >= 0 && prev.items[c.id] ? { f: prev.items[c.id].f[pi], t: prev.items[c.id].t[pi], d: prev.items[c.id].d[pi] } : null)
    if (v) any = true
    row.f.push(v?.f ?? 0)
    row.t.push(v?.t ?? 0)
    row.d.push(v?.d ?? 0)
  }
  if (any) items[c.id] = row
}
writeJson(join(DATA, 'flows.json'), { generatedAt: new Date().toISOString(), dates, market, items })

// ───── 長期存檔（回測用，不上站）：data/flows-history.jsonl，一個交易日一行、只增不改 ─────
const HIST = join(ROOT, 'data', 'flows-history.jsonl')
const histDates = new Set(existsSync(HIST) ? readFileSync(HIST, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).date) : [])
const fresh = dates.filter((d) => !histDates.has(d))
if (fresh.length) {
  mkdirSync(join(ROOT, 'data'), { recursive: true })
  appendFileSync(HIST, fresh.map((d) => {
    const i = dates.indexOf(d)
    return JSON.stringify({ date: d, market: market[d], items: Object.fromEntries(Object.entries(items).map(([id, r]) => [id, [r.f[i], r.t[i], r.d[i]]])) })
  }).join('\n') + '\n')
}
console.log(`flows: ${dates.length} 個交易日（${dates[0] ?? '—'} ~ ${dates.at(-1) ?? '—'}），${Object.keys(items).length} 家；本次新增 ${Object.keys(day).length} 天`)
