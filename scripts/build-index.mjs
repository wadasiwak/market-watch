// 掃 public/data/notes/*.json → public/data/notes-index.json（榜單頁與首頁只需要每家最新一則的摘要）
// build / dev 前自動跑。用法：node scripts/build-index.mjs
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DATA, readJson, writeJson } from './lib.mjs'

const dir = join(DATA, 'notes')
const index = {}
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const note = readJson(join(dir, f))
  const e = note.entries?.[0]
  if (e) index[note.id] = { date: e.date, kind: e.kind, stance: e.stance, headline: e.headline }
}
writeJson(join(DATA, 'notes-index.json'), index)
console.log(`notes-index: ${Object.keys(index).length} 家`)
