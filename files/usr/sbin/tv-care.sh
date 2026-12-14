#!/bin/sh
# tv-care — 每日巡检：清缓存、拉起挂掉的服务、修复 alist 存储
rm -f /tmp/tvimg/* /tmp/tvpcache/* /tmp/tvprobe/* 2>/dev/null
[ -d /srv/media/.cache/tvpcache ] && find /srv/media/.cache/tvpcache -type f -mmin +1440 -delete 2>/dev/null

for s in alist pansou nginx-fanchm stunnel-alist-dav lucky cloudflared AdGuardHome aghdns; do
  [ -x /etc/init.d/$s ] || continue
  if ! /etc/init.d/$s status >/dev/null 2>&1; then
    /etc/init.d/$s start >/dev/null 2>&1
    echo "$(date '+%F %T') 拉起 $s" >>/tmp/tv-care.log
  fi
done

. /etc/libtv/ya.conf 2>/dev/null
TK=$(curl -s --max-time 8 -H "Content-Type: application/json" -d "{\"username\":\"$USER\",\"password\":\"$PASS\"}" http://127.0.0.1:5244/api/auth/login | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
if [ -n "$TK" ]; then
  if curl -s --max-time 8 -H "Authorization: $TK" http://127.0.0.1:5244/api/admin/storage/list | grep -q '"status":"error'; then
    /etc/init.d/alist restart >/dev/null 2>&1
    echo "$(date '+%F %T') 存储异常，已重启 alist" >>/tmp/tv-care.log
  fi
fi
echo "$(date '+%F %T') ok" >>/tmp/tv-care.log
