#!/bin/sh
# ya-quark-save.sh <share-url> [passcode]
# 把夸克网盘分享转存到本机 Alist 已挂载的夸克网盘根目录
URL="$1"; PC="$2"
[ -n "$URL" ] || { echo "err 缺少分享链接"; exit 1; }
PWD_ID=$(echo "$URL" | sed -n 's#.*/s/\([A-Za-z0-9]*\).*#\1#p')
[ -n "$PWD_ID" ] || { echo "err 链接格式不对（应为 https://pan.quark.cn/s/xxxx）"; exit 1; }

. /etc/libtv/ya.conf 2>/dev/null
TK=$(curl -s --max-time 10 -H "Content-Type: application/json" \
  -d "{\"username\":\"$USER\",\"password\":\"$PASS\"}" http://127.0.0.1:5244/api/auth/login \
  | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
[ -n "$TK" ] || { echo "err AList 登录失败"; exit 1; }

SID=$(curl -s --max-time 10 -H "Authorization: $TK" http://127.0.0.1:5244/api/admin/storage/list \
  | tr '{' '\n' | grep '"driver":"Quark"' | sed -n 's/.*"id":\([0-9]*\).*/\1/p' | head -1)
[ -n "$SID" ] || { echo "err 没找到已挂载的夸克网盘存储"; exit 1; }

CK=$(curl -s --max-time 10 -H "Authorization: $TK" "http://127.0.0.1:5244/api/admin/storage/get?id=$SID" \
  | sed -n 's/.*\\"cookie\\":\\"\([^\]*\)\.*/\1/p')
[ -n "$CK" ] || { echo "err 夸克 Cookie 未配置（小雅网盘页可保存）"; exit 1; }

UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
API='https://drive-m.quark.cn/1/clouddrive'
TOK=$(curl -s --max-time 20 -A "$UA" -H "Cookie: $CK" -H 'Content-Type: application/json' \
  -d "{\"pwd_id\":\"$PWD_ID\",\"passcode\":\"$PC\"}" "$API/share/sharepage/token?pr=ucpro&fr=pc")
ST=$(echo "$TOK" | sed -n 's/.*"stoken":"\([^"]*\)".*/\1/p')
[ -n "$ST" ] || { echo "err 取分享令牌失败：$(echo "$TOK" | head -c 100)"; exit 1; }

DET=$(curl -s --max-time 20 -A "$UA" -H "Cookie: $CK" \
  "$API/share/sharepage/detail?pr=ucpro&fr=pc&pwd_id=$PWD_ID&stoken=$ST&pdir_fid=0&force=0&_page=1&_size=50")
NAME=$(echo "$DET" | sed -n 's/.*"file_name":"\([^"]*\)".*/\1/p' | head -1)
FIDS=$(echo "$DET" | tr '{' '\n' | grep -o '"fid":"[^"]*"' | sed 's/"fid":"//;s/"//' | head -50)
FTKS=$(echo "$DET" | tr '{' '\n' | grep -o '"share_fid_token":"[^"]*"' | sed 's/"share_fid_token":"//;s/"//' | head -50)
[ -n "$FIDS" ] || { echo "err 分享内容为空或已失效"; exit 1; }
FL=$(echo "$FIDS" | awk '{printf "%s\"%s\"",(NR>1?",":""),$0}')
TL=$(echo "$FTKS" | awk '{printf "%s\"%s\"",(NR>1?",":""),$0}')

SAVE=$(curl -s --max-time 30 -A "$UA" -H "Cookie: $CK" -H 'Content-Type: application/json' \
  -d "{\"fid_list\":[$FL],\"fid_token_list\":[$TL],\"to_pdir_fid\":\"0\",\"pwd_id\":\"$PWD_ID\",\"stoken\":\"$ST\",\"pdir_fid\":\"0\",\"scene\":\"link\"}" \
  "$API/share/sharepage/save?pr=ucpro&fr=pc")
case "$SAVE" in
  *'"code":0'*) echo "ok ${NAME:-已转存}" ;;
  *already*|*exist*) echo "ok ${NAME:-已转存}（已存在）" ;;
  *) echo "err 转存失败：$(echo "$SAVE" | head -c 110)" ;;
esac
