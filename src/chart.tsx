// K 線圖＋技術指標（純 SVG，自己畫，不依賴圖表套件）。
// 資料：public/data/charts/<id>.json 近一年日線 { d, o, h, l, c, v } 六個等長陣列。
// 指標都在前端用整年資料算，再依所選區間裁最後 N 根顯示（均線前段才不會缺）。
import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtPrice, noteFile } from './lib'

interface Bars { d: string[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[] }
type Series = (number | null)[]

// ───── 指標計算（輸入整段收盤等，輸出等長陣列，前段不足處為 null）─────
export function sma(x: number[], n: number): Series {
  let sum = 0
  return x.map((v, i) => {
    sum += v
    if (i >= n) sum -= x[i - n]
    return i >= n - 1 ? sum / n : null
  })
}
function ema(x: number[], n: number): number[] {
  const k = 2 / (n + 1)
  const out: number[] = []
  x.forEach((v, i) => out.push(i === 0 ? v : v * k + out[i - 1] * (1 - k)))
  return out
}
/** 布林通道：20 日均線 ± 2 倍標準差 */
export function bollinger(c: number[], n = 20, mult = 2): { up: Series; lo: Series } {
  const mid = sma(c, n)
  const up: Series = []
  const lo: Series = []
  c.forEach((_, i) => {
    const m = mid[i]
    if (m == null) return void (up.push(null), lo.push(null))
    let sq = 0
    for (let j = i - n + 1; j <= i; j++) sq += (c[j] - m) ** 2
    const sd = Math.sqrt(sq / n)
    up.push(m + mult * sd)
    lo.push(m - mult * sd)
  })
  return { up, lo }
}
/** RSI(14)，Wilder 平滑 */
export function rsi(c: number[], n = 14): Series {
  const out: Series = [null]
  let gain = 0
  let loss = 0
  for (let i = 1; i < c.length; i++) {
    const ch = c[i] - c[i - 1]
    const g = Math.max(ch, 0)
    const l = Math.max(-ch, 0)
    if (i <= n) {
      gain += g / n
      loss += l / n
      out.push(i === n ? 100 - 100 / (1 + gain / (loss || 1e-9)) : null)
    } else {
      gain = (gain * (n - 1) + g) / n
      loss = (loss * (n - 1) + l) / n
      out.push(100 - 100 / (1 + gain / (loss || 1e-9)))
    }
  }
  return out
}
/** KD(9,3,3)：台股最常用的隨機指標 */
export function kd(h: number[], l: number[], c: number[], n = 9): { k: Series; d: Series } {
  const k: Series = []
  const d: Series = []
  let pk = 50
  let pd = 50
  c.forEach((close, i) => {
    if (i < n - 1) return void (k.push(null), d.push(null))
    let hi = -Infinity
    let lo = Infinity
    for (let j = i - n + 1; j <= i; j++) {
      hi = Math.max(hi, h[j])
      lo = Math.min(lo, l[j])
    }
    const rsv = hi === lo ? 50 : ((close - lo) / (hi - lo)) * 100
    pk = (pk * 2) / 3 + rsv / 3
    pd = (pd * 2) / 3 + pk / 3
    k.push(pk)
    d.push(pd)
  })
  return { k, d }
}
/** MACD(12,26,9)：dif=快慢均線差、sig=訊號線、hist=柱狀體 */
export function macd(c: number[]): { dif: number[]; sig: number[]; hist: number[] } {
  const e12 = ema(c, 12)
  const e26 = ema(c, 26)
  const dif = c.map((_, i) => e12[i] - e26[i])
  const sig = ema(dif, 9)
  return { dif, sig, hist: dif.map((v, i) => v - sig[i]) }
}

// ───── 元件 ─────
const RANGES = [['3 個月', 63], ['6 個月', 126], ['1 年', 9999]] as const
const SUBS = {
  kd: { label: 'KD', help: 'KD 看短線強弱：數值在 0–100 之間，高於 80 代表近期漲多、低於 20 代表近期跌多。K 線（藍）反應快，D 線（橘）反應慢。' },
  rsi: { label: 'RSI', help: 'RSI 衡量一段時間內漲勢占比：高於 70 常被視為偏熱，低於 30 常被視為偏冷，50 是多空分界。' },
  macd: { label: 'MACD', help: 'MACD 看中期趨勢：柱狀體在零軸上方代表上漲動能較強，下方代表下跌動能較強；柱子變短代表動能減弱。' },
} as const
type Sub = keyof typeof SUBS
const MA_COLORS = { 5: '#e09b00', 20: '#2f6fd6', 60: '#9b51e0' } as const

function fmtVol(v: number, tw: boolean): string {
  const n = tw ? v / 1000 : v
  const unit = tw ? '張' : '股'
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 億${unit}`
  if (n >= 1e4) return `${(n / 1e4).toFixed(1)} 萬${unit}`
  return `${Math.round(n).toLocaleString('en-US')} ${unit}`
}

export function Chart({ id, market }: { id: string; market: 'TW' | 'US' | 'IDX' }) {
  const [bars, setBars] = useState<Bars | null | 'loading'>('loading')
  const [range, setRange] = useState<number>(126)
  const [sub, setSub] = useState<Sub>('kd')
  const [showMa, setShowMa] = useState(true)
  const [showBb, setShowBb] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  const [width, setWidth] = useState(720)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    setBars('loading')
    fetch(`./data/charts/${noteFile(id)}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: Bars | null) => alive && setBars(b && b.d?.length > 5 ? b : null), () => alive && setBars(null))
    return () => { alive = false }
  }, [id])

  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, Math.round(e.contentRect.width))))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  const ind = useMemo(() => {
    if (!bars || bars === 'loading') return null
    return { ma5: sma(bars.c, 5), ma20: sma(bars.c, 20), ma60: sma(bars.c, 60), bb: bollinger(bars.c), rsi: rsi(bars.c), kd: kd(bars.h, bars.l, bars.c), macd: macd(bars.c) }
  }, [bars])

  return (
    <div className="chart" ref={box}>
      <div className="chart-ctl">
        <div className="seg" role="group" aria-label="區間">
          {RANGES.map(([label, n]) => <button key={n} className={range === n ? 'on' : ''} onClick={() => setRange(n)}>{label}</button>)}
        </div>
        <label><input type="checkbox" checked={showMa} onChange={(e) => setShowMa(e.target.checked)} /> 均線</label>
        <label><input type="checkbox" checked={showBb} onChange={(e) => setShowBb(e.target.checked)} /> 布林通道</label>
        <div className="seg" role="group" aria-label="副圖指標">
          {(Object.keys(SUBS) as Sub[]).map((k) => <button key={k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{SUBS[k].label}</button>)}
        </div>
      </div>
      {bars === 'loading' ? (
        <p className="muted small">線圖載入中…</p>
      ) : !bars || !ind ? (
        <p className="muted small">線圖暫時無法取得，請稍後再試。</p>
      ) : (
        <Plot bars={bars} ind={ind} n={Math.min(range, bars.d.length)} width={width} sub={sub} showMa={showMa} showBb={showBb} hover={hover} setHover={setHover} tw={market === 'TW'} isIndex={market === 'IDX'} />
      )}
      <p className="small muted chart-help">
        {showMa && <>均線是過去 N 天的平均收盤價：<b style={{ color: MA_COLORS[5] }}>5 日</b>、<b style={{ color: MA_COLORS[20] }}>20 日（月線）</b>、<b style={{ color: MA_COLORS[60] }}>60 日（季線）</b>。</>}
        {showBb && '布林通道是月線上下各兩個標準差，股價大多落在通道內；通道變寬代表波動變大。'}
        {SUBS[sub].help} 技術指標只描述過去的價格走勢，不能預測未來。
      </p>
    </div>
  )
}

interface PlotProps {
  bars: Bars
  ind: { ma5: Series; ma20: Series; ma60: Series; bb: { up: Series; lo: Series }; rsi: Series; kd: { k: Series; d: Series }; macd: { dif: number[]; sig: number[]; hist: number[] } }
  n: number
  width: number
  sub: Sub
  showMa: boolean
  showBb: boolean
  hover: number | null
  setHover: (i: number | null) => void
  tw: boolean
  isIndex: boolean
}

function Plot({ bars, ind, n, width, sub, showMa, showBb, hover, setHover, tw, isIndex }: PlotProps) {
  const from = bars.d.length - n
  const cut = <T,>(a: T[]) => a.slice(from)
  const d = cut(bars.d), o = cut(bars.o), h = cut(bars.h), l = cut(bars.l), c = cut(bars.c), v = cut(bars.v)
  const ma = { 5: cut(ind.ma5), 20: cut(ind.ma20), 60: cut(ind.ma60) }
  const bbUp = cut(ind.bb.up), bbLo = cut(ind.bb.lo)

  const padR = 56
  const plotW = width - padR - 4
  const H1 = width < 500 ? 200 : 270 // 價格
  const H2 = isIndex ? 0 : 56 // 成交量（指數不畫）
  const H3 = 96 // 副圖
  const gap = 14
  const top = 8
  const yVol = top + H1 + gap
  const ySub = yVol + (H2 ? H2 + gap : 0)
  const total = ySub + H3 + 20
  const step = plotW / n
  const bw = Math.max(1, Math.min(11, step * 0.68))
  const x = (i: number) => 2 + step * (i + 0.5)

  // 價格軸：含布林通道時把通道也納入範圍
  const extra = showBb ? [...bbUp, ...bbLo].filter((z): z is number => z != null) : []
  const lo = Math.min(...l, ...extra)
  const hi = Math.max(...h, ...extra)
  const padY = (hi - lo) * 0.05 || 1
  const y = (p: number) => top + ((hi + padY - p) / (hi - lo + 2 * padY)) * H1
  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4)
  const vMax = Math.max(...v, 1)
  const path = (s: Series, fy: (z: number) => number) => {
    let out = ''
    let pen = false
    s.forEach((z, i) => {
      if (z == null) return void (pen = false)
      out += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${fy(z).toFixed(1)}`
      pen = true
    })
    return out
  }

  // 布林通道填色：上緣由左到右，再接下緣由右到左，圍成一塊
  const bbIdx = bbUp.map((z, k) => (z != null && bbLo[k] != null ? k : -1)).filter((k) => k >= 0)
  const band = bbIdx.length
    ? 'M' + bbIdx.map((k) => `${x(k).toFixed(1)},${y(bbUp[k]!).toFixed(1)}`).join('L') + 'L' + [...bbIdx].reverse().map((k) => `${x(k).toFixed(1)},${y(bbLo[k]!).toFixed(1)}`).join('L') + 'Z'
    : ''

  // 副圖
  let subEl: React.ReactNode
  let subInfo = ''
  const hi3 = hover ?? n - 1
  const f1 = (z: number | null | undefined) => (z == null ? '—' : z.toFixed(1))
  if (sub === 'macd') {
    const dif = cut(ind.macd.dif), sig = cut(ind.macd.sig), hist = cut(ind.macd.hist)
    const m = Math.max(...dif.map(Math.abs), ...sig.map(Math.abs), ...hist.map(Math.abs), 1e-9)
    const ys = (z: number) => ySub + H3 / 2 - (z / m) * (H3 / 2 - 4)
    subInfo = `DIF ${dif[hi3].toFixed(2)}　訊號 ${sig[hi3].toFixed(2)}　柱 ${hist[hi3].toFixed(2)}`
    subEl = (
      <>
        <line x1={2} x2={2 + plotW} y1={ys(0)} y2={ys(0)} className="grid" />
        {hist.map((z, i) => <rect key={i} x={x(i) - bw / 2} width={bw} y={Math.min(ys(z), ys(0))} height={Math.max(0.5, Math.abs(ys(z) - ys(0)))} className={z >= 0 ? 'k-up' : 'k-down'} opacity={0.75} />)}
        <path d={path(dif, ys)} className="ln" stroke={MA_COLORS[20]} />
        <path d={path(sig, ys)} className="ln" stroke={MA_COLORS[5]} />
      </>
    )
  } else {
    const ys = (z: number) => ySub + H3 - 3 - (z / 100) * (H3 - 6)
    const [hiLine, loLine] = sub === 'kd' ? [80, 20] : [70, 30]
    const lines = sub === 'kd' ? [[cut(ind.kd.k), MA_COLORS[20]], [cut(ind.kd.d), MA_COLORS[5]]] as const : [[cut(ind.rsi), MA_COLORS[20]]] as const
    subInfo = sub === 'kd' ? `K ${f1(lines[0][0][hi3])}　D ${f1(lines[1]![0][hi3])}` : `RSI ${f1(lines[0][0][hi3])}`
    subEl = (
      <>
        <rect x={2} width={plotW} y={ys(hiLine)} height={ys(loLine) - ys(hiLine)} className="band" />
        {[hiLine, loLine].map((z) => <g key={z}><line x1={2} x2={2 + plotW} y1={ys(z)} y2={ys(z)} className="grid" /><text x={width - padR + 6} y={ys(z) + 4} className="ax">{z}</text></g>)}
        {lines.map(([s, color], i) => <path key={i} d={path(s, ys)} className="ln" stroke={color} />)}
      </>
    )
  }

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.floor((e.clientX - r.left - 2) / step)
    setHover(i >= 0 && i < n ? i : null)
  }
  const i = hover ?? n - 1
  const prevC = i > 0 ? c[i - 1] : bars.c[from - 1]
  const pct = prevC ? ((c[i] / prevC - 1) * 100) : null
  // X 軸月份標籤：每月第一根
  const months = d.map((s, k) => (k === 0 || s.slice(0, 7) !== d[k - 1].slice(0, 7) ? k : -1)).filter((k) => k > 0)
  const monthEvery = Math.ceil(months.length / Math.max(3, Math.floor(plotW / 70)))

  return (
    <>
      <div className="chart-info small num">
        <strong>{d[i]}</strong>　開 {fmtPrice(o[i])}　高 {fmtPrice(h[i])}　低 {fmtPrice(l[i])}　收 <strong className={pct == null || pct === 0 ? '' : pct > 0 ? 'up' : 'down'}>{fmtPrice(c[i])}{pct != null && `（${pct > 0 ? '+' : ''}${pct.toFixed(2)}%）`}</strong>
        {!isIndex && <>　量 {fmtVol(v[i], tw)}</>}
        {showMa && <span className="chart-ma">　{([5, 20, 60] as const).map((k) => <span key={k} style={{ color: MA_COLORS[k] }}>MA{k} {ma[k][i] == null ? '—' : fmtPrice(ma[k][i])}　</span>)}</span>}
      </div>
      <svg width={width} height={total} className="plot" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`${d[0]} 至 ${d[n - 1]} 的 K 線圖`}>
        {ticks.map((t, k) => <g key={k}><line x1={2} x2={2 + plotW} y1={y(t)} y2={y(t)} className="grid" /><text x={width - padR + 6} y={y(t) + 4} className="ax">{fmtPrice(t)}</text></g>)}
        {months.filter((_, k) => k % monthEvery === 0).map((k) => <text key={k} x={x(k)} y={total - 5} className="ax" textAnchor="middle">{d[k].slice(2, 7).replace('-', '/')}</text>)}
        {showBb && <path d={band} className="bb" />}
        {c.map((close, k) => {
          const up = close >= o[k]
          return (
            <g key={k} className={up ? 'k-up' : 'k-down'}>
              <line x1={x(k)} x2={x(k)} y1={y(h[k])} y2={y(l[k])} strokeWidth={1} />
              <rect x={x(k) - bw / 2} width={bw} y={y(Math.max(close, o[k]))} height={Math.max(1, Math.abs(y(close) - y(o[k])))} />
              {H2 > 0 && <rect x={x(k) - bw / 2} width={bw} y={yVol + H2 - (v[k] / vMax) * H2} height={(v[k] / vMax) * H2} opacity={0.55} />}
            </g>
          )
        })}
        {showMa && ([5, 20, 60] as const).map((k) => <path key={k} d={path(ma[k], y)} className="ln" stroke={MA_COLORS[k]} />)}
        {H2 > 0 && <text x={4} y={yVol + 10} className="ax">成交量</text>}
        {subEl}
        <text x={4} y={ySub + 11} className="ax">{SUBS[sub].label}　{subInfo}</text>
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={top} y2={ySub + H3} className="cross" />}
      </svg>
    </>
  )
}
