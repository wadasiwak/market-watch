// 全量檢查 public/data（CI 在 build 前跑，當部署閘門）。ERROR 才擋，WARN 只提示。
// 用法：node scripts/check.mjs
import { readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DATA, readJson } from './lib.mjs'
import { checkNoteFile } from './note-schema.mjs'
import { checkMacro } from './gen-macro.mjs'
import { checkDailyFile } from './gen-daily.mjs'

const errors = []
const warns = []
const universe = readJson(join(DATA, 'universe.json'))
const quotes = readJson(join(DATA, 'quotes.json')).quotes
const ids = Object.keys(universe.companies)

// 榜單：每個成員都要有公司資料；台股產業榜每榜 ≤5、半導體 ≤10
for (const [key, cap] of [['twIndustries', 5], ['semis', 10], ['us', 10]]) {
  for (const g of universe[key]) {
    if (!g.members.length || g.members.length > cap) errors.push(`${g.name} 成員數 ${g.members.length} 不在 1–${cap}`)
    for (const id of g.members) if (!universe.companies[id]) errors.push(`${g.name} 成員 ${id} 無公司資料`)
    if (new Set(g.members).size !== g.members.length) errors.push(`${g.name} 成員重複`)
  }
}
if (universe.twIndustries.length < 25) errors.push(`台股產業只有 ${universe.twIndustries.length} 類，官方資料可能抓壞`)
if (ids.length < 250) errors.push(`公司只有 ${ids.length} 家`)

// 行情覆蓋率
const noQuote = ids.filter((id) => !quotes[id])
if (noQuote.length / ids.length > 0.1) errors.push(`${noQuote.length} 家沒有行情（>10%）`)
else if (noQuote.length) warns.push(`${noQuote.length} 家沒有行情：${noQuote.slice(0, 8).join(',')}`)
for (const ix of universe.indices) if (!quotes[ix.id]) warns.push(`指數 ${ix.name} 沒有行情`)

// 公司說明：逐檔驗證（字數、枚舉、禁用字、來源）；未涵蓋只警告（內容漸進補齊）
const dir = join(DATA, 'notes')
const seen = new Set()
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const note = readJson(join(dir, f))
  seen.add(note.id)
  if (!universe.companies[note.id]) {
    warns.push(`${f} 的公司已不在榜單（保留不顯示）`)
    continue
  }
  checkNoteFile(note, universe).forEach((m) => errors.push(`notes/${f}: ${m}`))
}
const noNote = ids.filter((id) => !seen.has(id) && !universe.companies[id].etf)
if (noNote.length) warns.push(`${noNote.length} 家還沒有說明`)

// 總經週報
if (existsSync(join(DATA, 'macro.json'))) checkMacro(readJson(join(DATA, 'macro.json'))).forEach((m) => errors.push(`macro: ${m}`))
else warns.push('沒有 macro.json')

// 每日盤勢點評
if (existsSync(join(DATA, 'daily.json'))) checkDailyFile(readJson(join(DATA, 'daily.json')), universe.companies).forEach((m) => errors.push(`daily: ${m}`))
else warns.push('沒有 daily.json')

warns.forEach((w) => console.log('WARN  ' + w))
errors.forEach((e) => console.log('ERROR ' + e))
console.log(`\n公司 ${ids.length}、說明 ${seen.size}、行情 ${ids.length - noQuote.length}；${errors.length} ERROR／${warns.length} WARN`)
process.exit(errors.length ? 1 : 0)
