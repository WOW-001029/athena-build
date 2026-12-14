#!/bin/sh
# tvbox-fetch.sh <name> <url> <file>  —— 抓取一个 TVBox 订阅，落地到 /www/tvbox
# 逻辑：抓 json → 解析 spider(jar) 声明 → 抓 jar 并校验 md5 → 改写 spider 为局域网地址 → 原子替换 → 写 meta
NAME="$1"; URL="$2"; FILE="$3"
WEB=/www/tvbox
DIR=/etc/libtv/tvboxsrc
CURL=/usr/bin/curlci/curl_chrome131
LAN=http://192.168.100.1/tvbox
mkdir -p "$WEB" "$DIR"

ts=$(date "+%Y-%m-%d %H:%M:%S")
tmp="/tmp/tvb.$$.json"

code=$($CURL -sL --max-time 60 -o "$tmp" -w "%{http_code}" "$URL" 2>/dev/null)
size=$(wc -c < "$tmp" 2>/dev/null)
if [ "$code" != "200" ] || [ -z "$size" ] || [ "$size" -lt 200 ]; then
	printf 'STATUS=失败(code=%s)\nUPDATED=%s\nSITES=0\nSIZE=%s\nMD5=\n' "$code" "$ts" "${size:-0}" > "$DIR/$FILE.meta"
	rm -f "$tmp"
	echo "ERR $NAME code=$code"
	exit 1
fi

# 站点数
sites=$(grep -o '"key"[[:space:]]*:' "$tmp" | wc -l)

# spider 声明： "spider":"<path>;md5;<hash>"
sp=$(sed -n 's/.*"spider"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$tmp" | head -1)
jar_ok=0
if [ -n "$sp" ]; then
	jar_path=$(echo "$sp" | cut -d';' -f1)
	jar_md5=$(echo "$sp" | sed -n 's/.*;md5;\([0-9a-fA-F]*\).*/\1/p')
	case "$jar_path" in
		http*) jar_url="$jar_path" ;;
		/*)    jar_url="$(echo "$URL" | sed "s|\(https\?://[^/]*\).*|\1|")$jar_path" ;;
		*)     jar_url="$(echo "$URL" | sed 's|/[^/]*$|/|')$(echo "$jar_path" | sed 's|^\./||')" ;;
	esac
	jar_local="$FILE.jar"
	$CURL -sL --max-time 120 -o "$WEB/$jar_local.tmp" "$jar_url" 2>/dev/null
	jm=$(md5sum "$WEB/$jar_local.tmp" 2>/dev/null | cut -d' ' -f1)
	if [ -n "$jar_md5" ] && [ "$jm" != "$jar_md5" ]; then
		printf 'STATUS=失败(jar md5 不符 期望%s 实际%s)\nUPDATED=%s\nSITES=%s\nSIZE=%s\nMD5=\n' \
			"$jar_md5" "$jm" "$ts" "$sites" "$size" > "$DIR/$FILE.meta"
		rm -f "$tmp" "$WEB/$jar_local.tmp"
		echo "ERR $NAME jar md5 mismatch"
		exit 1
	fi
	mv "$WEB/$jar_local.tmp" "$WEB/$jar_local"
	sed -i "s|\"spider\"[[:space:]]*:[[:space:]]*\"[^\"]*\"|\"spider\":\"$LAN/$jar_local;md5;$jm\"|" "$tmp"
	jar_ok=1
fi

md5=$(md5sum "$tmp" | cut -d' ' -f1)
cp "$tmp" "$WEB/$FILE.tmp" && mv "$WEB/$FILE.tmp" "$WEB/$FILE"
rm -f "$tmp"
fsize=$(wc -c < "$WEB/$FILE")
printf 'STATUS=正常\nUPDATED=%s\nSITES=%s\nSIZE=%s\nMD5=%s\nJAR=%s\n' "$ts" "$sites" "$fsize" "$md5" "$jar_ok" > "$DIR/$FILE.meta"
echo "OK $NAME code=$code sites=$sites jar=$jar_ok"
