import { Fragment, useEffect, useState } from 'react'
import type { AppData, DailyEntry, Group, MacroRow, Note, NoteEntry } from './types'
import { KIND_LABEL, addDays, companyHref, dir, fmtDate, fmtPct, fmtPrice, fmtTime, loadNote, marketCap, todayTW } from './lib'
import { DivergingBar, GroupTable, Pct, StanceChip, Star } from './ui'
import { Chart } from './chart'
import { avgChange, fmtLots, fmtYi, foreignValue, isWatched, markSeen } from './lib'
import { GlossaryList, Term, gloss } from './glossary'

// ───────────────────────── 總覽 ─────────────────────────
export function Home({ data }: { data: AppData }) {
  const { universe, quotes, macro } = data
  const [openIx, setOpenIx] = useState<string | null>(null)
  return (
    <>
      <section className="indices" aria-label="主要指數">
        {universe.indices.map((ix) => {
          const q = quotes.quotes[ix.id]
          if (!q) return null
          return (
            <button className={`index card ${openIx === ix.id ? 'on' : ''}`} key={ix.id} onClick={() => setOpenIx(openIx === ix.id ? null : ix.id)} aria-expanded={openIx === ix.id} title="點一下看走勢圖">
              <div className="muted small">{ix.name}</div>
              <div className="index-p num">{fmtPrice(q.p)}{ix.unit ?? ''}</div>
              <Pct v={q.pct} />
            </button>
          )
        })}
      </section>

      {openIx && (
        <section className="card">
          <header className="card-head"><h2>{universe.indices.find((i) => i.id === openIx)?.name} 走勢</h2><button className="chip link" onClick={() => setOpenIx(null)}>收合</button></header>
          <Chart id={openIx} market="IDX" />
        </section>
      )}

      <TodayBrief data={data} />
      <JumpBar />
      <DailyCard data={data} />
      <HeatTeaser data={data} />
      {macro && <MacroCard data={data} />}
      <FlowsCard data={data} />
      <EarningsCard data={data} />
      <Movers data={data} />
      <LatestNotes data={data} />
    </>
  )
}

/** 首頁最上面的白話摘要：全部由行情與行事曆資料照固定句型組出來（不經 AI，不會編造） */
function TodayBrief({ data }: { data: AppData }) {
  const { universe, quotes, macro, calendar } = data
  const q = quotes.quotes
  const move = (v: number | null | undefined) => (v == null ? '—' : v === 0 ? '持平' : <span className={v > 0 ? 'up' : 'down'}>{v > 0 ? '上漲' : '下跌'} {Math.abs(v).toFixed(2)}%</span>)
  const day = (t?: number) => (t ? fmtTime(t).slice(0, 5) : '')
  const tw = q['^TWII'], sp = q['^GSPC'], sox = q['^SOX']
  const cats = [...universe.twIndustries.map((g) => ({ g, page: 'tw' })), ...universe.semis.map((g) => ({ g, page: 'semi' }))]
    .map(({ g, page }) => ({ name: g.name, href: `#/${page}/${g.id}`, v: avgChange(g.members, q, 'pct') }))
    .filter((r): r is typeof r & { v: number } => r.v != null)
    .sort((a, b) => b.v - a.v)
  const today = todayTW()
  const nextEvent = macro?.nextWeek.filter((r) => r.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1))[0]
  const evs = Object.entries(calendar.earnings).filter(([id, e]) => e && e.date >= today && universe.companies[id]) as [string, { date: string }][]
  const nextDate = evs.map(([, e]) => e.date).sort()[0]
  const nextCos = evs.filter(([, e]) => e.date === nextDate).map(([id]) => universe.companies[id]).sort((a, b) => (b.mcap ?? 0) - (a.mcap ?? 0)).slice(0, 3)
  if (!tw || !sp) return null
  return (
    <section className="card brief" id="brief">
      <h2>🗞️ 一分鐘看懂現在的狀況</h2>
      <ul>
        <li>
          <strong>大盤：</strong>台股加權指數 {day(tw.t)} 收在 {fmtPrice(tw.p)} 點，{move(tw.pct)}；美股 S&P 500（{day(sp.t)}）{move(sp.pct)}{sox && <>，費城半導體指數{move(sox.pct)}</>}。
        </li>
        {cats.length > 3 && (
          <li>
            <strong>類別：</strong>台股當天最強的是 <a href={cats[0].href}>{cats[0].name}</a>（平均{move(cats[0].v)}），最弱的是 <a href={cats[cats.length - 1].href}>{cats[cats.length - 1].name}</a>（平均{move(cats[cats.length - 1].v)}）。
          </li>
        )}
        {(nextEvent || nextDate) && (
          <li>
            <strong>接下來：</strong>
            {nextEvent && <>{fmtDate(nextEvent.date)} {nextEvent.region === '其他' ? '' : nextEvent.region}{nextEvent.event}。</>}
            {nextDate && <>最近的財報是 {fmtDate(nextDate)} 的 {nextCos.map((c, i) => <Fragment key={c.id}>{i > 0 && '、'}<a href={companyHref(c.id)}>{c.name}</a></Fragment>)}。</>}
          </li>
        )}
      </ul>
    </section>
  )
}

/** 每日盤勢點評：預設顯示最新一則，上方一排日期可切回前幾天（台股傍晚、美股早上各一則） */
function DailyCard({ data }: { data: AppData }) {
  const entries = data.daily.entries
  const [pick, setPick] = useState(0)
  if (!entries.length) return null
  const e: DailyEntry = entries[Math.min(pick, entries.length - 1)]
  const mkt = (m: DailyEntry['market']) => (m === 'TW' ? '台股' : '美股')
  const toneClass = { 偏多: 'bull', 中性: 'neutral', 偏空: 'bear' }[e.tone]
  return (
    <section className="card daily" id="daily">
      <header className="card-head">
        <h2>📝 每日盤勢點評</h2>
        <span className="muted small">台股收盤後、美股收盤後各一則</span>
      </header>
      <div className="daily-tabs" role="tablist" aria-label="選擇哪一天的點評">
        {entries.slice(0, 8).map((x, i) => (
          <button key={x.market + x.session} role="tab" aria-selected={i === pick} className={`chip link ${i === pick ? 'on' : ''}`} onClick={() => setPick(i)}>
            {mkt(x.market)} {fmtDate(x.session)}
          </button>
        ))}
      </div>
      <h3 className="daily-headline">
        <span className={`tag region-${e.market === 'TW' ? 'tw' : 'us'}`}>{mkt(e.market)}</span>
        {e.headline}
      </h3>
      <p>
        <span className={`chip stance ${toneClass}`}>盤面氣氛：{e.tone}</span> {gloss(e.summary)}
      </p>
      <ul className="daily-points">
        {e.points.map((p, i) => (
          <li key={i}>
            <strong>{p.title}</strong>
            <div>{gloss(p.text)}</div>
            {p.ids.length > 0 && (
              <div className="chips">
                {p.ids.filter((id) => data.universe.companies[id]).map((id) => (
                  <a key={id} className="chip link" href={companyHref(id)}>
                    {data.universe.companies[id].name} <Pct v={data.quotes.quotes[id]?.pct ?? null} />
                  </a>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <h4>接下來看什麼</h4>
      <ul className="daily-watch">
        {e.watch.map((w, i) => <li key={i}>{gloss(w)}</li>)}
      </ul>
      <p className="muted small">{mkt(e.market)} {fmtDate(e.session)} 交易日的點評，{fmtDate(e.date)} 由 AI 輔助整理自公開資訊；只說明盤面與原因，不是投資建議。公司旁的漲跌是最新報價。</p>
      <Sources list={e.sources} />
    </section>
  )
}

/** 首頁的類別強弱摘要：近一週最強與最弱各五個類別 */
function HeatTeaser({ data }: { data: AppData }) {
  const { universe, quotes } = data
  const rows = [...universe.twIndustries.map((g) => ({ g, page: 'tw' })), ...universe.semis.map((g) => ({ g, page: 'semi' }))]
    .map(({ g, page }) => ({ id: g.id, name: g.name, href: `#/${page}/${g.id}`, v: avgChange(g.members, quotes.quotes, 'w1') }))
    .filter((r): r is typeof r & { v: number } => r.v != null)
    .sort((a, b) => b.v - a.v)
  if (rows.length < 10) return null
  const max = Math.max(...rows.map((r) => Math.abs(r.v)))
  const List = ({ title, list }: { title: string; list: typeof rows }) => (
    <div>
      <h4>{title}</h4>
      <ol className="rank-list">
        {list.map((r) => (
          <li key={r.id}><span className="rank-label"><a href={r.href}>{r.name}</a></span><DivergingBar v={r.v} max={max} /><Pct v={r.v} /></li>
        ))}
      </ol>
    </div>
  )
  return (
    <section className="card" id="heat-teaser">
      <header className="card-head">
        <h2>🔥 台股類別強弱（近一週）</h2>
        <a className="small" href="#/heat">看全部類別與美台對應 →</a>
      </header>
      <div className="grid2 flush">
        <List title="最強五個類別" list={rows.slice(0, 5)} />
        <List title="最弱五個類別" list={rows.slice(-5).reverse()} />
      </div>
    </section>
  )
}

/** 手機版首頁很長：摘要下方放一排可左右滑的快速跳轉（桌機隱藏）。站內是 hash 路由，不能用錨點連結，改用捲動 */
const JUMPS: [string, string][] = [['daily', '盤勢點評'], ['heat-teaser', '類別強弱'], ['macro', '總經週報'], ['flows', '外資與量能'], ['earnings', '財報'], ['movers', '今日漲跌'], ['latest', '最新說明']]
function JumpBar() {
  return (
    <nav className="jumpbar" aria-label="本頁快速跳轉">
      {JUMPS.map(([id, label]) => (
        <button key={id} className="chip link" onClick={() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>{label}</button>
      ))}
    </nav>
  )
}

function MacroCard({ data }: { data: AppData }) {
  const m = data.macro!
  const regimeClass = { 風險偏好: 'bull', 轉折觀察: 'neutral', 風險趨避: 'bear' }[m.regime.label]
  return (
    <section className="card" id="macro">
      <header className="card-head">
        <h2>🌐 總經週報</h2>
        <span className="muted small">更新於 {fmtDate(m.date)}</span>
      </header>
      <p>
        <span className={`chip stance ${regimeClass}`}>市場氣氛：{m.regime.label}</span> {gloss(m.regime.text)}
      </p>
      <p><strong>利率與 Fed：</strong>{gloss(m.fed)}</p>

      <h3>上週數據：實際 vs 預期</h3>
      <div className="table-wrap">
        <table className="macro">
          <thead>
            <tr><th>日期</th><th>事件</th><th className="r">實際</th><th className="r">預期</th><th className="r">前值</th><th>解讀</th></tr>
          </thead>
          <tbody>
            {m.lastWeek.map((r, i) => (
              <tr key={i}>
                <td className="nowrap m-date">{fmtDate(r.date)}</td>
                <td className="m-event"><RegionTag r={r} />{r.event}</td>
                <td className="r num m-fig" data-label="實際"><strong>{r.actual ?? '—'}</strong></td>
                <td className="r num m-fig" data-label="預期">{r.expected ?? '—'}</td>
                <td className="r num m-fig" data-label="前值">{r.prior ?? '—'}</td>
                <td className="small m-read">{gloss(r.read ?? '')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>本週行事曆</h3>
      <ul className="agenda">
        {m.nextWeek.map((r, i) => (
          <li key={i}>
            <span className="agenda-date">{fmtDate(r.date)}</span>
            <div>
              <div><RegionTag r={r} /><strong>{r.event}</strong>{r.expected ? <span className="muted small">　預期 {r.expected}</span> : null}</div>
              <div className="small muted">{gloss(r.why ?? '')}</div>
            </div>
          </li>
        ))}
      </ul>
      <Sources list={m.sources} />
    </section>
  )
}
const RegionTag = ({ r }: { r: MacroRow }) => <span className={`tag region-${r.region === '美國' ? 'us' : r.region === '台灣' ? 'tw' : 'x'}`}>{r.region}</span>

/** 首頁：外資與量能。金額是「買賣超股數 × 最新股價」的估計值 */
function FlowsCard({ data }: { data: AppData }) {
  const { flows, universe, quotes } = data
  const last = flows.dates.at(-1)
  if (!last) return null
  const m = flows.market[last]
  const rows = Object.keys(flows.items)
    .filter((id) => universe.companies[id] && !universe.companies[id].etf)
    .map((id) => ({ c: universe.companies[id], v: foreignValue(id, data, 1) }))
    .filter((r): r is typeof r & { v: number } => r.v != null && r.v !== 0)
    .sort((a, b) => b.v - a.v)
  const hot = Object.values(universe.companies)
    .filter((c) => !c.etf && quotes.quotes[c.id]?.vr != null)
    .map((c) => ({ c, vr: quotes.quotes[c.id].vr!, pct: quotes.quotes[c.id].pct }))
    .sort((a, b) => b.vr - a.vr)
  const List = ({ title, list }: { title: string; list: typeof rows }) => (
    <div>
      <h4>{title}</h4>
      <ol className="movers">
        {list.map(({ c, v }) => (
          <li key={c.id}><a href={companyHref(c.id)}>{c.name} <span className="muted small">{c.id}</span></a><span className={`num ${v > 0 ? 'up' : 'down'}`}>{fmtYi(v)}</span></li>
        ))}
      </ol>
    </div>
  )
  const Hot = ({ title, market }: { title: string; market: 'TW' | 'US' }) => (
    <div>
      <h4>{title}</h4>
      <ol className="movers">
        {hot.filter((r) => r.c.market === market).slice(0, 5).map(({ c, vr, pct }) => (
          <li key={c.id}><a href={companyHref(c.id)}>{c.name} <span className="muted small">{c.id}</span></a><span className="num">{vr.toFixed(1)} 倍　<Pct v={pct} /></span></li>
        ))}
      </ol>
    </div>
  )
  return (
    <section className="card" id="flows">
      <header className="card-head">
        <h2>🏦 外資動向與量能</h2>
        <span className="muted small">法人資料：證交所、櫃買中心（{fmtDate(last)}）・只統計本站榜單內的公司</span>
      </header>
      {m && (
        <p>
          <strong>上市<Term name="三大法人" />當天合計{m.total >= 0 ? '買超' : '賣超'} <span className={m.total >= 0 ? 'up' : 'down'}>{fmtYi(Math.abs(m.total)).replace('+', '')}</span>元：</strong>
          <Term name="外資" /> <span className={`num ${m.f >= 0 ? 'up' : 'down'}`}>{fmtYi(m.f)}</span>、<Term name="投信" /> <span className={`num ${m.t >= 0 ? 'up' : 'down'}`}>{fmtYi(m.t)}</span>、<Term name="自營商" /> <span className={`num ${m.d >= 0 ? 'up' : 'down'}`}>{fmtYi(m.d)}</span>。
        </p>
      )}
      <div className="grid4">
        <List title="外資買超前五（估計金額）" list={rows.slice(0, 5)} />
        <List title="外資賣超前五（估計金額）" list={rows.slice(-5).reverse()} />
        <Hot title="台股量能放大前五（量比）" market="TW" />
        <Hot title="美股量能放大前五（量比）" market="US" />
      </div>
      <p className="small muted">估計金額＝<Term name="買賣超" />股數 × 最新股價。<Term name="量比" />＝當天成交量 ÷ 前 20 日平均量。法人買超或爆量都不代表股價之後會漲。</p>
    </section>
  )
}

function EarningsCard({ data }: { data: AppData }) {
  const today = todayTW()
  const until = addDays(today, 35)
  const byDate = new Map<string, string[]>()
  for (const [id, ev] of Object.entries(data.calendar.earnings)) {
    if (!ev || ev.date < addDays(today, -3) || ev.date > until || !data.universe.companies[id]) continue
    byDate.set(ev.date, [...(byDate.get(ev.date) ?? []), id])
  }
  const dates = [...byDate.keys()].sort()
  if (!dates.length) return null
  return (
    <section className="card" id="earnings">
      <header className="card-head">
        <h2>📅 近期財報</h2>
        <span className="muted small">未來五週・日期來自 Yahoo 財經，可能為預估，以公司公告為準</span>
      </header>
      <ul className="agenda">
        {dates.map((d) => (
          <li key={d} className={d < today ? 'past' : ''}>
            <span className="agenda-date">{fmtDate(d)}{d < today ? ' 已公布' : ''}</span>
            <div className="chips">
              {byDate.get(d)!.map((id) => (
                <a className="chip link" key={id} href={companyHref(id)}>{data.universe.companies[id].name}</a>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Movers({ data }: { data: AppData }) {
  const rank = (market: 'TW' | 'US') => {
    const rows = Object.values(data.universe.companies)
      .filter((c) => c.market === market && data.quotes.quotes[c.id]?.pct != null)
      .map((c) => ({ c, pct: data.quotes.quotes[c.id].pct! }))
      .sort((a, b) => b.pct - a.pct)
    return { up: rows.slice(0, 5), down: rows.slice(-5).reverse() }
  }
  const List = ({ title, rows }: { title: string; rows: { c: AppData['universe']['companies'][string]; pct: number }[] }) => (
    <div>
      <h4>{title}</h4>
      <ol className="movers">
        {rows.map(({ c, pct }) => (
          <li key={c.id}>
            <a href={companyHref(c.id)}>{c.name} <span className="muted small">{c.id}</span></a>
            <Pct v={pct} />
          </li>
        ))}
      </ol>
    </div>
  )
  const tw = rank('TW')
  const us = rank('US')
  return (
    <section className="card" id="movers">
      <header className="card-head">
        <h2>📈 榜單內今日漲跌</h2>
        <span className="muted small">只統計本站榜單收錄的公司</span>
      </header>
      <div className="grid4">
        <List title="台股漲幅前五" rows={tw.up} />
        <List title="台股跌幅前五" rows={tw.down} />
        <List title="美股漲幅前五" rows={us.up} />
        <List title="美股跌幅前五" rows={us.down} />
      </div>
    </section>
  )
}

function LatestNotes({ data }: { data: AppData }) {
  // 財報前後的說明優先，其次依日期新到舊、市值大到小
  const rows = Object.entries(data.notesIndex)
    .filter(([id]) => data.universe.companies[id])
    .sort(([ia, a], [ib, b]) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : Number(b.kind !== 'regular') - Number(a.kind !== 'regular') || (data.universe.companies[ib].mcap ?? 0) - (data.universe.companies[ia].mcap ?? 0)))
    .slice(0, 10)
  if (!rows.length) return null
  return (
    <section className="card" id="latest">
      <header className="card-head">
        <h2>📝 最新公司說明</h2>
        <span className="muted small">共 {Object.keys(data.notesIndex).length} 家・財報前後會更新</span>
      </header>
      <ul className="notes-list">
        {rows.map(([id, n]) => (
          <li key={id}>
            <a href={companyHref(id)}>
              <span className="nl-top"><strong>{data.universe.companies[id].name}</strong> <span className="muted small">{id}・{KIND_LABEL[n.kind]}・{fmtDate(n.date)}</span></span>
              <span>{n.headline}</span>
            </a>
            <StanceChip stance={n.stance} />
          </li>
        ))}
      </ul>
    </section>
  )
}

// ───────────────────────── 榜單頁 ─────────────────────────
export function ListPage({ data, title, intro, groups }: { data: AppData; title: string; intro: string; groups: Group[] }) {
  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
        <p className="muted">{intro}</p>
        <nav className="chips jump" aria-label="快速跳到">
          {groups.map((g) => (
            <button className="chip link" key={g.id} onClick={() => document.getElementById(g.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{g.name}</button>
          ))}
        </nav>
      </div>
      {groups.map((g) => <GroupTable key={g.id} group={g} data={data} />)}
    </>
  )
}

// ───────────────────────── 公司頁 ─────────────────────────
export function CompanyPage({ data, id }: { data: AppData; id: string }) {
  const c = data.universe.companies[id]
  const [note, setNote] = useState<Note | null | 'loading'>('loading')
  useEffect(() => {
    let alive = true
    setNote('loading')
    if (c) loadNote(id).then((n) => alive && setNote(n))
    return () => { alive = false }
  }, [id, c])

  // 看過這家的公司頁＝這則說明已讀（追蹤清單的「有新說明」提示用）
  const noteDate = data.notesIndex[id]?.date
  useEffect(() => {
    if (noteDate && isWatched(id)) markSeen({ [id]: noteDate })
  }, [id, noteDate])

  if (!c) return <section className="card"><h1>找不到這家公司</h1><p>代號「{id}」不在本站榜單內。<a href="#/">回總覽</a></p></section>
  const q = data.quotes.quotes[id]
  const ev = data.calendar.earnings[id]
  const rev = data.revenue[id]
  const allGroups = [...data.universe.twIndustries, ...data.universe.semis, ...data.universe.us, ...data.universe.etfs]
  const groups = allGroups.filter((g) => c.groups.includes(g.id))
  const pos52 = q?.hi52 && q.lo52 != null && q.hi52 > q.lo52 ? Math.min(100, Math.max(0, ((q.p - q.lo52) / (q.hi52 - q.lo52)) * 100)) : null
  const yahooUrl = `https://tw.stock.yahoo.com/quote/${encodeURIComponent(c.yahoo)}`

  return (
    <>
      <section className="card company">
        <div className="co-head">
          <div>
            <h1><Star id={id} name={c.name} /> {c.name} <span className="muted code">{id}</span></h1>
            <div className="muted small">
              {c.etf ? `${c.market === 'TW' ? '台股' : '美股'} ETF（追蹤一籃子股票的基金）` : c.market === 'TW' ? `台股${c.board === 'O' ? '上櫃' : '上市'}・${c.industry}` : `美股・${c.nameEn ?? ''}`}
            </div>
            <div className="chips">
              {groups.map((g) => {
                const page = g.id.startsWith('tw-') || g.id === 'etf-tw' ? 'tw' : g.id.startsWith('semi-') ? 'semi' : 'us'
                return <a className="chip link" key={g.id} href={`#/${page}/${g.id}`}>{g.name}{c.etf ? '' : ` 第 ${g.members.indexOf(id) + 1} 名`}</a>
              })}
              {data.universe.themes.filter((t) => t.us.includes(id) || t.tw.includes(id)).map((t) => <a className="chip link" key={t.id} href="#/heat/themes">主題：{t.name}</a>)}
            </div>
          </div>
          {q && (
            <div className="co-price">
              <div className={`big num ${dir(q.pct)}`}>{fmtPrice(q.p)}</div>
              <div className={`num ${dir(q.pct)}`}>{q.chg != null ? `${q.chg > 0 ? '+' : ''}${q.chg}` : ''}　{fmtPct(q.pct)}</div>
              <div className="muted small">{q.cur}・報價時間 {fmtTime(q.t)}</div>
            </div>
          )}
        </div>
        {q && (
          <div className="stats">
            <div><span className="muted small">近一週</span><Pct v={q.w1} /></div>
            <div><span className="muted small">近一月</span><Pct v={q.m1} /></div>
            {!c.etf && <div><span className="muted small">市值</span><span className="num">{marketCap(c, q)}</span></div>}
            {!c.etf && <div><span className="muted small">下次財報</span><span>{ev ? `${fmtDate(ev.date)}${ev.estimated ? '（預估）' : ''}` : '尚未公告'}</span></div>}
            {pos52 != null && (
              <div className="stat-wide">
                <span className="muted small">52 週區間　{fmtPrice(q.lo52)} – {fmtPrice(q.hi52)}</span>
                <div className="range" role="img" aria-label={`目前位於 52 週區間的 ${Math.round(pos52)}%`}><i style={{ left: `${pos52}%` }} /></div>
              </div>
            )}
          </div>
        )}
        <p className="small muted">
          更多即時資訊：<a href={yahooUrl} target="_blank" rel="noopener noreferrer">Yahoo 股市</a>
          {c.market === 'TW' && <>・<a href={`https://mops.twse.com.tw/mops/#/web/home`} target="_blank" rel="noopener noreferrer">公開資訊觀測站</a></>}
        </p>
      </section>

      <section className="card" id="chart">
        <header className="card-head"><h2>📈 K 線與技術指標</h2><span className="muted small">近一年日線・滑鼠移到圖上（手機用手指按住）看每日數字</span></header>
        <Chart id={id} market={c.market} />
      </section>

      {note === 'loading' ? (
        <section className="card"><p className="muted">載入公司說明中…</p></section>
      ) : note ? (
        <NoteCards note={note} />
      ) : c.etf ? null : (
        <section className="card"><h2>📝 公司說明</h2><p className="muted">這家公司的說明還在撰寫排程中，請過幾天再來看看。</p></section>
      )}

      <VolumeFlowCard data={data} id={id} />
      <FundamentalsCard data={data} id={id} />
      {rev && rev.length > 0 && <RevenueCard rows={rev} />}
    </>
  )
}

function NoteCards({ note }: { note: Note }) {
  const [latest, ...older] = note.entries
  return (
    <>
      <section className="card note">
        <header className="card-head">
          <h2>📝 {KIND_LABEL[latest.kind]}</h2>
          <span className="muted small">撰寫於 {fmtDate(latest.date)}・AI 輔助整理</span>
        </header>
        <NoteBody e={latest} />
      </section>
      {older.length > 0 && (
        <section className="card">
          <h2>過去的說明</h2>
          {older.map((e) => (
            <details key={e.date + e.kind}>
              <summary>{fmtDate(e.date)}・{KIND_LABEL[e.kind]}・{e.headline}</summary>
              <NoteBody e={e} />
            </details>
          ))}
        </section>
      )}
    </>
  )
}

function NoteBody({ e }: { e: NoteEntry }) {
  return (
    <div className="note-body">
      <p className="headline">{e.headline}</p>
      <p><StanceChip stance={e.stance} /> {gloss(e.stanceReason)}</p>
      <h3>這家公司在做什麼</h3>
      <p>{gloss(e.business)}</p>
      <h3>最近的財報與近況</h3>
      <p>{gloss(e.latest)}</p>
      <div className="grid2">
        <div className="pane bull">
          <h3>多方論點</h3>
          <ul>{e.bull.map((s, i) => <li key={i}>{gloss(s)}</li>)}</ul>
        </div>
        <div className="pane bear">
          <h3>空方風險</h3>
          <ul>{e.bear.map((s, i) => <li key={i}>{gloss(s)}</li>)}</ul>
        </div>
      </div>
      <h3>接下來觀察</h3>
      <ul>{e.watch.map((s, i) => <li key={i}>{gloss(s)}</li>)}</ul>
      <Sources list={e.sources} />
    </div>
  )
}

function Sources({ list }: { list: { title: string; url: string }[] }) {
  return (
    <details className="sources">
      <summary>資料來源（{list.length}）</summary>
      <ul>
        {list.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.title}</a></li>)}
      </ul>
    </details>
  )
}

/** 公司頁：量能（台美股都有）＋三大法人逐日買賣超（僅台股） */
function VolumeFlowCard({ data, id }: { data: AppData; id: string }) {
  const c = data.universe.companies[id]
  const q = data.quotes.quotes[id]
  const it = data.flows.items[id]
  const dates = data.flows.dates
  if (!q || (q.vol == null && !it)) return null
  const tw = c.market === 'TW'
  const volText = q.vol == null ? '—' : tw ? `${Math.round(q.vol / 1000).toLocaleString('en-US')} 張` : q.vol >= 1e6 ? `${(q.vol / 1e6).toFixed(1)} 百萬股` : `${q.vol.toLocaleString('en-US')} 股`
  const sum = (a: number[], n: number) => a.slice(-n).reduce((x, y) => x + y, 0)
  const show = it ? dates.map((d, i) => ({ d, f: it.f[i], t: it.t[i], dl: it.d[i] })).slice(-10).reverse() : []
  const max = Math.max(...show.map((r) => Math.abs(r.f)), 1)
  const Lots = ({ v }: { v: number }) => <span className={`num ${v > 0 ? 'up' : v < 0 ? 'down' : 'flat'}`}>{fmtLots(v)}</span>
  return (
    <section className="card" id="volflow">
      <header className="card-head">
        <h2>🏦 量能{it ? '與三大法人' : ''}</h2>
        <span className="muted small">{it ? `法人資料：${c.board === 'O' ? '櫃買中心' : '證交所'}・單位：張（1 張＝1,000 股）` : '成交量來源：Yahoo 財經'}</span>
      </header>
      <div className="stats flat">
        <div><span className="muted small">最新成交量</span><span className="num stat-v">{volText}</span></div>
        <div><span className="muted small"><Term name="量比" /></span><span className={`num stat-v ${q.vr != null && q.vr >= 2 ? 'hot' : ''}`}>{q.vr == null ? '—' : `${q.vr.toFixed(1)} 倍`}</span><span className="muted small">{q.vr == null ? '' : q.vr >= 2 ? '明顯比平常熱絡' : q.vr >= 1.2 ? '比平常多' : q.vr <= 0.7 ? '比平常清淡' : '和平常差不多'}</span></div>
        {it && <div><span className="muted small"><Term name="外資" />近 {Math.min(5, dates.length)} 日合計</span><span className="stat-v"><Lots v={sum(it.f, 5)} /> 張</span><span className="muted small">約 {fmtYi(foreignValue(id, data, 5))}元</span></div>}
        {it && <div><span className="muted small"><Term name="投信" />近 {Math.min(5, dates.length)} 日合計</span><span className="stat-v"><Lots v={sum(it.t, 5)} /> 張</span></div>}
      </div>
      {it && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>日期</th><th className="r"><Term name="外資" /></th><th className="hide-s" /><th className="r"><Term name="投信" /></th><th className="r hide-s"><Term name="自營商" /></th><th className="r">合計</th></tr></thead>
            <tbody>
              {show.map((r) => (
                <tr key={r.d}>
                  <td className="nowrap">{fmtDate(r.d)}</td>
                  <td className="r"><Lots v={r.f} /></td>
                  <td className="hide-s"><DivergingBar v={r.f} max={max} /></td>
                  <td className="r"><Lots v={r.t} /></td>
                  <td className="r hide-s"><Lots v={r.dl} /></td>
                  <td className="r"><strong><Lots v={r.f + r.t + r.dl} /></strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {it && dates.length < 10 && <p className="small muted">本站自 2026 年 12 月起逐日累積，之後會顯示最近 10 個交易日。</p>}
      <p className="small muted">{it ? '正數是買超、負數是賣超。' : ''}法人買賣與成交量只是已發生的事實，不能用來預測股價。</p>
    </section>
  )
}

function FundamentalsCard({ data, id }: { data: AppData; id: string }) {
  const f = data.fundamentals.items[id]
  const c = data.universe.companies[id]
  if (!f) return null
  const cur = c.market === 'TW' ? '元' : '美元'
  const n = (v: number | null, suffix = '') => (v == null ? '—' : `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${suffix}`)
  const Stat = ({ term, label, value, hint }: { term: string; label?: string; value: string; hint?: string }) => (
    <div><span className="muted small"><Term name={term}>{label ?? term}</Term></span><span className="num stat-v">{value}</span>{hint && <span className="muted small">{hint}</span>}</div>
  )
  const maxEps = Math.max(...f.quarters.map((x) => Math.abs(x.eps)), 0.01)
  return (
    <section className="card" id="fundamentals">
      <header className="card-head">
        <h2>📊 基本數字</h2>
        <span className="muted small">{f.official ? `本益比、殖利率、股價淨值比：證交所／櫃買中心${data.fundamentals.officialDate ? `（${fmtDate(data.fundamentals.officialDate)}）` : ''}；其餘：Yahoo 財經` : '來源：Yahoo 財經'}・點名詞看解釋</span>
      </header>
      <div className="stats flat">
        <Stat term="本益比" value={f.pe == null ? (f.epsTtm != null && f.epsTtm < 0 ? '虧損中' : '—') : n(f.pe, ' 倍')} />
        <Stat term="殖利率" value={n(f.yield, '%')} />
        {!c.etf && <Stat term="股價淨值比" value={n(f.pb, ' 倍')} />}
        {!c.etf && <Stat term="EPS" label="近四季 EPS 合計" value={n(f.epsTtm, ` ${cur}`)} />}
        {f.divRate != null && <Stat term="除息" label="一年配息（每股）" value={n(f.divRate, ` ${cur}`)} hint={f.exDiv ? `除息日 ${f.exDiv}` : undefined} />}
      </div>
      {f.quarters.length > 0 && (
        <>
          <h3>近四季每股盈餘（<Term name="EPS" />）</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>季別</th><th className="r">實際</th><th className="hide-s" /><th className="r">市場預估</th><th className="r">與預估相比</th></tr></thead>
              <tbody>
                {[...f.quarters].reverse().map((x) => {
                  const diff = x.est ? ((x.eps - x.est) / Math.abs(x.est)) * 100 : null
                  return (
                    <tr key={x.q}>
                      <td>{x.q.slice(2)} 年第 {x.q[0]} 季{x.end && c.market === 'US' ? <span className="muted small">（至 {x.end}）</span> : null}</td>
                      <td className="r num"><strong>{x.eps.toFixed(2)}</strong></td>
                      <td className="hide-s"><div className="bar"><i style={{ width: `${(Math.abs(x.eps) / maxEps) * 100}%`, opacity: x.eps < 0 ? 0.35 : 0.75 }} /></div></td>
                      <td className="r num">{x.est == null ? '—' : x.est.toFixed(2)}</td>
                      <td className="r">{diff == null ? '—' : <span className={`num ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat'}`}>{diff > 0 ? '優於' : diff < 0 ? '低於' : '符合'} {Math.abs(diff).toFixed(1)}%</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="small muted">本益比與殖利率會隨股價每天變動；數字高低沒有絕對好壞，要和同產業其他公司與公司自己的歷史水準比較。</p>
    </section>
  )
}

function RevenueCard({ rows }: { rows: AppData['revenue'][string] }) {
  const max = Math.max(...rows.map((r) => r.rev ?? 0)) || 1
  return (
    <section className="card">
      <header className="card-head">
        <h2>💰 每月營收</h2>
        <span className="muted small">證交所／櫃買中心公告・單位：億元</span>
      </header>
      <div className="table-wrap">
        <table>
          <thead><tr><th>月份</th><th className="r">營收</th><th className="hide-s" /><th className="r">月增</th><th className="r">年增</th><th className="r hide-s">累計年增</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.ym}>
                <td>{r.ym}</td>
                <td className="r num">{r.rev == null ? '—' : (r.rev / 1e5).toLocaleString('en-US', { maximumFractionDigits: r.rev < 1e6 ? 2 : 1 })}</td>
                <td className="hide-s"><div className="bar"><i style={{ width: `${((r.rev ?? 0) / max) * 100}%` }} /></div></td>
                <td className="r"><Pct v={r.mom} /></td>
                <td className="r"><Pct v={r.yoy} /></td>
                <td className="r hide-s"><Pct v={r.cumYoy} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length < 3 && <p className="small muted">本站自 2026 年 12 月起逐月累積，之後會顯示最近 13 個月。</p>}
    </section>
  )
}

// ───────────────────────── 關於與免責 ─────────────────────────
export function About({ data }: { data: AppData }) {
  return (
    <section className="card prose">
      <h1>關於本站與免責聲明</h1>
      <h2>這個網站在做什麼</h2>
      <p>「股市觀測站」把散落各處的公開資訊整理成一頁：台股各產業市值前五大、半導體各環節前十大、美股主要類別的龍頭公司，加上每週總經重點與公司說明，讓沒時間每天看盤的人也能快速掌握狀況。</p>

      <h2>免責聲明</h2>
      <ul>
        <li><strong>本站不是投資顧問，所有內容都不構成投資建議、推薦或買賣邀約。</strong>本站未經營證券投資顧問業務，也不提供個別的投資諮詢。</li>
        <li>公司說明、每日盤勢點評與總經週報由 <strong>AI 輔助撰寫</strong>，整理自公開資料。雖有自動檢查與來源連結，仍可能有錯誤、遺漏或過時之處，重要數字請以公司公告、公開資訊觀測站與交易所為準。</li>
        <li>「觀點傾向（偏多／中性／偏空）」是對公司基本面與產業趨勢的整體看法，<strong>不是買賣訊號</strong>，也不預測股價。</li>
        <li>行情為 <strong>延遲報價</strong>，每個交易日更新數次，不是即時價格；財報日期可能為預估。</li>
        <li>榜單依市值排序，只代表公司規模，不代表投資價值。</li>
        <li>技術指標與類別強弱只是<strong>描述過去的價格走勢</strong>，不能預測未來，也不是買賣訊號。</li>
        <li>投資一定有風險，過去績效不代表未來表現。任何依本站內容所做的決定，後果由使用者自行承擔，本站作者不負任何責任。</li>
        <li>本站作者可能持有或交易本站提及的有價證券。</li>
      </ul>

      <h2>資料來源與更新頻率</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>內容</th><th>來源</th><th>更新頻率</th></tr></thead>
          <tbody>
            <tr><td>行情（股價、漲跌、走勢）</td><td>Yahoo 財經</td><td>交易日每天約 8 次（台股盤中 4 次、美股盤中 4 次）</td></tr>
            <tr><td>台股產業分類、股本、月營收</td><td>臺灣證券交易所、櫃買中心開放資料</td><td>每日</td></tr>
            <tr><td>半導體各環節分類</td><td>本站整理（公司代號與官方名單逐一比對）</td><td>不定期</td></tr>
            <tr><td>K 線與技術指標</td><td>Yahoo 財經日線；均線、布林通道、KD、RSI、MACD 由本站依公開公式計算</td><td>同行情</td></tr>
            <tr><td>三大法人買賣超（台股）</td><td>臺灣證券交易所、櫃買中心每日公布資料；金額為「股數 × 最新股價」的估計</td><td>每個交易日收盤後</td></tr>
            <tr><td>成交量、量比</td><td>Yahoo 財經；量比由本站計算（當天量 ÷ 前 20 日均量）</td><td>同行情</td></tr>
            <tr><td>類別強弱、美台對應主題</td><td>榜單成員漲跌幅的等權平均；美股類股採對應 ETF；主題成員為本站整理</td><td>同行情</td></tr>
            <tr><td>財報日期、近四季 EPS、配息</td><td>Yahoo 財經</td><td>每日</td></tr>
            <tr><td>台股本益比、殖利率、股價淨值比</td><td>臺灣證券交易所、櫃買中心開放資料</td><td>每日</td></tr>
            <tr><td>公司說明</td><td>AI 依公司公告、財報與新聞整理，附來源連結</td><td>財報前後各一次；平時約每月輪到一次</td></tr>
            <tr><td>總經週報</td><td>AI 依官方統計與財經行事曆整理，附來源連結</td><td>每週</td></tr>
          </tbody>
        </table>
      </div>
      <p className="small muted">
        目前資料時間：行情 {fmtTime(data.quotes.generatedAt)}、榜單 {fmtTime(data.universe.generatedAt)}（台灣時間）。本站顏色採台股慣例：<span className="up">紅色＝上漲</span>、<span className="down">綠色＝下跌</span>。
      </p>

      <h2 id="glossary">名詞小辭典</h2>
      <p className="muted small">文章裡有虛線底線的名詞都可以點，會在畫面下方跳出解釋。</p>
      <GlossaryList />

      <h2>隱私</h2>
      <p>本站不需註冊、不使用 cookie 追蹤，只有匿名的瀏覽次數統計（GoatCounter）。「我的追蹤」清單只存在你自己裝置的瀏覽器裡，不會上傳到任何地方。</p>
    </section>
  )
}
