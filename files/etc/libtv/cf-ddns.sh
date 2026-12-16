#!/bin/sh
# aorus.290154.xyz 的 AAAA 跟随 PC 的 IPv6 自动更新（2026-11-01）
# 依赖：/etc/libtv/cf.token（Cloudflare API Token，Edit zone DNS）
TOKF=/etc/libtv/cf.token
ZONE=f2d0854f2806d4384736d604bc070a1a
REC=e9581f9363fe40bbac735cf339412a91
NAME=aorus.290154.xyz
MAC='bc:38:98:d9:53:14'
LOG=/tmp/cf-ddns.log

[ -f "$TOKF" ] || { echo "$(date '+%F %T') no token" >> "$LOG"; exit 1; }
TK=$(cat "$TOKF")

# 取当前 LAN 全局前缀（PD 分配的），优先取 PC 在该前缀下的地址
LANPFX=$(ip -6 addr show br-lan 2>/dev/null | sed -n 's/.*inet6 \([23][0-9a-f]*:[0-9a-f]*:[0-9a-f]*:[0-9a-f]*\):.* scope global.*/\1/p' | head -1)
getip() {
	ip -6 neigh | grep -i "$MAC" | awk '{print $1}' | grep -E '^[23][0-9a-f]{3}:' | {
		if [ -n "$LANPFX" ]; then grep -E "^${LANPFX}:"; fi
	} | head -1
}
IP6=$(getip)
if [ -z "$IP6" ]; then
	# 邻居表里没有就主动 ping 一下再查
	ip -6 neigh | grep -i "$MAC" | awk '{print $1}' | while read -r a; do ping6 -c 1 -W 1 "$a" >/dev/null 2>&1; done
	IP6=$(getip)
fi
if [ -z "$IP6" ]; then
	echo "$(date '+%F %T') skip: PC 无全局 IPv6（邻居表未命中）" >> "$LOG"
	exit 0
fi

# 当前记录值
CUR=$(curl -s -m 15 -H "Authorization: Bearer $TK" \
	"https://api.cloudflare.com/client/v4/zones/$ZONE/dns_records/$REC" |
	sed -n 's/.*"content":"\([0-9a-fA-F:]*\)".*/\1/p' | head -1)

if [ "$CUR" = "$IP6" ]; then
	exit 0   # 没变，什么都不做
fi

R=$(curl -s -m 20 -X PUT -H "Authorization: Bearer $TK" -H "Content-Type: application/json" \
	--data "{\"type\":\"AAAA\",\"name\":\"aorus\",\"content\":\"$IP6\",\"ttl\":60,\"proxied\":false,\"comment\":\"aorus-pc-sync\"}" \
	"https://api.cloudflare.com/client/v4/zones/$ZONE/dns_records/$REC")

case "$R" in
	*'"success":true'*) echo "$(date '+%F %T') ok $CUR -> $IP6" >> "$LOG" ;;
	*) echo "$(date '+%F %T') FAIL $CUR -> $IP6 :: $(echo "$R" | head -c 200)" >> "$LOG" ;;
esac
