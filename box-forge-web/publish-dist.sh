#!/bin/sh
# 把 /dist 发布进 web_dist 卷（挂在 /srv），原子切换 current symlink。
# 由 compose 一次性服务 web-assets 调用；DEPLOY_TARGET_SHA 由 remote-deploy.sh 注入。
set -eu
SHA="${DEPLOY_TARGET_SHA:-dev}"
REL="/srv/releases/${SHA}"

rm -rf "$REL"                       # 同 sha 重跑(force)时用本次构建覆盖
mkdir -p "$REL"
cp -a /dist/. "$REL"/
ln -sfn "releases/${SHA}" /srv/current   # 相对 symlink,rename 原子替换
# GC：留最近若干个 release，且 current 指向的永不删。
# busybox ls -t 对同秒 mtime 回退按字母序,纯靠 mtime 排序可能把当前版排到末尾被删 →
# 显式 grep 掉 current,杜绝误删正在服务的版本(只是磁盘上多留几个旧 release,无害)。
CUR="$(basename "$(readlink /srv/current 2>/dev/null)" 2>/dev/null || true)"
cd /srv/releases && ls -1t 2>/dev/null | grep -vxF "$CUR" | tail -n +3 | xargs -r rm -rf
echo "[web-assets] published ${SHA} -> /srv/current ($(ls -1 "$REL" | wc -l) entries)"
