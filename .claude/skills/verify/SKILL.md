---
name: verify
description: 驗證 market-watch 的改動：資料檢查、build、e2e、截圖親眼看。
---

1. `npm run check`（0 ERROR 才算過；「N 家還沒有說明」是 WARN，正常）
2. `npm run build > scratch/build.log && echo OK || tail scratch/build.log`（不要 pipe 到 grep，會吞 exit code）
3. `npm run e2e`（自起 preview :5371；第一次要 `npx playwright install chromium-headless-shell`）
4. 用 Read 看 `scratch/shots/*.png`：首頁、公司頁、手機版都要親眼看
5. dev server：`npm run dev` → http://localhost:5370

改 prompt 或 note-schema 後：`node scripts/gen-notes.mjs --ids 2330,NVDA` 試跑兩家再看輸出。
禁用字（操作指令、個人持有資訊）在 `scripts/note-schema.mjs` 與 e2e 第 6 段，兩邊都要維持。
