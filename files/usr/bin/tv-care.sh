#!/bin/sh
# tv-care — 夜间维护：清过期缓存、抑制无谓写入、刷盘
CACHE=/tmp/tvcache
PAN=/srv/media/.pansou
PCACHE=/tmp/pansou-cache
LOG=/tmp/tv-care.log

echo "$(date '+%F %T') start" >> "$LOG"

# 1) 网关各类缓存：删 7 天没被访问的文件
[ -d "$CACHE" ] && find "$CACHE" -type f -atime +7 -delete 2>/dev/null

# 2) 单个目录保留最近 200 个文件（防止暴涨）
for d in "$CACHE/tvimg" "$CACHE/tvprobe" "$CACHE/tvcast" "$CACHE/tvdouban" "$CACHE/pansearch" "$CACHE/tvpcache"; do
	[ -d "$d" ] || continue
	ls -t "$d" 2>/dev/null | tail -n +201 | while read -r f; do rm -f "$d/$f"; done
done

# 3) pansou 检索缓存：超过 24 小时的全清（它自己也有 TTL，这里兜底）
[ -d "$PCACHE" ] && find "$PCACHE" -type f -mmin +1440 -delete 2>/dev/null

# 4) 清理过大的运行日志（都在内存盘，重启即清，这里只是防止单日跑满）
for f in /tmp/alist.log /tmp/aghdns.log /tmp/cf-ddns.log /tmp/tv-care.log; do
	[ -f "$f" ] || continue
	sz=$(wc -c < "$f" 2>/dev/null)
	[ "${sz:-0}" -gt 5242880 ] && : > "$f"
done

# 5) 把所有挂起的写入刷到 U 盘，避免长时间堆积
sync

echo "$(date '+%F %T') done" >> "$LOG"
tail -n 200 "$LOG" > /tmp/tv-care.tmp 2>/dev/null && mv /tmp/tv-care.tmp "$LOG"
