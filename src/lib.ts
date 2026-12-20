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
  const [universe, quotes, calendar, macro, notesIndex, revenue] = await Promise.all([
    getJson<AppData['universe']>('universe'),
    getJson<AppData['quotes']>('quotes'),
    getJson<AppData['calendar']>('calendar', { generatedAt: '', earnings: {} }),
    getJson<AppData['macro']>('macro', null),
    getJson<AppData['notesIndex']>('notes-index', {}),
    getJson<AppData['revenue']>('revenue', {}),
  ])
  return { universe, quotes, calendar, macro, notesIndex, revenue }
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

export const KIND_LABEL = { regular: '定期更新', pre: '財報前預覽', post: '財報後解讀' } as const
