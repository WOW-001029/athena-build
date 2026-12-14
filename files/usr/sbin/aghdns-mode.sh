#!/bin/sh
# AdGuard Home 上游 DNS 随 OpenClash 状态自动切换 + dnsmasq 保底
#   OpenClash 运行（mihomo DNS 7874 在听） -> 上游走 127.0.0.1:7874（fake-ip 分流生效）
#   OpenClash 停止                          -> 恢复原始 DoH 上游（agh-upstream-local.txt）
#   /lan/ /local/ /arpa/ 等本地域名         -> 始终交给 dnsmasq(127.0.0.1:5000) 解析
#   AGH 未运行（53 没人听）                 -> 把 dnsmasq 提回 53 端口做保底，AGH 恢复后自动退回 5000
YAML=/etc/adguardhome/adguardhome.yaml
LOCAL=/etc/libtv/agh-upstream-local.txt
CLASH=/etc/libtv/agh-upstream-clash.txt
STATE=/tmp/aghdns.mode
FB=/tmp/agh.fallback

[ -f "$YAML" ] || exit 0
[ -f "$LOCAL" ] || exit 0
[ -f "$CLASH" ] || exit 0

clash_up() {
  netstat -lnup 2>/dev/null | grep -q ':7874'
}

agh_up() {
  pidof AdGuardHome >/dev/null 2>&1
}

dp_set_port() {
  [ "$(uci -q get dhcp.@dnsmasq[0].port)" = "$1" ] && return 0
  uci -q set dhcp.@dnsmasq[0].port="$1"
  uci -q commit dhcp
  /etc/init.d/dnsmasq restart >/dev/null 2>&1
  echo "$(date '+%F %T') dnsmasq 端口 -> $1" >> /tmp/aghdns.log
}

# ---- 保底：AGH 挂了就让 dnsmasq 顶上 53 ----
if agh_up; then
  [ -f "$FB" ] && { rm -f "$FB"; dp_set_port 5000; }
else
  [ -f "$FB" ] || { : > "$FB"; dp_set_port 53; }
fi

if clash_up; then MODE=clash; SRC=$CLASH; else MODE=local; SRC=$LOCAL; fi

if [ "$(cat $STATE 2>/dev/null)" = "$MODE" ]; then
  exit 0
fi

awk -v src="$SRC" '
  /^  upstream_dns:/ {
    print "  upstream_dns:"
    while ((getline line < src) > 0) print line
    close(src)
    skip=1; next
  }
  skip && /^    - / {next}
  skip {skip=0}
  {print}
' "$YAML" > "$YAML.new"

if ! grep -q "^  upstream_dns:" "$YAML.new"; then rm -f "$YAML.new"; exit 1; fi
mv "$YAML.new" "$YAML"
echo "$MODE" > "$STATE"
echo "$(date '+%F %T') 切换上游 -> $MODE" >> /tmp/aghdns.log
/etc/init.d/AdGuardHome restart >/dev/null 2>&1
exit 0
