#!/bin/sh
# 采集公开网盘资源索引（GitHub 上有人持续维护的仓库）→ 本地索引
# 输出：/srv/media/.ya/panidx.tsv   字段：title \t pan \t url \t ctime
REPOS="scenlinx/pan-resources"
IDX=/srv/media/.ya/panidx.tsv
RAW=/tmp/panidx.raw
mkdir -p /srv/media/.ya

if [ "$SKIP_DL" = "1" ] && [ -s "$RAW" ]; then
	echo "reuse cached raw ($(wc -c < "$RAW") bytes)"
else
	: > "$RAW"
	for R in $REPOS; do
		FILES=$(curl -s -m 30 "https://api.github.com/repos/$R/git/trees/HEAD?recursive=1" \
			| tr ',' '\n' | grep -o '"path": *"[^"]*\.md"' | cut -d'"' -f4 | head -20)
		for F in $FILES; do
			curl -sL -m 240 "https://ghproxy.net/https://raw.githubusercontent.com/$R/HEAD/$F" >> "$RAW" && printf '\n' >> "$RAW"
		done
	done
	echo "raw bytes: $(wc -c < "$RAW")"
fi

TODAY=$(date '+%Y-%m-%d')
awk -v today="$TODAY" '
function trim(s) { gsub(/^[[:space:]　]+/, "", s); gsub(/[[:space:]　]+$/, "", s); return s }
function pan(u) {
	if (u ~ /pan\.quark\.cn/) return "quark";
	if (u ~ /alipan\.com|aliyundrive\.com/) return "aliyun";
	if (u ~ /pan\.baidu\.com/) return "baidu";
	if (u ~ /115\.com/) return "115";
	if (u ~ /123pan\.com|123684\.com/) return "123pan";
	if (u ~ /caiyun\.139\.com/) return "139";
	return "";
}
BEGIN { pending = ""; name = "" }
{
	line = $0
	if (line ~ /^[[:space:]]*$/) next
	i = index(line, "：")
	off = 3
	if (i == 0) { i = index(line, ":"); off = 1 }
	if (i > 0) {
		head = substr(line, 1, i + off - 1)
		val = trim(substr(line, i + off))
		if (head ~ /名称|标题|片名|资源名称/) { name = val; pending = val; next }
		if (head ~ /描述|简介|大小|格式|类型|标签|来源/) { next }
	}
	if (match(line, /https?:\/\/[^[:space:]|()<>，。、]*/)) {
		u = substr(line, RSTART, RLENGTH)
		sub(/[)\]}>，。、]+$/, "", u)
		p = pan(u)
		if (p == "") { pending = trim(line); next }
		pre = trim(substr(line, 1, RSTART - 1))
		gsub(/[|｜]/, " ", pre)
		pre = trim(pre)
		if (name != "") t = name;
		else if (pre ~ /^(夸克|阿里|百度|115|123|天翼|移动|迅雷)/ || pre == "" || pre == "-") t = pending; else t = pre
		t = trim(t)
		gsub(/\t/, " ", t)
		if (t == "" || t == u) t = "未命名资源"
		key = p "|" u
		if (seen[key]++) next
		printf "%s\t%s\t%s\t%s\n", t, p, u, today
		if (pre ~ /^(夸克|阿里|百度|115|123|天翼|移动|迅雷)/) next
		pending = line
		next
	}
	pending = trim(line)
}' "$RAW" > "$IDX.new"

N=$(wc -l < "$IDX.new")
if [ "$N" -gt 50 ]; then
	mv "$IDX.new" "$IDX"
	echo "index rows: $N"
	cut -f2 "$IDX" | sort | uniq -c
	echo "-- sample:"
	head -3 "$IDX" | cut -c1-140
else
	echo "too few rows ($N), keep old index"
	rm -f "$IDX.new"
fi
