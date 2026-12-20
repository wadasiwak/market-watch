// 公司說明（note）的欄位規格與驗證。gen-notes 寫檔前、npm run check 全量都用同一套。
//
// 一則 entry 的例子：
//   { date:'2026-12-20', kind:'regular', headline:'AI 需求撐住先進製程，毛利率站穩高檔',
//     stance:'偏多', stanceReason:'…', business:'…', latest:'…',
//     bull:['…','…'], bear:['…','…'], watch:['…'], earningsDate:'2027-01-14',
//     sources:[{title:'…', url:'https://…'}] }
export const KINDS = { regular: '定期更新', pre: '財報前預覽', post: '財報後解讀' }
export const STANCES = ['偏多', '中性', '偏空']

// 公開網站不給操作指令（投顧法規）；也不得出現任何個人持有資訊
const BANNED = [
  [/加碼|減碼|停損|停利|買進|賣出|進場|出場|抄底|逢低布局|逢高調節|建議持有|建議觀望/, '操作指令用語'],
  [/目標價/, '目標價（機構看法請改寫成「多數機構看法偏正向／保守」）'],
  // 「用戶」本身不禁（電信業的用戶數是正常用語）
  [/yenhuah|wadasiwak|本人持有|我持有|我的持股|你的持股|作者持有|站長持有|用戶持有|用戶的持股/, '個人持有資訊'],
  [/筆者|我沒有|我查|我無法|我未能/, '後設說明（交代查證過程）'],
  [/```/, 'code fence'],
]

const len = (s) => [...String(s)].length
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))

/** 回傳錯誤訊息陣列；空陣列＝通過。 */
export function checkEntry(e) {
  const errs = []
  const str = (k, min, max) => {
    if (typeof e[k] !== 'string') return errs.push(`${k} 缺或非字串`)
    const n = len(e[k])
    if (n < min || n > max) errs.push(`${k} 字數 ${n} 不在 ${min}–${max}`)
  }
  const list = (k, min, max, lo, hi) => {
    if (!Array.isArray(e[k]) || e[k].length < min || e[k].length > max) return errs.push(`${k} 需 ${min}–${max} 條`)
    e[k].forEach((s, i) => {
      if (typeof s !== 'string' || len(s) < lo || len(s) > hi) errs.push(`${k}[${i}] 字數需 ${lo}–${hi}`)
    })
  }
  if (!isDate(e.date)) errs.push('date 格式錯')
  if (!KINDS[e.kind]) errs.push(`kind 需為 ${Object.keys(KINDS).join('/')}`)
  if (!STANCES.includes(e.stance)) errs.push(`stance 需為 ${STANCES.join('/')}`)
  str('headline', 8, 48)
  str('stanceReason', 15, 100)
  str('business', 30, 180)
  str('latest', 50, 360)
  list('bull', 2, 3, 12, 130)
  list('bear', 2, 3, 12, 130)
  list('watch', 1, 3, 8, 110)
  if (e.earningsDate != null && !isDate(e.earningsDate)) errs.push('earningsDate 需為 YYYY-MM-DD 或 null')
  if (!Array.isArray(e.sources) || e.sources.length < 2 || e.sources.length > 6) errs.push('sources 需 2–6 筆')
  else
    e.sources.forEach((s, i) => {
      if (!s || typeof s.title !== 'string' || !/^https:\/\/[^\s]+$/.test(s.url ?? '')) errs.push(`sources[${i}] 需 {title, https url}`)
    })
  const text = JSON.stringify({ ...e, sources: undefined })
  for (const [re, why] of BANNED) {
    const m = re.exec(text)
    if (m) errs.push(`含禁用字「${m[0]}」（${why}）`)
  }
  return errs
}

export function checkNoteFile(note, universe) {
  const errs = []
  if (!universe.companies[note.id]) errs.push(`id ${note.id} 不在榜單`)
  if (!Array.isArray(note.entries) || note.entries.length === 0) return [...errs, 'entries 空']
  note.entries.forEach((e, i) => checkEntry(e).forEach((m) => errs.push(`entries[${i}] ${m}`)))
  for (let i = 1; i < note.entries.length; i++) if (note.entries[i - 1].date < note.entries[i].date) errs.push('entries 需新到舊')
  return errs
}
