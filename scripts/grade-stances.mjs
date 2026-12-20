// 觀點傾向的「事後成績單」：把每一則說明當下的傾向記進台帳，之後用實際股價評分。
//
// 走一遍（以 2330 在 2026-12-20 標「偏多」為例）：
//   1. 記帳：掃 notes/，每則 entry（id+date+kind）第一次出現就寫進 data/stance-log.json，
//      同時記下「說明日期當天或之前最後一個收盤價」與同日大盤收盤（台股 ^TWII、美股 ^GSPC）
//   2. 評分：說明日期之後滿 20／60 個交易日的，算「個股報酬 − 大盤報酬」
//      偏多＝贏大盤算對；偏空＝輸大盤算對；中性不計勝負，只列平均供對照
//   3. 印出各傾向的筆數、勝率、平均超額報酬；樣本不足 30 筆的標示「樣本太少」
// 台帳只增不改（傾向事後重判也不回頭改舊紀錄），這樣才不會偷看答案。
// 用法：node scripts/grade-stances.mjs          記帳＋評分
import { readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, DATA, readJson, writeJson } from './lib.mjs'

const LOG = join(ROOT, 'data', 'stance-log.json')
const HORIZONS = [20, 60]
const universe = readJson(join(DATA, 'universe.json'))
const chart = (id) => {
  const p = join(DATA, 'charts', `${id.replace(/[^\w-]/g, '_')}.json`)
  return existsSync(p) ? readJson(p) : null
}
const bench = { TW: chart('^TWII'), US: chart('^GSPC') }
/** 該日期當天或之前最後一根 K 的 index；找不到回 -1 */
const idxOnOrBefore = (bars, date) => {
  let i = bars.d.length - 1
  while (i >= 0 && bars.d[i] > date) i--
  return i
}

// ───── 1. 記帳 ─────
const log = readJson(LOG, [])
const seen = new Set(log.map((r) => `${r.id}|${r.date}|${r.kind}`))
let added = 0
for (const f of readdirSync(join(DATA, 'notes')).filter((f) => f.endsWith('.json'))) {
  const note = readJson(join(DATA, 'notes', f))
  const c = universe.companies[note.id]
  if (!c) continue
  for (const e of note.entries) {
    const key = `${note.id}|${e.date}|${e.kind}`
    if (seen.has(key)) continue
    const bars = chart(note.id)
    const b = bench[c.market]
    const i = bars ? idxOnOrBefore(bars, e.date) : -1
    const j = b ? idxOnOrBefore(b, e.date) : -1
    if (i < 0 || j < 0) continue // 沒有價格就先不記，下次再試
    log.push({ id: note.id, market: c.market, date: e.date, kind: e.kind, stance: e.stance, px: bars.c[i], pxDate: bars.d[i], bench: b.c[j] })
    seen.add(key)
    added++
  }
}
log.sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date < b.date ? -1 : 1))
writeJson(LOG, log)
console.log(`台帳：${log.length} 筆（本次新增 ${added}）`)

// ───── 2+3. 評分 ─────
for (const h of HORIZONS) {
  const rows = []
  for (const r of log) {
    const bars = chart(r.id)
    const b = bench[r.market]
    if (!bars || !b) continue
    const i = bars.d.indexOf(r.pxDate)
    const j = idxOnOrBefore(b, r.pxDate)
    if (i < 0 || i + h >= bars.d.length || j + h >= b.d.length) continue // 還沒滿 h 個交易日
    rows.push({ stance: r.stance, excess: (bars.c[i + h] / r.px - 1) * 100 - (b.c[j + h] / r.bench - 1) * 100 })
  }
  console.log(`\n── 說明後 ${h} 個交易日（已到期 ${rows.length} 筆）──`)
  if (!rows.length) {
    console.log('還沒有到期的紀錄')
    continue
  }
  for (const s of ['偏多', '中性', '偏空']) {
    const xs = rows.filter((r) => r.stance === s).map((r) => r.excess)
    if (!xs.length) continue
    const avg = xs.reduce((a, b) => a + b, 0) / xs.length
    const beat = xs.filter((x) => x > 0).length / xs.length
    const win = s === '偏多' ? beat : s === '偏空' ? 1 - beat : null
    console.log(`${s}：${xs.length} 筆，平均超額報酬 ${avg.toFixed(1)}%，贏大盤 ${(beat * 100).toFixed(0)}%${win == null ? '' : `，勝率 ${(win * 100).toFixed(0)}%`}${xs.length < 30 ? '（樣本太少）' : ''}`)
  }
}
