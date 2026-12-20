// 類別強弱頁（含美台對應）與我的追蹤頁
import { useEffect, useState } from 'react'
import type { AppData, Theme } from './types'
import { KIND_LABEL, PERIOD_LABEL, type Period, addDays, avgChange, fmtYi, foreignValue, companyHref, fmtDate, markSeen, setWatch, unseenIds, useSeen, useWatch } from './lib'
import { DivergingBar, GroupTable, Pct, StanceChip } from './ui'

// ───────────────────────── 類別強弱 ─────────────────────────
// 美台落差門檻（百分點）：超過才標「美股領先／台股領先」，否則視為同步
const GAP: Record<Period, number> = { pct: 1.5, w1: 3, m1: 5 }

export function HeatPage({ data }: { data: AppData }) {
  const [period, setPeriod] = useState<Period>('w1')
  const { universe, quotes } = data
  const q = quotes.quotes
  const groupRows = (groups: AppData['universe']['twIndustries'], page: string) =>
    groups.map((g) => ({ key: g.id, label: g.name, href: `#/${page}/${g.id}`, v: avgChange(g.members, q, period) }))
  const etfRows = universe.sectors.etfs.map((e) => ({ key: e.id, label: `${e.name}`, sub: e.id, v: q[e.id]?.[period] ?? null }))
  const bench = q[universe.sectors.benchmark.id]?.[period] ?? null

  return (
    <>
      <div className="page-head">
        <h1>類別強弱</h1>
        <p className="muted">哪些類別最近比較強、哪些比較弱？台股各類別取榜單成員的平均漲跌幅；美股類股用對應的 ETF。</p>
        <div className="seg big" role="group" aria-label="期間">
          {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
            <button key={p} className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>{PERIOD_LABEL[p]}</button>
          ))}
        </div>
      </div>

      <section className="card" id="themes">
        <header className="card-head">
          <h2>🇺🇸🇹🇼 美台對應主題</h2>
          <span className="muted small">同一個題材在美股與台股的代表公司，{PERIOD_LABEL[period]}平均漲跌並排比較</span>
        </header>
        <div className="themes">
          {universe.themes.map((th) => <ThemeCard key={th.id} th={th} data={data} period={period} />)}
        </div>
      </section>

      <div className="grid2 pair">
        <RankCard title="美股類股強弱" note={`各類股 ETF 的${PERIOD_LABEL[period]}漲跌・大盤（SPY）${bench == null ? '—' : `${bench > 0 ? '+' : ''}${bench.toFixed(2)}%`}`} rows={etfRows} bench={bench} />
        <RankCard title="半導體各環節強弱" note={`各環節前十大的${PERIOD_LABEL[period]}平均漲跌`} rows={groupRows(universe.semis, 'semi')} />
      </div>
      <RankCard title="台股各產業強弱" note={`各產業市值前五大的${PERIOD_LABEL[period]}平均漲跌・點產業名稱看成員`} rows={groupRows(universe.twIndustries, 'tw')} twoCol />
      <FlowRank data={data} period={period} />
      <RankCard title="美股各類別強弱" note={`本站美股榜單各類別成員的${PERIOD_LABEL[period]}平均漲跌`} rows={groupRows(universe.us, 'us')} />
    </>
  )
}

function ThemeCard({ th, data, period }: { th: Theme; data: AppData; period: Period }) {
  const q = data.quotes.quotes
  const us = avgChange(th.us, q, period)
  const tw = avgChange(th.tw, q, period)
  const gap = us != null && tw != null ? us - tw : null
  const badge = gap == null ? null : Math.abs(gap) < GAP[period] ? { text: '美台同步', cls: 'neutral' } : gap > 0 ? { text: `美股領先 ${gap.toFixed(1)} 個百分點`, cls: 'us' } : { text: `台股領先 ${(-gap).toFixed(1)} 個百分點`, cls: 'tw' }
  const Side = ({ label, ids, avg }: { label: string; ids: string[]; avg: number | null }) => (
    <div className="theme-side">
      <div className="theme-avg"><span className="muted small">{label}平均</span><span className="theme-num"><Pct v={avg} /></span></div>
      <ul>
        {ids.map((id) => (
          <li key={id}><a href={companyHref(id)}>{data.universe.companies[id]?.name ?? id}</a><Pct v={q[id]?.[period]} /></li>
        ))}
      </ul>
    </div>
  )
  return (
    <article className="theme">
      <header>
        <h3>{th.name}</h3>
        {badge && <span className={`chip gap-${badge.cls}`}>{badge.text}</span>}
      </header>
      <p className="muted small">{th.desc}</p>
      <div className="theme-sides">
        <Side label="美股" ids={th.us} avg={us} />
        <Side label="台股" ids={th.tw} avg={tw} />
      </div>
    </article>
  )
}

/** 外資資金流向：各產業榜單成員的外資買賣超估計金額加總。期間對應：今日=1 日、近一週=5 日、近一月=全部已累積天數（最多 20） */
function FlowRank({ data, period }: { data: AppData; period: Period }) {
  const n = data.flows.dates.length
  if (!n) return null
  const days = Math.min(n, period === 'pct' ? 1 : period === 'w1' ? 5 : 20)
  const rows = [...data.universe.twIndustries.map((g) => ({ g, page: 'tw' })), ...data.universe.semis.map((g) => ({ g, page: 'semi' }))]
    .map(({ g, page }) => {
      const vs = g.members.map((id) => foreignValue(id, data, days)).filter((v): v is number => v != null)
      return { key: g.id, label: g.name, href: `#/${page}/${g.id}`, v: vs.length ? vs.reduce((a, b) => a + b, 0) : null }
    })
    .filter((r): r is typeof r & { v: number } => r.v != null)
    .sort((a, b) => b.v - a.v)
  const max = Math.max(...rows.map((r) => Math.abs(r.v)), 1)
  return (
    <section className="card" id="flow-rank">
      <header className="card-head">
        <h2>外資資金流向（台股）</h2>
        <span className="muted small">各類別榜單成員近 {days} 個交易日外資買賣超的估計金額加總（至 {fmtDate(data.flows.dates[n - 1])}）{days < (period === 'm1' ? 20 : period === 'w1' ? 5 : 1) ? '・資料逐日累積中' : ''}</span>
      </header>
      <ol className="rank-list two">
        {rows.map((r, i) => (
          <li key={r.key}>
            <span className="rank-n muted small">{i + 1}</span>
            <span className="rank-label"><a href={r.href}>{r.label}</a></span>
            <DivergingBar v={r.v} max={max} />
            <span className={`num ${r.v > 0 ? 'up' : r.v < 0 ? 'down' : 'flat'}`}>{fmtYi(r.v)}</span>
          </li>
        ))}
      </ol>
      <p className="small muted">只計入各類別榜單上的公司（產業前五大、各環節前十大），不是整個產業的總額；同一家公司可能同時出現在產業與半導體環節。</p>
    </section>
  )
}

interface Row { key: string; label: string; sub?: string; href?: string; v: number | null }
function RankCard({ title, note, rows, bench, twoCol }: { title: string; note: string; rows: Row[]; bench?: number | null; twoCol?: boolean }) {
  const sorted = [...rows].sort((a, b) => (b.v ?? -1e9) - (a.v ?? -1e9))
  const max = Math.max(...rows.map((r) => Math.abs(r.v ?? 0)), 0.01)
  return (
    <section className="card">
      <header className="card-head">
        <h2>{title}</h2>
        <span className="muted small">{note}</span>
      </header>
      <ol className={`rank-list ${twoCol ? 'two' : ''}`}>
        {sorted.map((r, i) => (
          <li key={r.key}>
            <span className="rank-n muted small">{i + 1}</span>
            <span className="rank-label">
              {r.href ? <a href={r.href}>{r.label}</a> : r.label}
              {r.sub && <span className="muted small"> {r.sub}</span>}
              {bench != null && r.v != null && <span className="muted small">　{r.v >= bench ? '強於' : '弱於'}大盤</span>}
            </span>
            <DivergingBar v={r.v} max={max} />
            <Pct v={r.v} />
          </li>
        ))}
      </ol>
    </section>
  )
}

// ───────────────────────── 我的追蹤 ─────────────────────────
/** 追蹤頁頂端的提示：有新說明的公司、一週內要公布財報的公司 */
function WatchAlerts({ data, ids, fresh, today }: { data: AppData; ids: string[]; fresh: string[]; today: string }) {
  const soon = ids
    .map((id) => ({ id, date: data.calendar.earnings[id]?.date }))
    .filter((x): x is { id: string; date: string } => !!x.date && x.date >= today && x.date <= addDays(today, 7))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  if (!fresh.length && !soon.length) return null
  const name = (id: string) => data.universe.companies[id].name
  return (
    <section className="card notice" id="watch-alerts">
      <h2>🔔 追蹤的公司有新動態</h2>
      <ul className="alerts">
        {fresh.map((id) => (
          <li key={`n${id}`}>
            <span className="chip new">新說明</span>
            <a href={companyHref(id)}><strong>{name(id)}</strong>：{data.notesIndex[id].headline}</a>
          </li>
        ))}
        {soon.map(({ id, date }) => (
          <li key={`e${id}`}>
            <span className="chip soon">財報將近</span>
            <a href={companyHref(id)}><strong>{name(id)}</strong> 預計 {fmtDate(date)} 公布財報</a>
          </li>
        ))}
      </ul>
      {fresh.length > 0 && <button className="chip link" onClick={() => markSeen(Object.fromEntries(fresh.map((id) => [id, data.notesIndex[id].date])))}>全部標為已讀</button>}
    </section>
  )
}

export function WatchPage({ data, shared }: { data: AppData; shared?: string }) {
  const mine = useWatch()
  const [copied, setCopied] = useState(false)
  const seen = useSeen()
  // 第一次進來（或剛匯入清單）替還沒有基準的公司記下「目前這則看過了」，之後有更新的才算新
  useEffect(() => {
    markSeen(Object.fromEntries(mine.map((id) => [id, data.notesIndex[id]?.date])), true)
  }, [mine, data.notesIndex])
  const known = (ids: string[]) => ids.filter((id) => data.universe.companies[id])
  // 分享連結 #/watch/2330,NVDA：嚴格只收榜單內的代號
  const sharedIds = shared ? known([...new Set(shared.split(',').map((s) => s.trim()))]).slice(0, 100) : []
  const isShared = sharedIds.length > 0 && sharedIds.join() !== known(mine).join()
  const ids = isShared ? sharedIds : known(mine)
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
  const upcoming = ids
    .map((id) => ({ id, ev: data.calendar.earnings[id] }))
    .filter((x) => x.ev && x.ev.date >= today)
    .sort((a, b) => (a.ev!.date < b.ev!.date ? -1 : 1))

  const share = async () => {
    const url = `${location.origin}${location.pathname}#/watch/${ids.map(encodeURIComponent).join(',')}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      prompt('複製這個連結：', url)
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>我的追蹤</h1>
        <p className="muted">在任何榜單或公司頁按 ☆，就會加到這裡。清單只存在你這台裝置的瀏覽器，不會上傳，也不需要註冊。</p>
      </div>
      {isShared && (
        <section className="card notice">
          <p>這是一份別人分享的清單（{sharedIds.length} 家）。</p>
          <div className="chips">
            <button className="chip link" onClick={() => { setWatch([...mine, ...sharedIds]); location.hash = '#/watch' }}>全部加入我的追蹤</button>
            <a className="chip link" href="#/watch">看我自己的清單</a>
          </div>
        </section>
      )}
      {!isShared && <WatchAlerts data={data} ids={ids} fresh={unseenIds(ids, seen, data.notesIndex)} today={today} />}
      {ids.length === 0 ? (
        <section className="card">
          <h2>還沒有追蹤任何公司</h2>
          <p>到 <a href="#/tw">台股產業</a>、<a href="#/semi">半導體</a> 或 <a href="#/us">美股</a> 榜單，按公司名稱左邊的 ☆ 就能加入。也可以用上方的搜尋找公司。</p>
        </section>
      ) : (
        <>
          <GroupTable data={data} group={{ id: 'watch', name: isShared ? '分享的清單' : '追蹤中的公司', total: ids.length, members: ids }} />
          {!isShared && (
            <div className="chips actions">
              <button className="chip link" onClick={share}>{copied ? '✓ 已複製連結' : '🔗 複製分享連結'}</button>
              <button className="chip link" onClick={() => confirm('確定清空追蹤清單？') && setWatch([])}>清空清單</button>
            </div>
          )}
          {upcoming.length > 0 && (
            <section className="card">
              <header className="card-head"><h2>📅 追蹤公司的下次財報</h2><span className="muted small">日期可能為預估，以公司公告為準</span></header>
              <ul className="agenda">
                {upcoming.map(({ id, ev }) => (
                  <li key={id}><span className="agenda-date">{fmtDate(ev!.date)}</span><a href={companyHref(id)}>{data.universe.companies[id].name} <span className="muted small">{id}</span></a></li>
                ))}
              </ul>
            </section>
          )}
          <section className="card">
            <header className="card-head"><h2>📝 追蹤公司的最新說明</h2></header>
            <ul className="notes-list">
              {ids.filter((id) => data.notesIndex[id]).map((id) => {
                const n = data.notesIndex[id]
                return (
                  <li key={id}>
                    <a href={companyHref(id)}>
                      <span className="nl-top"><strong>{data.universe.companies[id].name}</strong> <span className="muted small">{id}・{KIND_LABEL[n.kind]}・{fmtDate(n.date)}</span></span>
                      <span>{n.headline}</span>
                    </a>
                    <StanceChip stance={n.stance} />
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}
    </>
  )
}
