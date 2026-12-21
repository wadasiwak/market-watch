import { useEffect, useMemo, useState } from 'react'
import type { AppData } from './types'
import { companyHref, fmtTime, loadAll, toggleFont, unseenIds, useBigFont, useRoute, useSeen, useWatch } from './lib'
import { TermSheet } from './glossary'
import { About, CompanyPage, Home, ListPage } from './pages'
import { HeatPage, WatchPage } from './pages2'
import { Disclaimer } from './ui'

const NAV = [
  ['', '總覽'],
  ['heat', '類別強弱'],
  ['tw', '台股產業'],
  ['semi', '半導體'],
  ['us', '美股'],
  ['watch', '我的追蹤'],
  ['about', '關於與免責'],
] as const
const ACK_KEY = 'mw-disclaimer-v1'

export default function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const route = useRoute()
  const [page, sub] = route
  const big = useBigFont()
  const watch = useWatch()
  const seen = useSeen()
  const fresh = data ? unseenIds(watch, seen, data.notesIndex).length : 0
  // 手機版：選單收在右上角的按鈕裡，換頁後自動收合（桌機版 CSS 會讓選單永遠攤開）
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => setMenuOpen(false), [page, sub])
  const pageLabel = page === 'c' ? '公司' : (NAV.find(([id]) => id === (page ?? ''))?.[1] ?? '')

  useEffect(() => {
    loadAll().then(setData, (e) => setError(String(e.message ?? e)))
    // 開著分頁的人每 10 分鐘自動拿新行情
    const timer = setInterval(() => loadAll().then(setData, () => {}), 10 * 60e3)
    return () => clearInterval(timer)
  }, [])

  // 換頁回頂端；#/tw/<groupId> 捲到該榜單
  useEffect(() => {
    if (!data) return
    const el = sub && page !== 'c' && page !== 'watch' ? document.getElementById(sub) : null
    if (el) el.scrollIntoView({ block: 'start' })
    else window.scrollTo(0, 0)
  }, [page, sub, data])

  return (
    <>
      <header className="top">
        <div className="top-in">
          <a className="brand" href="#/">📊 股市觀測站</a>
          <span className="here muted small">{pageLabel}</span>
          <button className="menu-btn" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-controls="menu" aria-label={menuOpen ? '收合選單' : '打開選單'}>
            {menuOpen ? '✕ 收合' : '☰ 選單'}
            {!menuOpen && fresh > 0 && <span className="badge">{fresh}</span>}
          </button>
          <div className={`menu ${menuOpen ? 'open' : ''}`} id="menu">
          {data && <Search data={data} />}
          <nav aria-label="主選單">
            {NAV.map(([id, label]) => (
              <a key={id} href={`#/${id}`} className={(page ?? '') === id ? 'on' : ''}>
                {label}
                {id === 'watch' && fresh > 0 && <span className="badge" aria-label={`${fresh} 家有新說明`}>{fresh}</span>}
              </a>
            ))}
          </nav>
          <button className="font-btn" onClick={toggleFont} aria-pressed={big} title="切換字體大小">{big ? '標準字' : '大字'}</button>
          </div>
        </div>
        {menuOpen && <button className="menu-backdrop" aria-label="收合選單" onClick={() => setMenuOpen(false)} />}
      </header>
      <main>
        {error ? (
          <section className="card"><h1>資料載入失敗</h1><p>{error}</p><p>請稍後重新整理。</p></section>
        ) : !data ? (
          <p className="muted loading">載入中…</p>
        ) : (
          <>
            <div className="status small muted">
              行情更新：{fmtTime(data.quotes.generatedAt)}（台灣時間，延遲報價）・<span className="up">紅漲</span><span className="down">綠跌</span>
            </div>
            {page === 'tw' ? (
              <ListPage data={data} title="台股各產業市值前五大" intro="依證交所／櫃買中心的官方產業分類，上市櫃公司合併計算，每個產業列出市值最大的五家。產業依總市值由大到小排列。" groups={[...data.universe.twIndustries, ...data.universe.etfs.filter((g) => g.id === 'etf-tw')]} />
            ) : page === 'semi' ? (
              <ListPage data={data} title="台灣半導體各環節前十大" intro="把半導體產業鏈拆成 11 個環節，每個環節依市值列出前十大（不足十家則全列）。" groups={data.universe.semis} />
            ) : page === 'us' ? (
              <ListPage data={data} title="美股主要類別龍頭" intro="美股各主要類別依市值排序的代表公司；半導體列前十大。" groups={[...data.universe.us, ...data.universe.etfs.filter((g) => g.id === 'etf-us')]} />
            ) : page === 'heat' ? (
              <HeatPage data={data} />
            ) : page === 'watch' ? (
              <WatchPage data={data} shared={sub} />
            ) : page === 'c' && sub ? (
              <CompanyPage data={data} id={sub} />
            ) : page === 'about' ? (
              <About data={data} />
            ) : (
              <Home data={data} />
            )}
          </>
        )}
      </main>
      <footer>
        {/* 公司頁有 AI 說明與觀點傾向，頁尾改用完整版；其他頁用短版。每頁只出現一次 */}
        <Disclaimer short={page !== 'c'} />
        <p className="small"><a href="#/about/glossary">📖 名詞小辭典</a></p>
        <p className="small muted">© 2026 wadasiwak. All rights reserved.・行情：Yahoo 財經・產業分類、股本、月營收、本益比：臺灣證券交易所、證券櫃檯買賣中心開放資料（依<a href="https://data.gov.tw/license" target="_blank" rel="noopener noreferrer">政府資料開放授權條款</a>利用）</p>
      </footer>
      <TermSheet />
      <FirstVisitModal />
    </>
  )
}

function Search({ data }: { data: AppData }) {
  const [q, setQ] = useState('')
  const all = useMemo(() => Object.values(data.universe.companies), [data])
  const kw = q.trim().toLowerCase()
  const hits = kw ? all.filter((c) => c.id.toLowerCase().startsWith(kw) || c.name.toLowerCase().includes(kw) || c.nameEn?.toLowerCase().includes(kw)).slice(0, 8) : []
  return (
    <div className="search">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋公司或代號" aria-label="搜尋公司或代號" />
      {kw && (
        <ul className="search-hits card">
          {hits.length === 0 && <li className="muted">榜單內沒有符合的公司</li>}
          {hits.map((c) => (
            <li key={c.id}><a href={companyHref(c.id)} onClick={() => setQ('')}>{c.name} <span className="muted small">{c.id}</span></a></li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** 第一次來必須先看過免責聲明才能使用（e2e 有釘） */
function FirstVisitModal() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(ACK_KEY) !== '1'
    } catch {
      return true
    }
  })
  if (!open) return null
  const ack = () => {
    try {
      localStorage.setItem(ACK_KEY, '1')
    } catch { /* 無痕模式存不了就每次都顯示 */ }
    setOpen(false)
  }
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="ack-title">
      <div className="modal card">
        <h2 id="ack-title">使用前請先閱讀</h2>
        <ul>
          <li>本站是<strong>公開資訊的整理</strong>，不是投資顧問，內容<strong>不構成任何投資建議</strong>。</li>
          <li>公司說明與總經週報由 <strong>AI 輔助撰寫</strong>，可能有錯誤或過時，請以公司公告為準。</li>
          <li>行情是<strong>延遲報價</strong>，不是即時價格。</li>
          <li>投資有風險，請自行判斷、自負盈虧。</li>
        </ul>
        <button className="primary" onClick={ack}>我了解，開始使用</button>
      </div>
    </div>
  )
}
