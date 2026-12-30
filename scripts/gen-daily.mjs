// 用 claude -p 產生「每日盤勢點評」→ public/data/daily.json（最新在前，保留 KEEP 則）
// 一天兩則：早上那次寫美股（前一晚收盤），傍晚那次寫台股（當天收盤）。
// 該市場沒有新的交易日（週末、休市、已寫過）就什麼都不做；驗證不過不寫檔。
//
// 用法：node scripts/gen-daily.mjs            依現在時間自動選市場（12 點前＝美股）
//       node scripts/gen-daily.mjs --market TW  指定市場
//
// 一則 entry 的例子：
//   { date:'2026-12-26', market:'TW', session:'2026-12-24', headline:'外資回補，電子領漲',
//     tone:'偏多', summary:'…', points:[{title:'…', text:'…', ids:['2330']}], watch:['…'],
//     sources:[{title:'…', url:'https://…'}] }
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, readFileSync } from 'node:fs'
import { ROOT, DATA, readJson, writeJson, todayTW, liveSources } from './lib.mjs'

const MODEL = process.env.DAILY_MODEL || 'claude-sonnet-5-5'
const KEEP = 14
const FILE = join(DATA, 'daily.json')
export const TONES = ['偏多', '中性', '偏空']
const BANNED = /加碼|減碼|停損|停利|買進|賣出|進場|出場|抄底|逢低布局|逢高調節|建議持有|建議觀望|目標價|筆者|底稿|我沒有|我查|我無法|我未能|yenhuah|wadasiwak|持股|```/
const len = (s) => [...String(s ?? '')].length
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '')

/** 回傳錯誤訊息陣列；空陣列＝通過。companies＝universe.companies（驗 ids 用）；傳 null 就不驗 ids。 */
export function checkDailyEntry(e, companies) {
  const errs = []
  const within = (k, v, min, max) => {
    if (typeof v !== 'string' || len(v) < min || len(v) > max) errs.push(`${k} 字數需 ${min}–${max}（現 ${len(v)}）`)
  }
  if (!isDate(e.date)) errs.push('date 格式錯')
  if (!isDate(e.session)) errs.push('session 格式錯')
  if (!['TW', 'US'].includes(e.market)) errs.push('market 需為 TW/US')
  if (!TONES.includes(e.tone)) errs.push(`tone 需為 ${TONES.join('/')}`)
  within('headline', e.headline, 8, 40)
  within('summary', e.summary, 80, 300)
  if (!Array.isArray(e.points) || e.points.length < 3 || e.points.length > 5) errs.push('points 需 3–5 則')
  else
    e.points.forEach((p, i) => {
      within(`points[${i}].title`, p?.title, 4, 24)
      within(`points[${i}].text`, p?.text, 30, 160)
      if (!Array.isArray(p?.ids) || p.ids.length > 4) errs.push(`points[${i}].ids 需 0–4 個`)
      else if (companies) for (const id of p.ids) if (!companies[id]) errs.push(`points[${i}].ids 的 ${id} 不在榜單`)
    })
  if (!Array.isArray(e.watch) || e.watch.length < 2 || e.watch.length > 4) errs.push('watch 需 2–4 則')
  else e.watch.forEach((w, i) => within(`watch[${i}]`, w, 10, 100))
  if (!Array.isArray(e.sources) || e.sources.length < 2 || e.sources.length > 6 || e.sources.some((s) => typeof s?.title !== 'string' || !/^https:\/\/\S+$/.test(s?.url ?? ''))) errs.push('sources 需 2–6 筆 {title, https url}')
  const hit = BANNED.exec(JSON.stringify({ ...e, sources: undefined }))
  if (hit) errs.push(`含禁用字「${hit[0]}」`)
  return errs
}

export function checkDailyFile(d, companies) {
  if (!Array.isArray(d?.entries)) return ['entries 不是陣列']
  // 已存檔的舊點評不驗 ids：榜單每天換，舊文提到的公司掉出榜單是正常的（前端本來就只顯示還在榜單的），
  // 不能因此讓整個 check 失敗、全站停更。ids 只在產生當下把關（gen 時已濾掉榜單外的）。
  return d.entries.flatMap((e, i) => checkDailyEntry(e, null).map((m) => `entries[${i}] ${m}`))
}

// ───────────────────────── 行情底稿 ─────────────────────────
const pct = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`)
const yi = (v) => `${v >= 0 ? '+' : ''}${(v / 1e8).toFixed(1)} 億`
const avg = (ids, q, k) => {
  const xs = ids.map((id) => q[id]?.[k]).filter((x) => x != null)
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}
/** 指數報價時間 → 該市場當地的交易日（美東用 UTC-5 近似，差一小時不影響日期） */
export const sessionDate = (t, market) => new Date((t + (market === 'TW' ? 8 : -5) * 3600) * 1000).toISOString().slice(0, 10)

function digest(market, universe, quotes, flows) {
  const q = quotes
  const L = []
  L.push('### 主要指數（當日漲跌／近一週／近一月）')
  for (const ix of universe.indices) if (q[ix.id]) L.push(`- ${ix.name}：${q[ix.id].p}${ix.unit ?? ''}，${pct(q[ix.id].pct)}／${pct(q[ix.id].w1)}／${pct(q[ix.id].m1)}`)

  const cos = Object.values(universe.companies).filter((c) => c.market === market && !c.etf && q[c.id]?.pct != null)
  const row = (c) => `${c.name}(${c.id}) ${pct(q[c.id].pct)}${q[c.id].vr >= 1.8 ? `，量是平常的 ${q[c.id].vr.toFixed(1)} 倍` : ''}`
  const groups = market === 'TW' ? [...universe.twIndustries, ...universe.semis] : universe.us
  const ranked = groups.map((g) => ({ g, v: avg(g.members, q, 'pct') })).filter((r) => r.v != null).sort((a, b) => b.v - a.v)
  const gline = (r) => `- ${r.g.name}：平均 ${pct(r.v)}（${r.g.members.slice(0, 4).map((id) => `${universe.companies[id].name} ${pct(q[id]?.pct)}`).join('、')}）`
  L.push(`\n### ${market === 'TW' ? '台股' : '美股'}類別當日強弱（各類別代表公司的平均）`, '最強：', ...ranked.slice(0, 5).map(gline), '最弱：', ...ranked.slice(-5).reverse().map(gline))

  if (market === 'US') {
    L.push('\n### 美股產業 ETF 當日漲跌')
    L.push([universe.sectors.benchmark, ...universe.sectors.etfs].filter((s) => q[s.id]).map((s) => `${s.name} ${pct(q[s.id].pct)}`).join('、'))
  }
  const sorted = [...cos].sort((a, b) => q[b.id].pct - q[a.id].pct)
  L.push('\n### 榜單內個股當日漲幅前 8', ...sorted.slice(0, 8).map((c) => '- ' + row(c)), '### 跌幅前 8', ...sorted.slice(-8).reverse().map((c) => '- ' + row(c)))
  const big = [...cos].sort((a, b) => (b.mcap ?? 0) - (a.mcap ?? 0)).slice(0, 10)
  L.push('\n### 市值最大的十家', big.map(row).join('、'))

  if (market === 'TW') {
    const d = flows?.dates?.at(-1)
    const m = d && flows.market[d]
    if (m) L.push(`\n### 三大法人買賣超（上市，${d}）`, `外資 ${yi(m.f)}、投信 ${yi(m.t)}、自營商 ${yi(m.d)}，合計 ${yi(m.total)}`)
  }
  L.push('\n### 可用公司代號（points.ids 只能從這裡選）', cos.map((c) => `${c.id}=${c.name}`).join('、'))
  return L.join('\n')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null)
  const hourTW = new Date(Date.now() + 8 * 3600e3).getUTCHours()
  const market = arg('--market') ?? (hourTW < 12 ? 'US' : 'TW')
  const universe = readJson(join(DATA, 'universe.json'))
  const quotes = readJson(join(DATA, 'quotes.json')).quotes
  const flows = readJson(join(DATA, 'flows.json'))
  const file = readJson(FILE, { entries: [] })

  const ix = quotes[market === 'TW' ? '^TWII' : '^GSPC']
  if (!ix?.t) { console.error('沒有指數行情，略過'); process.exit(1) }
  const session = sessionDate(ix.t, market)
  if (file.entries.some((e) => e.market === market && e.session >= session)) {
    console.log(`daily: ${market} ${session} 已寫過（沒有新的交易日），略過`)
    process.exit(0)
  }

  const today = todayTW()
  const cwd = join(ROOT, 'scratch', 'claude-cwd')
  mkdirSync(cwd, { recursive: true })
  const name = market === 'TW' ? '台股' : '美股'
  const prompt =
    readFileSync(join(ROOT, 'prompts', 'daily.md'), 'utf8') +
    `## 這次的任務\n\n今天日期（台灣）：${today}\n台股最近一個交易日：${sessionDate(quotes['^TWII'].t, 'TW')}；美股最近一個交易日：${sessionDate(quotes['^GSPC'].t, 'US')}（美東日期）。\n要點評的是：**${name} ${session} 這個交易日**（${market === 'US' ? '美東日期；另一個市場台股只在「國際連動」或 watch 帶到' : '台灣日期；美股只在「國際連動」或 watch 帶到'}）。\n\n## 行情底稿\n\n${digest(market, universe, quotes, flows)}\n`

  let entry
  let feedback = '' // 上一次被退回的原因，附在下一次的 prompt 讓模型修正
  for (let attempt = 1; attempt <= 3 && !entry; attempt++) {
    const r = spawnSync('claude', ['-p', prompt + feedback, '--output-format', 'text', '--allowed-tools', 'WebSearch,WebFetch', '--permission-mode', 'bypassPermissions', '--model', MODEL], { cwd, encoding: 'utf8', timeout: 15 * 60e3, maxBuffer: 1 << 26 })
    try {
      const out = r.stdout ?? ''
      const o = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      // 只收規格內的欄位；date/market/session 由程式決定，不信任模型；ids 自動濾掉榜單外的、最多留 4 個
      const obj = { date: today, market, session, headline: o.headline, tone: o.tone, summary: o.summary, points: (o.points ?? []).map((p) => ({ title: p.title, text: p.text, ids: (Array.isArray(p.ids) ? p.ids : []).map(String).filter((id) => universe.companies[id]).slice(0, 4) })), watch: o.watch, sources: await liveSources((o.sources ?? []).filter((s) => s && typeof s.url === 'string')) }
      const errs = checkDailyEntry(obj, universe.companies)
      if (errs.length) throw new Error(errs.join('；'))
      entry = obj
    } catch (e) {
      feedback = `\n## 上一次的輸出被退回\n\n原因：${e.message}。請修正後重新輸出完整 JSON（機構的價位預測請改寫成「多數機構看法偏正向／保守」）。\n`
      console.error(`daily 第 ${attempt} 次失敗：${e.message}${r.stderr ? ' ｜ ' + r.stderr.slice(0, 200) : ''}`)
    }
  }
  if (!entry) process.exit(1)
  writeJson(FILE, { entries: [entry, ...file.entries].slice(0, KEEP) })
  console.log(`daily: ${name} ${session}「${entry.headline}」${entry.tone}`)
}
