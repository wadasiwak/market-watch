// 抓榜單公司的下次財報日 → public/data/calendar.json
// 來源：Yahoo quoteSummary calendarEvents（需 crumb，所以只在本機跑，不進 GitHub Actions）。
// 三態：有日期=字串；null=查過確定沒有；抓失敗=保留上一版的值（不把暫時失敗寫死成沒有）。
// 用法：node scripts/fetch-calendar.mjs
import { join } from 'node:path'
import { DATA, readJson, writeJson, yahooSession, pmap, todayTW } from './lib.mjs'

const universe = readJson(join(DATA, 'universe.json'))
const prev = readJson(join(DATA, 'calendar.json'), { earnings: {} })
const today = todayTW()
const y = await yahooSession()
const earnings = {}
let failed = 0

await pmap(Object.values(universe.companies), async (c) => {
  try {
    const r = await y.summary(c.yahoo, 'calendarEvents')
    const e = r.calendarEvents?.earnings ?? {}
    const dates = (e.earningsDate ?? []).map((x) => x.fmt?.slice(0, 10)).filter(Boolean).sort()
    const next = dates.find((d) => d >= today)
    // 過去 10 天內剛公布的也留著，財報後解讀要用
    const recent = dates.filter((d) => d < today).pop()
    const keepRecent = recent && (Date.parse(today) - Date.parse(recent)) / 864e5 <= 10 ? recent : null
    const date = next ?? keepRecent
    earnings[c.id] = date ? { date, estimated: e.isEarningsDateEstimate !== false && dates.length > 1 } : null
  } catch {
    failed++
    if (prev.earnings[c.id] !== undefined) earnings[c.id] = prev.earnings[c.id]
  }
}, 4)

writeJson(join(DATA, 'calendar.json'), { generatedAt: new Date().toISOString(), earnings })
const n = Object.values(earnings).filter(Boolean).length
console.log(`${today} calendar: ${n} 家有財報日、${failed} 家抓取失敗`)
