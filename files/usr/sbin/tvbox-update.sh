#!/bin/sh
# TVBox 订阅自动更新（路由器本地执行，用 curl-impersonate 过 TLS 指纹校验）
# 源站只放行真实浏览器的 JA3，普通 curl 会被 RST，故用 /usr/bin/curlci/curl_chrome131
set -u
BASE="${TVBOX_BASE:-https://qist.wyfc.qzz.io}"
OUT=/www/tvbox
CURL=/usr/bin/curlci/curl_chrome131
TMP=/tmp/tvbox.$$
LOG=/tmp/tvbox-sync.log
log() { echo "$(date '+%F %T') $*" >>"$LOG"; }

mkdir -p "$OUT" /tmp/tvboxtmp
cd /tmp/tvboxtmp || exit 1

# 1) 抓订阅 JSON
code=$("$CURL" -sS -o sub.json -w '%{http_code}' "$BASE/fty.json" 2>>"$LOG")
if [ "$code" != "200" ]; then log "FAIL json code=$code"; rm -f sub.json; exit 1; fi
if ! head -c 1 sub.json | grep -q '{'; then log "FAIL json not json"; exit 1; fi

# 2) 从 JSON 里取 spider 相对路径与声明 md5
spider=$(sed -n 's/.*"spider"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' sub.json | head -1)
rel=${spider%%;*}                 # ./jar/fan.txt
want=$(echo "$spider" | sed -n 's/.*;md5;\([0-9a-fA-F]*\).*/\1/p')
[ -n "$rel" ] || { log "FAIL no spider field"; exit 1; }
case "$rel" in http*) jail="$rel" ;; *) jail="${BASE%/}/${rel#./}" ;; esac

# 3) 抓 jar 到临时文件并校验 md5
code=$("$CURL" -sS -o fan.jar.new -w '%{http_code}' "$jail" 2>>"$LOG")
[ "$code" = "200" ] || { log "FAIL jar code=$code url=$jail"; exit 1; }
got=$(md5sum fan.jar.new | cut -d' ' -f1)
if [ -n "$want" ] && [ "$got" != "$want" ]; then
  log "FAIL md5 mismatch want=$want got=$got"; exit 1
fi

# 4) 改写 spider 为本地绝对地址（客户端不支持相对路径）
sed "s#\"spider\"[[:space:]]*:[[:space:]]*\"[^\"]*\"#\"spider\": \"http://192.168.100.1/tvbox/fan.jar;md5;$got\"#" \
    sub.json > fty.new
grep -q '192.168.100.1/tvbox/fan.jar' fty.new || { log "FAIL rewrite"; exit 1; }

# 5) 原子替换（内容有变化才动，避免缓存失效）
changed=0
if ! cmp -s fan.jar.new "$OUT/fan.jar"; then mv fan.jar.new "$OUT/fan.jar"; changed=1; fi
if ! cmp -s fty.new "$OUT/fty.json"; then mv fty.new "$OUT/fty.json"; changed=1; fi
chmod 644 "$OUT/fan.jar" "$OUT/fty.json" 2>/dev/null
log "OK code=$code jar=$got changed=$changed sites=$(grep -o '"key"' "$OUT/fty.json" | wc -l)"
rm -rf /tmp/tvboxtmp/sub.json /tmp/tvboxtmp/fty.new
exit 0
