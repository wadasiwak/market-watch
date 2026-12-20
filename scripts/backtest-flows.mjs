// 外資買賣超有沒有預測力？用存檔（data/flows-history.jsonl）＋本機 K 線回測。只印結果，不上站。
//
// 走一遍：
//   訊號日 t、個股 i：強度 = 外資當日買賣超股數 ÷ 該股前 20 日平均成交量
//   之後 N 個交易日（5、10、20）的報酬 = close[t+N] / close[t] − 1
//   超額報酬 = 個股報酬 − 同一天全部樣本的平均報酬（扣掉大盤當時的漲跌）
//   每個訊號日把個股依強度排序切五等分，看「外資買最多」那組是否贏「賣最多」那組
//   另外看：外資連買 ≥3 日、連賣 ≥3 日之後的超額報酬
// 用法：node scripts/backtest-flows.mjs
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { ROOT, DATA, readJson } from './lib.mjs'

const HIST = join(ROOT, 'data', 'flows-history.jsonl')
if (!existsSync(HIST)) { console.error('還沒有存檔（先跑 fetch-flows）'); process.exit(1) }
const days = readFileSync(HIST, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).sort((a, b) => a.date.localeCompare(b.date))
const universe = readJson(join(DATA, 'universe.json'))
const ids = Object.values(universe.companies).filter((c) => c.market === 'TW' && !c.etf).map((c) => c.id)
const charts = {}
for (const id of ids) {
  const p = join(DATA, 'charts', `${id}.json`)
  if (existsSync(p)) charts[id] = readJson(p)
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN)
const pct = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%` : '—')

// 連買／連賣天數（含當天），正=連買、負=連賣
const streakAt = (id, di) => {
  const s0 = Math.sign(days[di].items[id]?.[0] ?? 0)
  if (!s0) return 0
  let n = 0
  for (let k = di; k >= 0 && Math.sign(days[k].items[id]?.[0] ?? 0) === s0; k--) n++
  return s0 * n
}

console.log(`存檔 ${days.length} 個交易日（${days[0].date} ~ ${days.at(-1).date}），樣本 ${Object.keys(charts).length} 檔台股（不含 ETF）\n`)
for (const N of [5, 10, 20]) {
  const q = [[], [], [], [], []] // 五等分的超額報酬
  const st = { buy3: [], sell3: [] }
  let nDays = 0
  for (let di = 0; di < days.length; di++) {
    const rows = []
    for (const id of Object.keys(charts)) {
      const c = charts[id]
      const i = c.d.indexOf(days[di].date)
      const f = days[di].items[id]?.[0]
      if (i < 20 || i + N >= c.d.length || f == null) continue
      const avgVol = mean(c.v.slice(i - 20, i).filter((x) => x > 0))
      if (!avgVol || !c.c[i] || !c.c[i + N]) continue
      rows.push({ id, sig: f / avgVol, ret: c.c[i + N] / c.c[i] - 1, streak: streakAt(id, di) })
    }
    if (rows.length < 50) continue
    nDays++
    const base = mean(rows.map((r) => r.ret))
    rows.sort((a, b) => a.sig - b.sig)
    rows.forEach((r, k) => q[Math.min(4, Math.floor((k / rows.length) * 5))].push(r.ret - base))
    for (const r of rows) {
      if (r.streak >= 3) st.buy3.push(r.ret - base)
      if (r.streak <= -3) st.sell3.push(r.ret - base)
    }
  }
  console.log(`── 之後 ${N} 個交易日（可用訊號日 ${nDays} 天）──`)
  if (!nDays) { console.log('  資料還不夠\n'); continue }
  const label = ['外資賣最多', '偏賣', '中間', '偏買', '外資買最多']
  q.forEach((g, k) => console.log(`  ${label[k].padEnd(6, '　')} n=${String(g.length).padStart(5)}  平均超額 ${pct(mean(g)).padStart(8)}  贏過平均的比例 ${(mean(g.map((x) => (x > 0 ? 1 : 0))) * 100).toFixed(0)}%`))
  console.log(`  買最多 − 賣最多 = ${pct(mean(q[4]) - mean(q[0]))}`)
  for (const [k, name] of [['buy3', '外資連買 ≥3 日'], ['sell3', '外資連賣 ≥3 日']]) console.log(`  ${name} n=${String(st[k].length).padStart(5)}  平均超額 ${pct(mean(st[k])).padStart(8)}  贏過平均的比例 ${(mean(st[k].map((x) => (x > 0 ? 1 : 0))) * 100).toFixed(0)}%`)
  console.log()
}
console.log('注意：訊號日彼此重疊、期間很短時，這些數字只反映那段行情，不能當成規律。至少累積 60 個訊號日再下結論。')
