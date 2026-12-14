#!/bin/sh
# 用法: bk-quark.sh [src] [dst]  —— tar 后上传到 AList(网盘)
SRC="${1:-/etc/libtv}"; DST="${2:-/夸克网盘/备份}"
[ -d "$SRC" ] || { echo "err src 不存在: $SRC"; exit 1; }
YA=/etc/libtv/ya.conf
U=$(sed -n "s/^USER=//p" $YA 2>/dev/null); P=$(sed -n "s/^PASS=//p" $YA 2>/dev/null)
T=$(curl -s -X POST -H "Content-Type: application/json" -d "{\"username\":\"$U\",\"password\":\"$P\"}" http://127.0.0.1:5244/api/auth/login | sed -n "s/.*\"token\":\"\([^\"]*\)\".*/\1/p")
[ -n "$T" ] || { echo "err AList 登录失败"; exit 1; }
NAME="$(basename $SRC)-$(date +%Y%m%d-%H%M%S).tar.gz"
TMP=/tmp/.bk-$$.tar.gz
tar czf $TMP -C "$(dirname $SRC)" "$(basename $SRC)" 2>/dev/null || { echo "err 打包失败"; rm -f $TMP; exit 1; }
SZ=$(wc -c < $TMP)
ENC=$(printf "%s" "$DST/$NAME" | sed "s|/|%%2F|g")
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT -H "Authorization: $T" -H "File-Path: $ENC" -H "Content-Type: application/octet-stream" --data-binary "@$TMP" http://127.0.0.1:5244/api/fs/put)
rm -f $TMP
if [ "$CODE" = "200" ]; then
  MSG="ok 已上传 $DST/$NAME ($SZ 字节)"
  printf "{\"ok\":true,\"msg\":\"%s\",\"ts\":\"%s\"}\n" "$MSG" "$(date "+%F %T")" > /tmp/fshare-backup.json
else
  MSG="err 上传失败 HTTP $CODE"
  printf "{\"ok\":false,\"msg\":\"%s\",\"ts\":\"%s\"}\n" "$MSG" "$(date "+%F %T")" > /tmp/fshare-backup.json
fi
echo "$(date "+%F %T") $MSG" >> /tmp/fshare-backup.log
echo "$MSG"
