import { useSyncExternalStore } from 'react'
import type { AppData, Company, Note, Quote } from './types'

// ───── 資料載入 ─────
async function getJson<T>(name: string, fallback?: T): Promise<T> {
  try {
    // no-cache：行情一天更新數次，不能吃到瀏覽器舊快取
    const res = await fetch(`./data/${name}.json`, { cache: 'no-cache' })
    if (!res.ok) throw new Error(`${name} HTTP ${res.status}`)
    return (await res.json()) as T
  } catch (e) {
    if (fallback !== undefined) return fallback
    throw e
  }
}

export async function loadAll(): Promise<AppData> {
  const [universe, quotes, calendar, macro, notesIndex, revenue, fundamentals, flows, daily] = await Promise.all([
    getJson<AppData['universe']>('universe'),
    getJson<AppData['quotes']>('quotes'),
    getJson<AppData['calendar']>('calendar', { generatedAt: '', earnings: {} }),
    getJson<AppData['macro']>('macro', null),
    getJson<AppData['notesIndex']>('notes-index', {}),
    getJson<AppData['revenue']>('revenue', {}),
    getJson<AppData['fundamentals']>('fundamentals', { generatedAt: '', officialDate: null, items: {} }),
    getJson<AppData['flows']>('flows', { generatedAt: '', dates: [], market: {}, items: {} }),
    getJson<AppData['daily']>('daily', { entries: [] }),
  ])
  return { universe, quotes, calendar, macro, notesIndex, revenue, fundamentals, flows, daily }
}

export const noteFile = (id: string) => id.replace(/[^\w-]/g, '_')
export const loadNote = (id: string) => getJson<Note | null>(`notes/${noteFile(id)}`, null)

// ───── 路由：#/、#/tw、#/semi、#/us、#/c/2330、#/about ─────
const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}
export function useRoute(): string[] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
}
export const companyHref = (id: string) => `#/c/${encodeURIComponent(id)}`

// ───── 格式化 ─────
export const fmtPrice = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : n < 1000 ? 1 : 0 })

export const fmtPct = (n: number | null | undefined) => (n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`)

/** 漲跌方向 class：台股慣例紅漲綠跌 */
export const dir = (n: number | null | undefined) => (n == null || n === 0 ? 'flat' : n > 0 ? 'up' : 'down')

/** 市值：台股用現價×股數即時算；美股用榜單產生時的市值按股價變動等比換算不了（沒存當時價），直接用榜單值 */
export function marketCap(c: Company, q?: Quote): string {
  const v = c.market === 'TW' && q && c.shares ? q.p * c.shares : c.mcap
  if (v == null) return '—'
  const unit = c.market === 'TW' ? '元' : '美元'
  if (v >= 1e12) return `${(v / 1e12).toFixed(2)} 兆${unit}`
  return `${Math.round(v / 1e8).toLocaleString('en-US')} 億${unit}`
}

const pad = (n: number) => String(n).padStart(2, '0')
/** ISO 或 epoch 秒 → 台灣時間 'MM/DD HH:mm' */
export function fmtTime(t: string | number): string {
  const d = new Date(typeof t === 'number' ? t * 1000 : t)
  const tw = new Date(d.getTime() + 8 * 3600e3)
  return `${pad(tw.getUTCMonth() + 1)}/${pad(tw.getUTCDate())} ${pad(tw.getUTCHours())}:${pad(tw.getUTCMinutes())}`
}
const WEEK = ['日', '一', '二', '三', '四', '五', '六']
/** '2026-12-21' → '12/21（一）' */
export function fmtDate(s: string): string {
  const d = new Date(s + 'T00:00:00Z')
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEK[d.getUTCDay()]}）`
}
export const todayTW = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
export const addDays = (s: string, n: number) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10)

// ───── 我的追蹤：只存在這台裝置的瀏覽器（localStorage），不上傳 ─────
const WATCH_KEY = 'mw-watch-v1'
const watchListeners = new Set<() => void>()
let watchCache: string[] | null = null
function readWatch(): string[] {
  if (watchCache) return watchCache
  try {
    const v = JSON.parse(localStorage.getItem(WATCH_KEY) ?? '[]')
    watchCache = Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 200) : []
  } catch {
    watchCache = []
  }
  return watchCache
}
export function setWatch(ids: string[]) {
  watchCache = [...new Set(ids)]
  try {
    localStorage.setItem(WATCH_KEY, JSON.stringify(watchCache))
  } catch { /* 無痕模式存不了：本次瀏覽仍有效 */ }
  watchListeners.forEach((f) => f())
}
export const toggleWatch = (id: string) => setWatch(readWatch().includes(id) ? readWatch().filter((x) => x !== id) : [...readWatch(), id])
export const isWatched = (id: string) => readWatch().includes(id)
export function useWatch(): string[] {
  return useSyncExternalStore((cb) => {
    watchListeners.add(cb)
    return () => watchListeners.delete(cb)
  }, readWatch)
}

// ───── 追蹤公司的「已讀到哪一則說明」：用來標示有新說明（同樣只存本機）─────
// seen[id] = 這位使用者上次看到的說明日期；沒有紀錄＝還沒建立基準（不算新）
const SEEN_KEY = 'mw-seen-v1'
const seenListeners = new Set<() => void>()
let seenCache: Record<string, string> | null = null
function readSeen(): Record<string, string> {
  if (seenCache) return seenCache
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}')
    seenCache = v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    seenCache = {}
  }
  return seenCache!
}
/** 記下「這幾家目前的說明我看過了」；onlyIfMissing=true 時只替還沒有基準的補上 */
export function markSeen(entries: Record<string, string | undefined>, onlyIfMissing = false) {
  const cur = readSeen()
  const next = { ...cur }
  let changed = false
  for (const [id, date] of Object.entries(entries)) {
    if (!date || (onlyIfMissing && cur[id]) || cur[id] === date) continue
    next[id] = date
    changed = true
  }
  if (!changed) return
  seenCache = next
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(next))
  } catch { /* 存不了就只在本次瀏覽有效 */ }
  seenListeners.forEach((f) => f())
}
export function useSeen(): Record<string, string> {
  return useSyncExternalStore((cb) => {
    seenListeners.add(cb)
    return () => seenListeners.delete(cb)
  }, readSeen)
}
/** 追蹤清單裡「有新說明」的公司 id */
export function unseenIds(watch: string[], seen: Record<string, string>, notesIndex: AppData['notesIndex']): string[] {
  return watch.filter((id) => notesIndex[id] && seen[id] && notesIndex[id].date > seen[id])
}

// ───── 大字模式（存本機）─────
const FONT_KEY = 'mw-font-v1'
const fontListeners = new Set<() => void>()
const readBig = () => document.documentElement.classList.contains('font-big')
export function initFont() {
  try {
    if (localStorage.getItem(FONT_KEY) === 'big') document.documentElement.classList.add('font-big')
  } catch { /* ignore */ }
}
export function toggleFont() {
  const big = document.documentElement.classList.toggle('font-big')
  try {
    localStorage.setItem(FONT_KEY, big ? 'big' : 'normal')
  } catch { /* ignore */ }
  fontListeners.forEach((f) => f())
}
export const useBigFont = () => useSyncExternalStore((cb) => (fontListeners.add(cb), () => fontListeners.delete(cb)), readBig)

// ───── 三大法人：最近 n 個交易日外資買賣超的估計金額（股數 × 最新股價，單位元）─────
export function foreignValue(id: string, data: AppData, days: number): number | null {
  const it = data.flows.items[id]
  const p = data.quotes.quotes[id]?.p
  if (!it || p == null) return null
  return it.f.slice(-days).reduce((a, b) => a + b, 0) * p
}
/** 金額（元）→「+12.3 億」；不足 0.1 億用「萬」 */
export function fmtYi(v: number | null | undefined): string {
  if (v == null) return '—'
  const sign = v > 0 ? '+' : v < 0 ? '−' : ''
  const a = Math.abs(v)
  return a >= 1e7 ? `${sign}${(a / 1e8).toFixed(a >= 1e10 ? 0 : 1)} 億` : `${sign}${Math.round(a / 1e4).toLocaleString('en-US')} 萬`
}
/** 股數 → 張（千股），帶正負號 */
export const fmtLots = (shares: number) => `${shares > 0 ? '+' : shares < 0 ? '−' : ''}${Math.round(Math.abs(shares) / 1000).toLocaleString('en-US')}`

// ───── 類別漲跌：成員的等權平均 ─────
export type Period = 'pct' | 'w1' | 'm1'
export const PERIOD_LABEL: Record<Period, string> = { pct: '今日', w1: '近一週', m1: '近一月' }
export function avgChange(ids: string[], quotes: Record<string, Quote>, period: Period): number | null {
  const xs = ids.map((id) => quotes[id]?.[period]).filter((x): x is number => x != null)
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

export const KIND_LABEL = { regular: '定期更新', pre: '財報前預覽', post: '財報後解讀' } as const
