// e2e：自起 vite preview（port 5371）→ Playwright 逐項斷言 → 截圖存 scratch/shots/。
// 先 npm run build。用法：node scripts/e2e-check.mjs
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { ROOT, DATA, readJson, sleep } from './lib.mjs'

const PORT = 5371
const BASE = `http://localhost:${PORT}/`
const SHOTS = join(ROOT, 'scratch', 'shots')
mkdirSync(SHOTS, { recursive: true })
const universe = readJson(join(DATA, 'universe.json'))
const fails = []
const ok = (cond, msg) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) fails.push(msg)
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' })
let browser
try {
  for (let i = 0; i < 40; i++) {
    if (await fetch(BASE).then((r) => r.ok, () => false)) break
    await sleep(250)
  }
  browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } })
  const page = await ctx.newPage()
  const gcHits = []
  await page.route('**/gc.zgo.at/**', (r) => r.abort())
  page.on('request', (r) => r.url().includes('goatcounter.com/count') && gcHits.push(r.url()))

  // 1. 首次造訪：免責 modal 擋住，按了才消失，且重新整理不再出現
  await page.goto(BASE)
  await page.waitForSelector('.modal-back')
  ok(await page.locator('.modal').innerText().then((t) => t.includes('不構成任何投資建議')), '首次造訪顯示免責 modal')
  await page.screenshot({ path: join(SHOTS, '0-modal.png') })
  await page.click('button.primary')
  ok((await page.locator('.modal-back').count()) === 0, '按下後 modal 關閉')
  await page.reload()
  await page.waitForSelector('.indices .index')
  ok((await page.locator('.modal-back').count()) === 0, '已確認過不再跳 modal')

  // 2. 總覽
  ok((await page.locator('.indices .index').count()) >= 8, '指數列 ≥ 8 格')
  ok(!(await page.locator('.menu-btn').isVisible()) && (await page.locator('.top nav').isVisible()) && !(await page.locator('.jumpbar').isVisible()), '桌機版選單攤開、沒有選單按鈕')
  ok(await page.locator('#brief').innerText().then((t) => t.includes('大盤') && t.includes('類別')), '首頁有一分鐘摘要')
  ok((await page.locator('#macro table.macro tbody tr').count()) >= 3, '總經週報上週數據 ≥ 3 列')
  ok((await page.locator('#daily .daily-points li').count()) >= 3 && (await page.locator('#daily .chip.stance').innerText()).startsWith('盤面氣氛'), '每日盤勢點評有焦點與氣氛標籤')
  ok((await page.locator('#earnings .agenda li').count()) >= 1, '近期財報有內容')
  ok(await page.locator('footer').innerText().then((t) => t.includes('不構成任何投資建議')), '頁尾有免責聲明')
  await page.screenshot({ path: join(SHOTS, '1-home.png'), fullPage: true })

  // 3. 三個榜單頁的榜數與官方資料一致
  for (const [route, key] of [['tw', 'twIndustries'], ['semi', 'semis'], ['us', 'us']]) {
    await page.goto(BASE + '#/' + route)
    await page.waitForSelector('section.group')
    const want = universe[key].length + (route === 'semi' ? 0 : 1) // 台股、美股頁尾各多一張 ETF 榜
    ok((await page.locator('section.group').count()) === want, `#/${route} 榜單數 = ${want}`)
    const rows = await page.locator('section.group').first().locator('tbody tr').count()
    ok(rows === universe[key][0].members.length, `#/${route} 第一榜列數 = ${universe[key][0].members.length}`)
    await page.screenshot({ path: join(SHOTS, `2-${route}.png`) })
  }

  // 4. 公司頁：有說明、有多空、有來源、有免責；台股有月營收
  await page.goto(BASE + '#/c/2330')
  await page.waitForSelector('.note-body')
  ok(await page.locator('h1').first().innerText().then((t) => t.includes('台積電')), '公司頁標題')
  ok((await page.locator('.pane.bull li').count()) >= 2 && (await page.locator('.pane.bear li').count()) >= 2, '多空論點各 ≥ 2 條')
  ok((await page.locator('.note-body .sources a').count()) >= 2, '資料來源 ≥ 2 筆')
  ok((await page.locator('.disclaimer').count()) === 1 && (await page.locator('.disclaimer').innerText()).includes('不是操作建議'), '公司頁有完整版免責聲明且只出現一次')
  ok(await page.locator('main').innerText().then((t) => t.includes('每月營收')), '台股公司頁有月營收')

  ok((await page.locator('#chart svg.plot rect').count()) > 100, '公司頁有 K 線圖')
  await page.click('.chart-ctl .seg:last-child button:has-text("MACD")')
  ok(await page.locator('#chart svg.plot').innerHTML().then((h) => h.includes('DIF')), '副圖可切到 MACD')
  await page.check('.chart-ctl label:has-text("布林通道") input')
  ok((await page.locator('#chart svg.plot path.bb').count()) === 1, '可開布林通道')
  await page.screenshot({ path: join(SHOTS, '3-company.png'), fullPage: true })

  // 4b. 類別強弱與美台對應
  await page.goto(BASE + '#/heat')
  await page.waitForSelector('.theme')
  ok((await page.locator('.theme').count()) === universe.themes.length, `美台對應主題 = ${universe.themes.length} 個`)
  ok((await page.locator('.rank-list li').count()) >= universe.twIndustries.length + universe.semis.length + universe.sectors.etfs.length, '類別排行列數齊全')
  const before = await page.locator('.theme-num').first().innerText()
  await page.click('.seg.big button:has-text("近一月")')
  ok((await page.locator('.theme-num').first().innerText()) !== before, '切換期間後數字改變')
  await page.screenshot({ path: join(SHOTS, '7-heat.png'), fullPage: true })

  // 4c. 榜單內展開 K 線、加入追蹤、追蹤頁、重新整理後仍在、分享連結只收榜單內代號
  await page.goto(BASE + '#/semi')
  await page.waitForSelector('section.group')
  await page.locator('.spark-btn').first().click()
  await page.waitForSelector('tr.chart-row svg.plot')
  ok(true, '點走勢圖展開 K 線')
  await page.screenshot({ path: join(SHOTS, '8-row-chart.png') })
  await page.locator('section.group .star').nth(0).click()
  await page.locator('section.group .star').nth(1).click()
  await page.goto(BASE + '#/watch')
  await page.waitForSelector('#watch tbody tr')
  ok((await page.locator('#watch tbody tr').count()) === 2, '追蹤頁顯示 2 家')
  await page.reload()
  await page.waitForSelector('#watch tbody tr')
  ok((await page.locator('#watch tbody tr').count()) === 2, '重新整理後追蹤清單仍在')
  await page.screenshot({ path: join(SHOTS, '9-watch.png'), fullPage: true })
  await page.goto(BASE + '#/watch/NVDA,2454,NOPE,%3Cscript%3E')
  await page.waitForSelector('.notice')
  ok((await page.locator('#watch tbody tr').count()) === 2, '分享連結只收榜單內代號')

  // 4d. 基本數字、名詞小辭典、大字模式
  await page.goto(BASE + '#/c/2330')
  await page.waitForSelector('#fundamentals')
  ok(await page.locator('#fundamentals').innerText().then((t) => t.includes('本益比') && t.includes('殖利率') && t.includes('年第')), '公司頁有基本數字與近四季 EPS')
  await page.waitForSelector('.note-body button.term')
  await page.locator('.note-body button.term').first().click()
  ok((await page.locator('.term-sheet p').innerText()).length > 15, '點名詞跳出白話解釋')
  await page.click('.term-sheet button')
  ok((await page.locator('.term-sheet').count()) === 0, '名詞解釋可關閉')
  const fs = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))
  const f0 = await fs()
  await page.click('.font-btn')
  ok((await fs()) > f0 + 2, '大字模式字體變大')
  await page.screenshot({ path: join(SHOTS, '11-company-big.png'), fullPage: true })
  await page.reload()
  await page.waitForSelector('#fundamentals')
  ok((await fs()) > f0 + 2, '大字模式重新整理後仍在')
  await page.click('.font-btn')

  // 4f. 外資與量能
  ok(await page.locator('#volflow').innerText().then((t) => t.includes('量比') && t.includes('外資') && t.includes('投信')), '台股公司頁有量能與三大法人')
  ok((await page.locator('#volflow tbody tr').count()) >= 2, '三大法人逐日列數 ≥ 2')
  await page.locator('#volflow').screenshot({ path: join(SHOTS, '13-volflow.png') })
  await page.goto(BASE + '#/c/NVDA')
  await page.waitForSelector('#volflow')
  ok((await page.locator('#volflow table').count()) === 0, '美股公司頁只有量能、沒有三大法人表')
  await page.goto(BASE + '#/')
  await page.waitForSelector('#flows')
  ok((await page.locator('#flows .movers li').count()) === 20, '首頁外資買賣超與量能放大各五名')
  await page.locator('#flows').screenshot({ path: join(SHOTS, '14-home-flows.png') })
  await page.goto(BASE + '#/heat')
  await page.waitForSelector('#flow-rank')
  ok((await page.locator('#flow-rank .rank-list li').count()) >= 40, '類別強弱頁有外資資金流向排行')
  await page.locator('#flow-rank').screenshot({ path: join(SHOTS, '15-flow-rank.png') })
  await page.goto(BASE + '#/c/2330')
  await page.waitForSelector('#fundamentals')

  // 4e. 追蹤更新提示：把已讀日期改舊，模擬「之後有新說明」
  await page.evaluate(() => {
    const seen = JSON.parse(localStorage.getItem('mw-seen-v1') || '{}')
    for (const k of Object.keys(seen)) seen[k] = '2000-01-01'
    localStorage.setItem('mw-seen-v1', JSON.stringify(seen))
  })
  await page.goto(BASE + '#/watch')
  await page.reload()
  await page.waitForSelector('#watch-alerts')
  ok((await page.locator('#watch-alerts .chip.new').count()) === 2 && (await page.locator('.top nav .badge').innerText()) === '2', '追蹤頁與選單標出 2 家有新說明')
  await page.screenshot({ path: join(SHOTS, '12-watch-alerts.png') })
  await page.locator('#watch-alerts .alerts a').first().click()
  await page.waitForSelector('.note-body')
  await page.goto(BASE + '#/watch')
  await page.waitForSelector('#watch tbody tr')
  ok((await page.locator('#watch-alerts .chip.new').count()) === 1, '看過公司頁後該則標為已讀')

  // 5. 搜尋
  await page.fill('.search input', '輝達')
  await page.click('.search-hits a')
  await page.waitForFunction(() => location.hash === '#/c/NVDA')
  ok(true, '搜尋「輝達」可到 NVDA 公司頁')

  // 6. 隱私與法規：整站文字不得出現個人持有資訊與操作指令
  const banned = /均價|持有股數|我的持股|我持有|用戶持有|yenhuah|加碼|減碼|停損/
  const pages = ['#/', '#/heat', '#/tw', '#/semi', '#/us', '#/watch', '#/about', '#/c/NVDA', '#/c/2330']
  for (const h of pages) {
    await page.goto(BASE + h)
    await page.waitForSelector('main .card')
    await sleep(300)
    const hit = banned.exec(await page.locator('body').innerText())
    ok(!hit, `${h} 無禁用字${hit ? `（出現「${hit[0]}」）` : ''}`)
  }
  ok(gcHits.every((u) => !u.includes('%23') && !/[?&]p=[^&]*c%2F/.test(u)), 'analytics 不帶 hash 路徑')

  // 7. 手機版
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  const mp = await m.newPage()
  await mp.addInitScript(() => localStorage.setItem('mw-disclaimer-v1', '1'))
  await mp.goto(BASE)
  await mp.waitForSelector('.indices .index')
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '手機首頁無橫向溢出')
  await mp.screenshot({ path: join(SHOTS, '4-mobile-home.png'), fullPage: true })
  // 手機選單：預設收合、頂端不佔版面；打開後可搜尋、換頁後自動收合
  ok(await mp.evaluate(() => document.querySelector('.top').offsetHeight) < 70, '手機頂端列高度 < 70px（選單已收合）')
  ok(!(await mp.locator('.top nav').isVisible()), '手機選單預設收合')
  await mp.click('.menu-btn')
  ok((await mp.locator('.top nav a').count()) === 7 && (await mp.locator('.top nav').isVisible()), '點選單按鈕展開 7 個頁面')
  await mp.screenshot({ path: join(SHOTS, '16-mobile-menu.png') })
  await mp.fill('.menu .search input', '2330')
  await mp.click('.menu .search-hits a')
  await mp.waitForSelector('.note-body')
  ok(!(await mp.locator('.top nav').isVisible()) && (await mp.locator('.here').innerText()) === '公司', '換頁後選單自動收合並顯示所在頁面')
  await mp.goto(BASE)
  await mp.waitForSelector('.jumpbar')
  await mp.locator('.jumpbar button', { hasText: '總經週報' }).click()
  await mp.waitForTimeout(700)
  ok(await mp.evaluate(() => { const r = document.getElementById('macro').getBoundingClientRect(); return r.top < 200 && r.top > -50 }), '首頁快速跳轉會捲到該區塊')
  ok(await mp.evaluate(() => getComputedStyle(document.querySelector('table.macro thead')).display === 'none'), '手機總經表改成一筆一卡')
  await mp.goto(BASE + '#/semi')
  await mp.waitForSelector('section.group')
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '手機榜單頁無橫向溢出')
  await mp.screenshot({ path: join(SHOTS, '5-mobile-semi.png') })
  await mp.goto(BASE + '#/heat')
  await mp.waitForSelector('.theme')
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '手機類別強弱頁無橫向溢出')
  await mp.screenshot({ path: join(SHOTS, '10-mobile-heat.png'), fullPage: true })
  await mp.goto(BASE + '#/c/2330')
  await mp.waitForSelector('.note-body')
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '手機公司頁（含 K 線）無橫向溢出')
  await mp.screenshot({ path: join(SHOTS, '6-mobile-company.png'), fullPage: true })
} catch (e) {
  fails.push('例外：' + e.message)
  console.error(e)
} finally {
  await browser?.close()
  server.kill()
}
console.log(fails.length ? `\n✗ ${fails.length} 項失敗：\n- ${fails.join('\n- ')}` : '\n全部通過')
process.exit(fails.length ? 1 : 0)
