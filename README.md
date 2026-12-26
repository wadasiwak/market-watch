# 股市觀測站 market-watch

台股各產業市值前五大、半導體各環節前十大、美股龍頭的行情榜單，加上每週總經重點與財報前後的公司說明。純靜態站，GitHub Pages 部署。

**本站內容為公開資訊整理與 AI 輔助撰寫，僅供參考，不構成任何投資建議。**

## 資料流

| 檔案（public/data/） | 產生腳本 | 來源 | 在哪跑 | 頻率 |
|---|---|---|---|---|
| `quotes.json` 行情 | `fetch-quotes.mjs` | Yahoo chart API | GitHub Actions（cron） | 交易日 8 次 |
| `charts/<id>.json` 近一年日 K（不進 git） | `fetch-quotes.mjs` 同一次請求 | Yahoo chart API | GitHub Actions | 同行情 |
| `universe.json` 榜單、`revenue.json` 月營收 | `build-universe.mjs` | 證交所／櫃買開放資料＋Yahoo 市值 | 本機 launchd | 每日 2 次 |
| `flows.json` 三大法人買賣超（近 20 個交易日，增量） | `fetch-flows.mjs` | 證交所 T86／BFI82U、櫃買 dailyTrade（網站端點，非 OpenAPI） | 本機 | 每日（18:40 那班才有當日資料） |
| `fundamentals.json` 本益比、殖利率、近四季 EPS、配息 | `fetch-calendar.mjs` | 證交所／櫃買 OpenAPI＋Yahoo | 本機 | 每日 2 次 |
| `calendar.json` 財報日 | `fetch-calendar.mjs` | Yahoo quoteSummary（需 crumb） | 本機 | 每日 2 次 |
| `notes/<id>.json` 公司說明 | `gen-notes.mjs` | `claude -p` + WebSearch | 本機 | 每次上限 12 家 |
| `daily.json` 每日盤勢點評（保留 14 則） | `gen-daily.mjs` | 行情底稿＋`claude -p` + WebSearch | 本機 | 07:10 美股、18:40 台股（無新交易日略過） |
| `macro.json` 總經週報 | `gen-macro.mjs` | `claude -p` + WebSearch | 本機 | 每週日 |
| `notes-index.json` | `build-index.mjs` | 掃 notes/ | build 前自動 | — |

本機排程入口：`scripts/daily-update.sh`（launchd plist 範本在 `scripts/com.wadasiwak.market-watch.plist`，log 在 `~/Library/Logs/market-watch/`）。

## 頁面

`#/` 總覽、`#/heat` 類別強弱＋美台對應主題、`#/tw` `#/semi` `#/us` 榜單（點走勢圖展開 K 線）、`#/watch` 我的追蹤（localStorage `mw-watch-v1`，分享連結 `#/watch/2330,NVDA`）、`#/c/<id>` 公司頁、`#/about`。
技術指標（均線／布林／KD／RSI／MACD）在前端 `src/chart.tsx` 計算。美台主題與類股 ETF 名單在 `config/universe-config.json`。

## 指令

```
npm run dev        # http://localhost:5370
npm run check      # 全量資料檢查（CI 部署閘門）
npm run build && npm run e2e   # e2e 自起 preview :5371，截圖在 scratch/shots/
node scripts/gen-notes.mjs --auto --dry-run   # 看下一輪會寫哪些公司
node scripts/gen-notes.mjs --ids 2330 --kind pre
```

## 鐵則

1. **不放任何個人持有資訊**。本 repo 與作者的私人投資工具完全分離：`claude -p` 在空目錄 `scratch/claude-cwd` 執行，不載入個人記憶；`note-schema.mjs` 與 e2e 都有禁用字斷言。
2. **不給操作指令**（加碼／減碼／停損／買賣／目標價）。只有事實、多空論點與「觀點傾向」。禁用字在 `scripts/note-schema.mjs`，改之前先想清楚法規風險。
3. **免責聲明四處**：首次造訪 modal、每頁頁尾、公司頁、關於頁。e2e 有釘。
4. 半導體候選池（`config/universe-config.json`）寫「代號→預期簡稱」，build 時與官方簡稱比對，不符即報錯。加新公司照這個格式。

## Gotchas

- Yahoo `getcrumb` 對完整 Chrome UA 回 429，要用短 UA（`lib.mjs`）。
- 證交所網站（www.twse.com.tw/rwd）幾秒內連打幾次就回 403 封一陣子：`fetch-flows` 每個請求間隔 6 秒、不平行；被擋的日期下次跑會自動補。
- Yahoo 沒有櫃買指數（`^TWOII` 404）。
- 台股財報日 Yahoo 只涵蓋約三分之一公司；沒有日期的公司就只有每月輪替更新。
- 月營收官方 API 只給最新一個月，`revenue.json` 是逐月累積出來的，不要刪。
- GitHub Actions 的 runner IP 可能被 Yahoo 限流；workflow 會退回用線上版 `quotes.json`。若長期失敗，把 `fetch-quotes` 搬回本機排程。
- 改 `daily-update.sh` 前先確認沒有執行中的 instance（`scratch/daily.lock`）。

## 版權

© 2026 wadasiwak. All rights reserved. 程式碼與原創文字版權所有；行情與官方統計資料屬各來源所有。
