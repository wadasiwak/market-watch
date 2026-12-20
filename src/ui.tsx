// 共用小元件：漲跌數字、走勢小圖、傾向標籤、公司榜單表格
import type { AppData, Group, Stance } from './types'
import { companyHref, dir, fmtPct, fmtPrice, marketCap } from './lib'

export function Pct({ v }: { v: number | null | undefined }) {
  return <span className={`num ${dir(v)}`}>{fmtPct(v)}</span>
}

export function Spark({ data, w = 96, h = 28 }: { data: number[]; w?: number; h?: number }) {
  if (!data || data.length < 2) return <span className="muted">—</span>
  const min = Math.min(...data)
  const max = Math.max(...data)
  const span = max - min || 1
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * (w - 2) + 1).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(' ')
  const trend = dir(data[data.length - 1] - data[0])
  return (
    <svg className={`spark ${trend}`} width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`近 30 個交易日走勢${trend === 'up' ? '上漲' : trend === 'down' ? '下跌' : '持平'}`}>
      <polyline points={pts} fill="none" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

const STANCE_CLASS: Record<Stance, string> = { 偏多: 'bull', 中性: 'neutral', 偏空: 'bear' }
export function StanceChip({ stance }: { stance: Stance }) {
  return <span className={`chip stance ${STANCE_CLASS[stance]}`}>觀點{stance}</span>
}

export function GroupTable({ group, data }: { group: Group; data: AppData }) {
  const { universe, quotes, notesIndex } = data
  return (
    <section className="card group" id={group.id}>
      <header className="group-head">
        <h3>{group.name}</h3>
        <span className="muted small">
          {group.desc ? `${group.desc}・` : ''}
          {group.total > group.members.length ? `${group.total} 家中市值前 ${group.members.length}` : `共 ${group.members.length} 家`}
        </span>
      </header>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="rank">#</th>
              <th>公司</th>
              <th className="r">股價</th>
              <th className="r">今日</th>
              <th className="r hide-s">近一週</th>
              <th className="r hide-s">近一月</th>
              <th className="r hide-m">市值</th>
              <th className="hide-m">近 30 日</th>
              <th className="hide-s">觀點傾向</th>
            </tr>
          </thead>
          <tbody>
            {group.members.map((id, i) => {
              const c = universe.companies[id]
              const q = quotes.quotes[id]
              const n = notesIndex[id]
              return (
                <tr key={id}>
                  <td className="rank muted">{i + 1}</td>
                  <td>
                    <a className="co" href={companyHref(id)}>
                      <strong>{c.name}</strong>
                      <span className="muted small code">{id}</span>
                    </a>
                  </td>
                  <td className="r num">{fmtPrice(q?.p)}</td>
                  <td className="r"><Pct v={q?.pct} /></td>
                  <td className="r hide-s"><Pct v={q?.w1} /></td>
                  <td className="r hide-s"><Pct v={q?.m1} /></td>
                  <td className="r hide-m num">{marketCap(c, q)}</td>
                  <td className="hide-m">{q ? <Spark data={q.spark} /> : '—'}</td>
                  <td className="hide-s">{n ? <StanceChip stance={n.stance} /> : <span className="muted small">撰寫中</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function Disclaimer({ short = false }: { short?: boolean }) {
  return (
    <p className="disclaimer">
      ⚠️ 本站內容為公開資訊整理與 AI 輔助撰寫，<strong>僅供參考，不構成任何投資建議或買賣邀約</strong>。
      {short ? '投資有風險，請自行判斷並自負盈虧。' : '「觀點傾向」是對基本面的整體看法，不是操作建議。行情為延遲報價，數字可能有誤或過時；投資有風險，請自行查證、獨立判斷並自負盈虧。'}{' '}
      <a href="#/about">完整免責聲明</a>
    </p>
  )
}
