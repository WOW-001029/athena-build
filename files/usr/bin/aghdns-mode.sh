#!/bin/sh
# 按「OpenClash 内核 DNS(7874) 是否处于 LISTEN」自动切换 AdGuard Home 上游。
#   在监听 -> 上游 = 127.0.0.1:7874（fake-ip，国外走代理）
#   没监听 -> 上游 = 原国内 DoH/明文列表（加速 + 净化照常）
# 由 /etc/init.d/aghdns 每 60 秒调用一次；状态没变时只读 /proc，不动文件。
CONF=/etc/AdGuardHome.yaml
CLASH=/etc/libtv/agh-upstream-clash.txt
LOCAL=/etc/libtv/agh-upstream-local.txt
STATE=/tmp/aghdns.mode
LOG=/tmp/aghdns.log

[ -f "$CONF" ] || exit 0

logmsg() {
	echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"
	[ "$(wc -l < "$LOG" 2>/dev/null || echo 0)" -gt 400 ] && tail -n 200 "$LOG" > "$LOG.t" && mv "$LOG.t" "$LOG"
}

# 严格判定：只认 LISTEN(0A) 且本地端口 = 7874(0x1EC2)，避免把「出站连接的临时端口 7874」误判
is_clash_dns() {
	awk '$2 ~ /:1EC2$/ && $4 == "0A" {found=1; exit} END{exit !found}' /proc/net/tcp /proc/net/tcp6 2>/dev/null
}

apply_src() {
	awk -v blk="$1" '
		BEGIN { while ((getline line < blk) > 0) new = new line "\n" }
		/^  upstream_dns:/ { print; printf "%s", new; skip = 1; next }
		skip && /^  upstream_dns_file:/ { skip = 0 }
		skip { next }
		{ print }
	' "$CONF" > /tmp/agh.yaml.new 2>/dev/null || return 1
	[ -s /tmp/agh.yaml.new ] || return 1
	cmp -s /tmp/agh.yaml.new "$CONF" && return 0
	cp "$CONF" "/tmp/AdGuardHome.yaml.bak"
	cp /tmp/agh.yaml.new "$CONF"
	/etc/init.d/AdGuardHome restart >/dev/null 2>&1
	return 0
}

dns_ok() {
	nslookup www.baidu.com 127.0.0.1#5000 >/dev/null 2>&1
}

mode=local
is_clash_dns && mode=clash

prev=""
[ -f "$STATE" ] && read -r prev < "$STATE"

if [ "$mode" = "$prev" ]; then
	# 状态没变也做一次健康检查：clash 模式下解析不通就回退本地
	if [ "$mode" = "clash" ]; then
		if ! dns_ok; then
			logmsg "clash 模式解析失败，回退本地"
			apply_src "$LOCAL" && echo local > "$STATE"
			sleep 2
			dns_ok && logmsg "回退后解析恢复" || logmsg "回退后仍失败"
		fi
	fi
	exit 0
fi

if [ "$mode" = "clash" ]; then
	apply_src "$CLASH" || exit 0
	echo clash > "$STATE"
	logmsg "switched to clash"
	sleep 2
	dns_ok || { logmsg "clash 模式解析失败，回退本地"; apply_src "$LOCAL"; echo local > "$STATE"; }
else
	apply_src "$LOCAL" || exit 0
	echo local > "$STATE"
	logmsg "switched to local"
fi
exit 0
