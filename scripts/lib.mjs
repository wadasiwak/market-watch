// 共用小工具：重試抓取、Yahoo crumb、檔案讀寫。
// 例：const rows = await getJson('https://openapi.twse.com.tw/v1/opendata/t187ap03_L')
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const DATA = join(ROOT, 'public', 'data')
// 短 UA：完整 Chrome UA 會讓 Yahoo getcrumb 回 429
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function readJson(path, fallback) {
  if (!existsSync(path)) return fallback
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function writeJson(path, obj) {
  writeFileSync(path, JSON.stringify(obj, null, 1) + '\n')
}

/** 抓 JSON；429/5xx/網路錯誤重試，4xx 直接丟（死資源不重試）。 */
export async function getJson(url, { headers = {}, tries = 4, timeoutMs = 30000 } = {}) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) })
      if (res.status === 429 || res.status >= 500) {
        const wait = Number(res.headers.get('retry-after')) || 2 ** i * 2
        lastErr = new Error(`HTTP ${res.status} ${url}`)
        await sleep((wait + 1) * 1000)
        continue
      }
      if (!res.ok) {
        const e = new Error(`HTTP ${res.status} ${url}`)
        e.fatal = true
        throw e
      }
      const text = await res.text()
      try {
        return JSON.parse(text)
      } catch {
        throw new Error(`非 JSON 回應 ${url}: ${text.slice(0, 80)}`)
      }
    } catch (e) {
      if (e.fatal) throw e
      lastErr = e
      await sleep(2 ** i * 1000)
    }
  }
  throw lastErr
}

/** 限流平行 map。 */
export async function pmap(items, fn, concurrency = 6) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i], i)
      }
    }),
  )
  return out
}

/** Yahoo 需要 cookie+crumb 的端點（quoteSummary）用；chart 端點不需要。 */
export async function yahooSession() {
  const r = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual' }).catch(() => null)
  const cookie = (r?.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ')
  const crumb = await (await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, Cookie: cookie } })).text()
  if (!/^\S{6,20}$/.test(crumb)) throw new Error('Yahoo crumb 取得失敗')
  return {
    summary: (symbol, modules) =>
      getJson(
        `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(crumb)}`,
        { headers: { Cookie: cookie }, tries: 3 },
      ).then((d) => d.quoteSummary.result[0]),
  }
}

/** 民國日期字串 '1151218' → '2026-12-18' */
export function rocDate(s) {
  const m = /^(\d{3})(\d{2})(\d{2})$/.exec(String(s).trim())
  return m ? `${Number(m[1]) + 1911}-${m[2]}-${m[3]}` : null
}

export const todayTW = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)

/** 來源網址實測：只有確定死掉（404/410/DNS 失敗）才剔除；403/429/逾時視為擋爬蟲，放行。 */
export async function liveSources(sources) {
  const checked = await Promise.all(
    sources.map(async (s) => {
      try {
        const r = await fetch(s.url, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }, signal: AbortSignal.timeout(12000) })
        return r.status === 404 || r.status === 410 ? null : s
      } catch (e) {
        return /ENOTFOUND|ERR_INVALID_URL/.test(String(e.cause?.code ?? e.message)) ? null : s
      }
    }),
  )
  return checked.filter(Boolean)
}
