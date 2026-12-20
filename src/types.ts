// public/data/*.json 的型別。資料都由 scripts/ 產生，前端只讀。

export interface Company {
  id: string // 台股＝代號（2330）；美股＝ticker（NVDA）
  market: 'TW' | 'US'
  name: string
  nameEn?: string
  yahoo: string
  board?: 'L' | 'O' // 上市／上櫃
  industry?: string // 台股官方產業別
  shares?: number
  mcap: number | null // 產生榜單當下的市值（台幣元／美元）
  groups: string[]
  etf?: boolean // ETF：只有行情與線圖，沒有公司說明
}

export interface Group {
  id: string
  name: string
  desc?: string
  total: number // 候選池或該產業的公司總數
  members: string[]
}

/** 美台對應主題：同一個題材在美股與台股的代表公司 */
export interface Theme {
  id: string
  name: string
  desc: string
  us: string[]
  tw: string[]
}

export interface Universe {
  generatedAt: string
  twPriceDate: string
  companies: Record<string, Company>
  twIndustries: Group[]
  semis: Group[]
  us: Group[]
  etfs: Group[]
  themes: Theme[]
  sectors: { benchmark: { id: string; name: string }; etfs: { id: string; name: string }[] }
  indices: { id: string; name: string; unit?: string }[]
}

export interface Quote {
  p: number
  chg: number | null
  pct: number | null
  w1: number | null
  m1: number | null
  hi52: number | null
  lo52: number | null
  spark: number[]
  t: number // 報價時間（epoch 秒）
  cur: string
}

export interface Quotes {
  generatedAt: string
  quotes: Record<string, Quote>
}

export type Stance = '偏多' | '中性' | '偏空'
export type NoteKind = 'regular' | 'pre' | 'post'

export interface NoteEntry {
  date: string
  kind: NoteKind
  headline: string
  stance: Stance
  stanceReason: string
  business: string
  latest: string
  bull: string[]
  bear: string[]
  watch: string[]
  earningsDate: string | null
  sources: { title: string; url: string }[]
}

export interface Note {
  id: string
  name: string
  entries: NoteEntry[]
}

export type NotesIndex = Record<string, Pick<NoteEntry, 'date' | 'kind' | 'stance' | 'headline'>>

export interface Calendar {
  generatedAt: string
  earnings: Record<string, { date: string; estimated: boolean } | null>
}

export interface MacroRow {
  date: string
  region: '美國' | '台灣' | '其他'
  event: string
  actual?: string | null
  expected?: string | null
  prior?: string | null
  read?: string
  why?: string
}

export interface Macro {
  date: string
  regime: { label: '風險偏好' | '轉折觀察' | '風險趨避'; text: string }
  fed: string
  lastWeek: MacroRow[]
  nextWeek: MacroRow[]
  sources: { title: string; url: string }[]
}

export interface RevenueRow {
  ym: string
  rev: number | null // 千元
  mom: number | null
  yoy: number | null
  cumYoy: number | null
}

export interface AppData {
  universe: Universe
  quotes: Quotes
  calendar: Calendar
  macro: Macro | null
  notesIndex: NotesIndex
  revenue: Record<string, RevenueRow[]>
}
