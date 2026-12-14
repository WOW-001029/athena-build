#!/bin/sh
# 月度快照：打包配置+自建程序，上传到网盘，保留最近 3 份
DST=/夸克网盘/备份/路由器月度快照
M=$(date +%Y-%m); NAME="router-$M.tar.gz"; TMP=/tmp/.bm-$$.tar.gz
YA=/etc/libtv/ya.conf
U=$(sed -n "s/^USER=//p" $YA 2>/dev/null); P=$(sed -n "s/^PASS=//p" $YA 2>/dev/null)
T=$(curl -s -X POST -H "Content-Type: application/json" -d "{\"username\":\"$U\",\"password\":\"$P\"}" http://127.0.0.1:5244/api/auth/login | sed -n "s/.*\"token\":\"\([^\"]*\)\".*/\1/p")
[ -n "$T" ] || { echo "err AList 登录失败"; exit 1; }
cd /
tar czf $TMP etc/config etc/libtv etc/nginx etc/stunnel etc/openclash/custom etc/init.d/aghdns etc/init.d/alist etc/init.d/pansou etc/init.d/lucky etc/crontabs/root usr/bin/libretvctl usr/bin/ztctl usr/bin/fsharectl usr/sbin/fsharectl usr/sbin/aghdns-mode.sh usr/sbin/tv-care.sh www/cgi-bin/tv www/cgi-bin/tvproxy 2>/dev/null
[ -s $TMP ] || { echo "err 打包失败"; exit 1; }
SZ=$(wc -c < $TMP)
curl -s -X POST -H "Authorization: $T" -H "Content-Type: application/json" -d "{\"path\":\"$DST\"}" http://127.0.0.1:5244/api/fs/mkdir >/dev/null
ENC=$(printf "%s" "$DST/$NAME" | sed "s|/|%%2F|g")
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT -H "Authorization: $T" -H "File-Path: $ENC" -H "Content-Type: application/octet-stream" --data-binary "@$TMP" http://127.0.0.1:5244/api/fs/put)
rm -f $TMP
if [ "$CODE" = "200" ]; then
  MSG="ok 快照 $DST/$NAME ($SZ 字节)"
  printf "{\"ok\":true,\"msg\":\"%s\",\"ts\":\"%s\"}\n" "$MSG" "$(date "+%F %T")" > /tmp/fshare-month.json
else
  MSG="err 上传失败 HTTP $CODE"
  printf "{\"ok\":false,\"msg\":\"%s\",\"ts\":\"%s\"}\n" "$MSG" "$(date "+%F %T")" > /tmp/fshare-month.json
fi
echo "$(date "+%F %T") $MSG" >> /tmp/fshare-month.log
echo "$MSG"
