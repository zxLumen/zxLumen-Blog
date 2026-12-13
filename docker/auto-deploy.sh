#!/usr/bin/env bash
# 服务器侧「拉取式」自动部署。
#
# 背景:GitHub Actions 的任务镜像照常构建并推送到 GHCR,但 runner(动态 Azure IP)
# 连本机 22 端口会在上游(云安全组/网络)被丢弃 → CI 的 SSH 部署步骤超时。
# 本脚本改为由服务器主动轮询:main 的最新 SHA → 若 GHCR 已有对应镜像且与上次
# 部署不同,则调用与 CI 完全相同的 ci-run.sh 完成部署(同样会同步「不进镜像」的
# 服务器侧配置)。由 cron 每 3 分钟执行一次。
set -uo pipefail
cd "$(dirname "$0")" || exit 1
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

REPO_URL="${REPO_URL:-https://github.com/zxLumen/zxLumen-Blog.git}"
IMAGE_BASE="${IMAGE_BASE:-ghcr.io/zxlumen/zx-home}"
BRANCH="${BRANCH:-main}"
STATE="./.last-deployed"
LOCK="./.auto-deploy.lock"

log() { echo "[$(date -Is)] $*"; }

# 互斥:上一轮仍在跑就跳过
if [ -e "$LOCK" ] && kill -0 "$(cat "$LOCK" 2>/dev/null)" 2>/dev/null; then
  exit 0
fi
echo $$ > "$LOCK"
trap 'rm -f "$LOCK"' EXIT

REMOTE="$(git ls-remote "$REPO_URL" "refs/heads/$BRANCH" 2>/dev/null | awk '{print $1}')"
[ -n "$REMOTE" ] || { log "resolve remote failed"; exit 0; }

LAST="$(cat "$STATE" 2>/dev/null || true)"
[ "$REMOTE" = "$LAST" ] && exit 0

# 镜像还没构建好(如纯文档提交不触发构建)→ 记下但不部署,下轮再判断
if ! docker manifest inspect "$IMAGE_BASE:$REMOTE" >/dev/null 2>&1; then
  log "image not ready: $REMOTE (skip)"
  exit 0
fi

log "deploying $REMOTE (last=${LAST:-none})"
if SSH_ORIGINAL_COMMAND="$REMOTE" ./ci-run.sh >> ./auto-deploy.log 2>&1; then
  echo "$REMOTE" > "$STATE"
  log "ok: $REMOTE"
else
  log "FAIL: $REMOTE (see auto-deploy.log)"
fi
