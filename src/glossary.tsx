// 名詞小辭典：文字裡出現的專有名詞自動加底線，點一下在畫面下方跳出白話解釋。
// 用法：<p>{gloss(text)}</p>；App 裡放一個 <TermSheet />。
// 加新詞：在 TERMS 加一筆 [顯示名稱, 解釋, 其他寫法...]，其餘自動生效。
import { Fragment, useSyncExternalStore, type ReactNode } from 'react'

export const TERMS: [name: string, def: string, ...aliases: string[]][] = [
  // 財報
  ['營收', '公司賣東西、提供服務收進來的錢，還沒扣掉任何成本。台灣上市櫃公司每月 10 日前要公布上個月營收。', '營業收入'],
  ['毛利率', '營收扣掉直接成本（原料、製造）後剩下的比例。毛利率越高，代表產品越有定價能力。'],
  ['營業利益率', '營收扣掉成本與營運費用（研發、行銷、管理）後剩下的比例，反映本業賺錢的效率。', '營益率'],
  ['EPS', '每股盈餘：公司一段時間的獲利除以股數，也就是每一股賺了多少錢。', '每股盈餘'],
  ['本益比', '股價除以每股盈餘（近四季合計）。可以想成「用現在的獲利，要幾年賺回股價」；數字高通常代表市場期待它成長快，也可能代表偏貴。'],
  ['殖利率', '一年配的現金股利除以股價。例如 4% 代表投入 100 元，一年大約領到 4 元股利。公債殖利率則是持有公債每年的利息報酬率。'],
  ['股價淨值比', '股價除以每股淨值（公司資產扣掉負債後，每股的帳面價值）。低於 1 代表股價比帳面價值還低。'],
  ['市值', '股價乘以總股數，代表市場認為這家公司整體值多少錢。'],
  ['年增', '和去年同期比較的成長幅度，可以排除淡旺季的影響。', '年增率'],
  ['季增', '和上一季比較的變化幅度。'],
  ['月增', '和上個月比較的變化幅度。'],
  ['法說會', '法人說明會：公司向投資機構與媒體說明財報與未來展望的會議，通常在每季財報公布時舉行。'],
  ['財測', '財務預測：公司對下一季或全年營收、毛利率的預估。', '財務預測', '指引'],
  ['資本支出', '公司花在蓋廠、買設備上的錢。資本支出增加通常代表看好未來需求。'],
  ['除息', '配發現金股利的基準日。除息日當天開盤參考價會扣掉股利金額。', '除息日'],
  ['ADR', '美國存託憑證：外國公司在美國掛牌交易的憑證，例如台積電 ADR。'],
  ['ETF', '指數股票型基金：一次買進一籃子股票的基金，像股票一樣在交易所買賣。'],
  // 產業
  ['晶圓代工', '替別的公司製造晶片的生意。IC 設計公司畫好設計圖，交給晶圓代工廠生產。'],
  ['先進製程', '最新、線路最細的晶片製造技術（例如 3 奈米、2 奈米），效能更高也更省電。'],
  ['先進封裝', '把多顆晶片堆疊或並排封在一起的技術，讓 AI 晶片能塞進更多運算能力。', 'CoWoS'],
  ['ASIC', '為特定用途量身訂做的晶片，例如雲端業者自己設計的 AI 晶片。'],
  ['矽智財', '可以授權給別人使用的晶片設計模組（IP），像是晶片設計的積木。'],
  ['HPC', '高效能運算：需要大量運算能力的應用，包含 AI 伺服器與資料中心晶片。', '高效能運算'],
  ['DRAM', '電腦與手機運作時暫存資料用的記憶體，關機後資料會消失。'],
  // 總經
  ['Fed', '美國聯邦準備理事會（聯準會），美國的中央銀行，負責決定利率。', '聯準會'],
  ['升息', '中央銀行調高利率。利率變高，借錢成本增加，通常對股市（尤其成長股）有壓力。一碼是 0.25 個百分點。'],
  ['降息', '中央銀行調低利率。利率變低，資金成本下降，通常對股市有利。一碼是 0.25 個百分點。'],
  ['CPI', '消費者物價指數：衡量一般民眾生活物價漲了多少，是最常用的通膨指標。'],
  ['PCE', '個人消費支出物價指數：Fed 最看重的通膨指標。'],
  ['非農', '美國非農就業報告：每月公布新增多少工作機會，是觀察美國景氣最重要的數據之一。', '非農就業'],
  ['點陣圖', 'Fed 每季公布一次，每位官員對未來利率的預測，一個點代表一位官員。'],
  ['VIX', '恐慌指數：反映市場預期未來一個月美股波動有多大。數字越高，代表投資人越緊張。'],
  // 籌碼與量能
  ['三大法人', '外資、投信、自營商三類大型機構投資人。它們每天的買賣超由交易所公布，常被用來觀察大資金的動向。'],
  ['外資', '外國機構投資人。在台股成交比重高，買賣動向常被視為重要參考，但外資買超不代表股價一定上漲。'],
  ['投信', '國內的基金公司（投資信託），用基金投資人的錢買賣股票。'],
  ['自營商', '證券公司用自己的資金買賣股票的部門，進出通常比較短線。'],
  ['買賣超', '買進減賣出的差額。正數是買超（買得比賣得多），負數是賣超。'],
  ['量比', '當天成交量除以前 20 個交易日的平均成交量。大於 1 代表比平常熱絡，例如 2 倍就是平常的兩倍量。'],
  // 技術面
  ['均線', '過去 N 天收盤價的平均。常用 5 日（週線）、20 日（月線）、60 日（季線）。股價在均線上方通常代表近期走勢偏強。'],
  ['KD', '隨機指標：用最近 9 天的最高、最低價，算出目前股價處在相對高點還是低點，數值 0–100。'],
  ['RSI', '相對強弱指標：一段時間內上漲力道占全部漲跌的比例，數值 0–100。'],
  ['MACD', '用兩條不同天數的平均線相減，觀察中期趨勢是在加速還是減速。'],
  ['布林通道', '以 20 日均線為中心，上下各加減兩個標準差畫出的通道，用來看股價波動範圍。'],
  ['觀點傾向', '本站對一家公司基本面與產業趨勢的整體看法，分為偏多、中性、偏空。它不是買賣建議，也不預測股價。'],
]

// 所有寫法由長到短排，先比對長的（「營業利益率」不會被「營收」切到）
const ALIASES = TERMS.flatMap(([name, , ...al]) => [name, ...al].map((a) => ({ a, name }))).sort((x, y) => y.a.length - x.a.length)
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const RE = new RegExp(ALIASES.map(({ a }) => (/^[A-Za-z]+$/.test(a) ? `(?<![A-Za-z])${escape(a)}(?![A-Za-z])` : escape(a))).join('|'), 'g')
const NAME_OF = new Map(ALIASES.map(({ a, name }) => [a, name]))
export const DEF_OF = new Map(TERMS.map(([name, def]) => [name, def]))

// ───── 目前打開的名詞（全站一個）─────
let current: string | null = null
const listeners = new Set<() => void>()
export function openTerm(name: string | null) {
  current = name
  listeners.forEach((f) => f())
}
const useTerm = () => useSyncExternalStore((cb) => (listeners.add(cb), () => listeners.delete(cb)), () => current)

export function Term({ name, children }: { name: string; children?: ReactNode }) {
  return <button type="button" className="term" onClick={() => openTerm(name)} aria-label={`${name}是什麼`}>{children ?? name}</button>
}

/** 把一段文字裡的名詞換成可點的 <Term>；同一個名詞在同一段只標第一次 */
export function gloss(text: string): ReactNode {
  const out: ReactNode[] = []
  const used = new Set<string>()
  let last = 0
  for (const m of text.matchAll(RE)) {
    const name = NAME_OF.get(m[0])!
    if (used.has(name)) continue
    used.add(name)
    out.push(<Fragment key={last}>{text.slice(last, m.index)}</Fragment>, <Term key={`t${m.index}`} name={name}>{m[0]}</Term>)
    last = m.index + m[0].length
  }
  out.push(<Fragment key={last}>{text.slice(last)}</Fragment>)
  return out
}

export function TermSheet() {
  const name = useTerm()
  if (!name) return null
  return (
    <div className="term-sheet card" role="dialog" aria-label={`名詞解釋：${name}`}>
      <div className="term-head">
        <strong>📖 {name}</strong>
        <button className="chip link" onClick={() => openTerm(null)}>關閉</button>
      </div>
      <p>{DEF_OF.get(name)}</p>
      <a className="small" href="#/about/glossary" onClick={() => openTerm(null)}>看全部名詞 →</a>
    </div>
  )
}

export function GlossaryList() {
  return (
    <dl className="glossary">
      {TERMS.map(([name, def, ...al]) => (
        <div key={name}>
          <dt>{name}{al.length > 0 && <span className="muted small">　也寫作 {al.join('、')}</span>}</dt>
          <dd>{def}</dd>
        </div>
      ))}
    </dl>
  )
}
