#!/bin/bash
# 本機每日內容更新（launchd com.wadasiwak.market-watch，每天 07:10 與 18:40）。
#   1. 榜單＋月營收（官方資料）、財報日（Yahoo）、行情底稿
#   2. 公司說明：財報前後優先，其餘輪替，每次上限 NOTES_MAX 家（預設 12）
#   2b. 每日盤勢點評：07:10 寫美股、18:40 寫台股（沒有新交易日就略過）
#   3. 週日早上（或 FORCE_MACRO=1）重寫總經週報
#   4. check 通過才 commit + push → 觸發 GitHub Pages 部署
# 任一步失敗不擋後面（各步獨立、舊資料保留），但 check 不過就不 push。
# 手動跑：~/market-watch/scripts/daily-update.sh
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
cd "$(dirname "$0")/.." || exit 1
LOG_DIR="$HOME/Library/Logs/market-watch"
mkdir -p "$LOG_DIR"
exec >>"$LOG_DIR/daily-$(date +%Y%m%d).log" 2>&1
echo "===== $(date '+%F %T') start ====="

# 同時只准一個 instance（說明產生可能跑很久）
LOCK="scratch/daily.lock"
mkdir -p scratch
if ! mkdir "$LOCK" 2>/dev/null; then echo "已有執行中的 instance，跳過"; exit 0; fi
trap 'rmdir "$LOCK"' EXIT

HAS_REMOTE=0
git remote get-url origin >/dev/null 2>&1 && HAS_REMOTE=1
[ $HAS_REMOTE = 1 ] && git pull --rebase --autostash -q

node scripts/build-universe.mjs || echo "⚠️ build-universe 失敗"
node scripts/fetch-calendar.mjs || echo "⚠️ fetch-calendar 失敗"
node scripts/fetch-quotes.mjs | tail -1 || echo "⚠️ fetch-quotes 失敗"
node scripts/fetch-flows.mjs | tail -1 || echo "⚠️ fetch-flows 失敗（保留上一版）"
# 每日盤勢點評：早上那班寫美股、傍晚那班寫台股；沒有新交易日會自己略過
node scripts/gen-daily.mjs || echo "⚠️ gen-daily 失敗（保留上一版）"
node scripts/gen-notes.mjs --auto --max "${NOTES_MAX:-12}" --concurrency 2 || echo "⚠️ gen-notes 失敗"
if [ "${FORCE_MACRO:-0}" = 1 ] || { [ "$(date +%u)" = 7 ] && [ "$(date +%H)" -lt 12 ]; }; then
  node scripts/gen-macro.mjs || echo "⚠️ gen-macro 失敗（保留上一版）"
fi

if ! node scripts/check.mjs; then echo "✗ check 未過，不 push"; exit 1; fi
node scripts/build-index.mjs
# 觀點傾向台帳：新說明入帳、到期的評分（結果只進 log，尚未顯示在站上）
node scripts/grade-stances.mjs || echo "⚠️ grade-stances 失敗"
git add -A public/data data
if git diff --cached --quiet; then echo "沒有變更"; else
  git commit -q -m "data: $(date +%F) 每日更新" && echo "已 commit"
  if [ $HAS_REMOTE = 1 ]; then
    if git push -q; then echo "已 push"; else echo "✗ push 失敗"; exit 1; fi
  fi
fi
# 成功紀錄：~/bin/health-check/check-pipelines.py 比對這個檔，沒按時出現就寄警報信
# （check 未過／push 失敗都走不到這行）。格式要跟其他管線的 sent.log 一致。
[ "$(date +%H)" -lt 12 ] && SHIFT="早班" || SHIFT="晚班"
echo "$(date '+%F %T') sent: market-watch $SHIFT 更新完成" >>"$LOG_DIR/sent.log"
echo "===== $(date '+%F %T') done ====="
