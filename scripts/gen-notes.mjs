// 用 claude -p（帶 WebSearch）產生公司說明 → public/data/notes/<id>.json
//
// 走一遍：
//   1. 挑對象（--auto）：財報剛公布→post；財報將近→pre；還沒有說明的；最久沒更新的
//   2. 每 4 家一批組 prompt（prompts/notes.md ＋ 公司資料區塊，台股附官方月營收）
//   3. claude -p 在空目錄執行（不載入任何個人記憶／專案設定），回傳 JSON 陣列
//   4. 逐則驗證（note-schema.mjs）＋實測來源網址活著 → 通過才寫檔；每批寫完即落地，可隨時中斷重跑
//
// 用法：
//   node scripts/gen-notes.mjs --auto --max 12          每日排程用
//   node scripts/gen-notes.mjs --missing --concurrency 6  初次鋪滿
//   node scripts/gen-notes.mjs --ids 2330,NVDA --kind pre
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, readFileSync, appendFileSync, existsSync } from 'node:fs'
import { ROOT, DATA, readJson, writeJson, pmap, todayTW } from './lib.mjs'
import { checkEntry } from './note-schema.mjs'

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name)
  return i < 0 ? dflt : (process.argv[i + 1] ?? true)
}
const has = (name) => process.argv.includes('--' + name)
const MODEL = process.env.NOTES_MODEL || 'claude-sonnet-5-5'
const BATCH = Number(arg('batch', 4))
const CONCURRENCY = Number(arg('concurrency', 2))
const MAX = Number(arg('max', 9999))
const MAX_ENTRIES = 6
const STALE_DAYS = 30

const universe = readJson(join(DATA, 'universe.json'))
const calendar = readJson(join(DATA, 'calendar.json'), { earnings: {} }).earnings
const revenue = readJson(join(DATA, 'revenue.json'), {})
const today = todayTW()
const notePath = (id) => join(DATA, 'notes', `${id.replace(/[^\w-]/g, '_')}.json`)
const loadNote = (id) => readJson(notePath(id), null)
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
const CWD = join(ROOT, 'scratch', 'claude-cwd')
mkdirSync(CWD, { recursive: true })
const LOG = join(ROOT, 'scratch', 'gen-notes.log')
const log = (s) => {
  console.log(s)
  appendFileSync(LOG, `${new Date().toISOString()} ${s}\n`)
}

// ───── 1. 挑對象 → [{ id, kind }] ─────
function pickTargets() {
  if (arg('ids')) return String(arg('ids')).split(',').map((id) => ({ id, kind: arg('kind', 'regular') }))
  const all = Object.values(universe.companies).filter((c) => !c.etf).sort((a, b) => (b.mcap ?? 0) - (a.mcap ?? 0))
  const post = []
  const pre = []
  const missing = []
  const stale = []
  for (const c of all) {
    const note = loadNote(c.id)
    const latest = note?.entries[0]
    const ev = calendar[c.id]?.date
    const sinceEv = ev ? daysBetween(ev, today) : null // 正數＝財報已過幾天
    const hasKindSince = (kind, fromDate) => note?.entries.some((e) => e.kind === kind && e.date >= fromDate)
    if (!note) missing.push({ id: c.id, kind: 'regular' })
    else if (sinceEv != null && sinceEv >= 1 && sinceEv <= 5 && !hasKindSince('post', ev)) post.push({ id: c.id, kind: 'post' })
    else if (sinceEv != null && sinceEv <= 0 && sinceEv >= -4 && !note.entries.some((e) => e.kind === 'pre' && daysBetween(e.date, ev) <= 10)) pre.push({ id: c.id, kind: 'pre' })
    else if (daysBetween(latest.date, today) >= STALE_DAYS) stale.push({ id: c.id, kind: 'regular', age: daysBetween(latest.date, today) })
  }
  if (has('missing')) return missing
  stale.sort((a, b) => b.age - a.age)
  return [...post, ...pre, ...missing, ...stale]
}

// ───── 2. prompt ─────
function companyBlock({ id, kind }) {
  const c = universe.companies[id]
  const lines = [`### id: ${id}｜${c.name}${c.nameEn ? `（${c.nameEn}）` : ''}｜${c.market === 'TW' ? `台股 ${c.industry}` : '美股'}｜kind: ${kind}`]
  const ev = calendar[id]
  if (ev) lines.push(`Yahoo 預估財報日：${ev.date}（僅供參考，請自行查證）`)
  const rev = revenue[id]?.slice(0, 3)
  if (rev?.length) {
    lines.push('官方月營收（交易所公告，單位：新台幣千元）：')
    for (const r of rev) lines.push(`- ${r.ym}：${r.rev?.toLocaleString('en-US')}，月增 ${r.mom?.toFixed(1)}%，年增 ${r.yoy?.toFixed(1)}%，累計年增 ${r.cumYoy?.toFixed(1)}%`)
  }
  return lines.join('\n')
}
const basePrompt = readFileSync(join(ROOT, 'prompts', 'notes.md'), 'utf8')
const buildPrompt = (batch) => `${basePrompt}\n今天日期：${today}\n\n## 本批公司\n\n${batch.map(companyBlock).join('\n\n')}\n`

// ───── 3. 呼叫 claude ─────
function runClaude(prompt) {
  return new Promise((resolve, reject) => {
    const p = spawn('claude', ['-p', prompt, '--output-format', 'text', '--allowed-tools', 'WebSearch,WebFetch', '--permission-mode', 'bypassPermissions', '--model', MODEL], { cwd: CWD, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => p.kill('SIGKILL'), 25 * 60e3)
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('close', (code) => {
      clearTimeout(timer)
      code === 0 ? resolve(out) : reject(new Error(`claude exit ${code}: ${(err || out).slice(0, 200)}`))
    })
    p.on('error', reject)
  })
}

function parseArray(text) {
  const a = text.indexOf('[')
  const b = text.lastIndexOf(']')
  if (a < 0 || b <= a) throw new Error('輸出找不到 JSON 陣列')
  return JSON.parse(text.slice(a, b + 1))
}

// ───── 4. 驗證＋寫檔 ─────
/** 來源網址實測：只有確定死掉（404/410/DNS 失敗）才剔除；403/429/逾時視為擋爬蟲，放行。 */
async function liveSources(sources) {
  const checked = await Promise.all(
    sources.map(async (s) => {
      try {
        const r = await fetch(s.url, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }, signal: AbortSignal.timeout(12000) })
        return r.status === 404 || r.status === 410 ? null : s
      } catch (e) {
        return /ENOTFOUND|ERR_INVALID_URL/.test(String(e.cause?.code ?? e.message)) ? null : s
      }
    }),
  )
  return checked.filter(Boolean)
}

async function acceptEntry(raw, target) {
  const entry = { ...raw, date: today, kind: target.kind }
  delete entry.id
  if (Array.isArray(entry.sources)) entry.sources = await liveSources(entry.sources.filter((s) => s && typeof s.url === 'string'))
  const errs = checkEntry(entry)
  if (errs.length) return errs
  const c = universe.companies[target.id]
  const note = loadNote(target.id) ?? { id: target.id, name: c.name, entries: [] }
  // 同一天同 kind 重跑＝覆蓋，不重複堆疊
  note.entries = [entry, ...note.entries.filter((e) => !(e.date === today && e.kind === target.kind))].slice(0, MAX_ENTRIES)
  note.name = c.name
  writeJson(notePath(target.id), note)
  return []
}

// ───── main ─────
const targets = pickTargets().slice(0, MAX)
if (has('dry-run')) {
  console.log(targets.map((t) => `${t.kind} ${t.id} ${universe.companies[t.id]?.name}`).join('\n') || '（沒有對象）')
  process.exit(0)
}
const batches = []
for (let i = 0; i < targets.length; i += BATCH) batches.push(targets.slice(i, i + BATCH))
log(`開始：${targets.length} 家／${batches.length} 批，model=${MODEL}，並行 ${CONCURRENCY}`)
let okN = 0
let failN = 0
await pmap(batches, async (batch, bi) => {
  const label = `批 ${bi + 1}/${batches.length} [${batch.map((t) => t.id).join(',')}]`
  let rows
  for (let attempt = 1; attempt <= 2 && !rows; attempt++) {
    try {
      rows = parseArray(await runClaude(buildPrompt(batch)))
    } catch (e) {
      log(`${label} 第 ${attempt} 次失敗：${e.message}`)
    }
  }
  if (!rows) return (failN += batch.length)
  for (const t of batch) {
    const raw = rows.find((r) => r && String(r.id) === t.id)
    const errs = raw ? await acceptEntry(raw, t) : ['輸出缺這家']
    if (errs.length) {
      failN++
      log(`✗ ${t.id} ${universe.companies[t.id].name}：${errs.join('；')}`)
    } else okN++
  }
  log(`${label} 完成（累計 ✓${okN} ✗${failN}）`)
}, CONCURRENCY)
log(`結束：成功 ${okN}、失敗 ${failN}`)
if (existsSync(LOG) && failN) console.log(`失敗明細見 ${LOG}`)
