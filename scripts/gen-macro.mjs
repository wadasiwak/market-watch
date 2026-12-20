// 用 claude -p 產生總經週報 → public/data/macro.json（每週日跑；週三可再跑一次更新）
// 驗證不過就不覆寫舊檔。用法：node scripts/gen-macro.mjs
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, readFileSync } from 'node:fs'
import { ROOT, DATA, writeJson, todayTW } from './lib.mjs'

const MODEL = process.env.MACRO_MODEL || 'claude-sonnet-5-5'
const REGIMES = ['風險偏好', '轉折觀察', '風險趨避']
const BANNED = /加碼|減碼|停損|停利|買進|賣出|進場|出場|抄底|目標價|筆者|我沒有|我查|我無法|二手來源|```/
const len = (s) => [...String(s ?? '')].length
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '')

export function checkMacro(m) {
  const errs = []
  if (!REGIMES.includes(m.regime?.label)) errs.push('regime.label 不在枚舉')
  if (len(m.regime?.text) < 60 || len(m.regime?.text) > 320) errs.push('regime.text 字數')
  if (len(m.fed) < 60 || len(m.fed) > 320) errs.push('fed 字數')
  const rows = (k, min, max, textKey) => {
    if (!Array.isArray(m[k]) || m[k].length < min || m[k].length > max) return errs.push(`${k} 需 ${min}–${max} 筆`)
    m[k].forEach((r, i) => {
      if (!isDate(r.date)) errs.push(`${k}[${i}].date`)
      if (!['美國', '台灣', '其他'].includes(r.region)) errs.push(`${k}[${i}].region`)
      if (len(r.event) < 2 || len(r.event) > 40) errs.push(`${k}[${i}].event 字數`)
      if (len(r[textKey]) < 10 || len(r[textKey]) > 100) errs.push(`${k}[${i}].${textKey} 字數`)
    })
  }
  rows('lastWeek', 3, 8, 'read')
  rows('nextWeek', 3, 10, 'why')
  if (!Array.isArray(m.sources) || m.sources.length < 3 || m.sources.some((s) => !/^https:\/\//.test(s?.url ?? ''))) errs.push('sources 需 ≥3 筆 https')
  const hit = BANNED.exec(JSON.stringify({ ...m, sources: undefined }))
  if (hit) errs.push(`含禁用字「${hit[0]}」`)
  return errs
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const today = todayTW()
  const cwd = join(ROOT, 'scratch', 'claude-cwd')
  mkdirSync(cwd, { recursive: true })
  const prompt = readFileSync(join(ROOT, 'prompts', 'macro.md'), 'utf8') + `\n今天日期（台灣）：${today}\n`
  let macro
  for (let attempt = 1; attempt <= 2 && !macro; attempt++) {
    const r = spawnSync('claude', ['-p', prompt, '--output-format', 'text', '--allowed-tools', 'WebSearch,WebFetch', '--permission-mode', 'bypassPermissions', '--model', MODEL], { cwd, encoding: 'utf8', timeout: 20 * 60e3, maxBuffer: 1 << 26 })
    try {
      const out = r.stdout ?? ''
      const obj = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
      const errs = checkMacro(obj)
      if (errs.length) throw new Error(errs.join('；'))
      macro = obj
    } catch (e) {
      console.error(`第 ${attempt} 次失敗：${e.message}`)
    }
  }
  if (!macro) process.exit(1)
  writeJson(join(DATA, 'macro.json'), { date: today, ...macro })
  console.log(`${today} macro: 上週 ${macro.lastWeek.length} 筆、本週 ${macro.nextWeek.length} 筆、${macro.regime.label}`)
}
