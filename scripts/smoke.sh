#!/usr/bin/env bash
#
# End-to-end smoke test against a running dev server.
#
# Checks the API surface a browser session actually exercises: auth, the
# template catalogue, the resume lifecycle, section rules, GitHub's
# unconfigured behaviour, cross-user isolation, and rendering.
#
# Requires the server running with the local auth bypass:
#   server/.env   DJANGO_DEBUG=True, DEV_AUTH_BYPASS=True
#   python manage.py runserver
#
# Usage: bash scripts/smoke.sh
#
set -u
B=${ORBIT_API:-http://127.0.0.1:8001}
A="Authorization: Bearer dev:arnav"
J="Content-Type: application/json"
pass=0; fail=0
chk() { # name expected actual
  if [ "$2" = "$3" ]; then echo "  PASS  $1"; pass=$((pass+1)); else echo "  FAIL  $1 (expected $2, got $3)"; fail=$((fail+1)); fi
}
code() { curl -s -o /dev/null -w "%{http_code}" "$@"; }

echo "AUTH"
chk "anonymous list is refused"        401 "$(code $B/api/resumes/)"
chk "dev token is accepted"            200 "$(code -H "$A" $B/api/resumes/)"
chk "refine endpoint is closed"        401 "$(code -X POST -H "$J" -d '{"user_input":"x"}' $B/api/resume-renderer/key_projects/)"

echo "CATALOGUE"
chk "templates list"                   200 "$(code -H "$A" $B/api/resumes/templates/)"
chk "themes filtered by family"        200 "$(code -H "$A" "$B/api/resumes/themes/?family=iitb")"

echo "RESUME LIFECYCLE"
RID=$(curl -s -X POST -H "$A" -H "$J" -d '{"title":"Smoke","template_key":"iitb-general","visual_theme_key":"iitb-classic","pages":1,"config_override":{}}' $B/api/resumes/ | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
chk "create returns an id"             yes "$([ -n "$RID" ] && echo yes || echo no)"
chk "detail fetch"                     200 "$(code -H "$A" $B/api/resumes/$RID/)"
chk "incompatible theme is refused"    400 "$(code -X POST -H "$A" -H "$J" -d '{"title":"X","template_key":"iitb-general","visual_theme_key":"external-standard","pages":1,"config_override":{}}' $B/api/resumes/)"

SEC=$(curl -s -H "$A" $B/api/resumes/$RID/ | python3 -c 'import json,sys
d=json.load(sys.stdin)
print(next(s["id"] for s in d["sections"] if s["section_type"]["key"]=="key_projects"))')
EID=$(curl -s -X POST -H "$A" -H "$J" -d '{"raw_input":"orbit","content":{"title":"Orbit","organization":"DevCom","summary":"Resume builder","timeline":"2026","bullets":["Built the pipeline"]}}' $B/api/resumes/$RID/sections/$SEC/entries/ | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
STATUS=$(curl -s -H "$A" $B/api/resumes/$RID/ | python3 -c 'import json,sys
d=json.load(sys.stdin)
s=next(s for s in d["sections"] if s["section_type"]["key"]=="key_projects")
print(s["entries"][0]["generation_status"])')
chk "entry with content is renderable" done "$STATUS"

echo "SECTIONS"
EDU=$(curl -s -H "$A" $B/api/resumes/$RID/ | python3 -c 'import json,sys
d=json.load(sys.stdin)
print(next(s["id"] for s in d["sections"] if s["section_type"]["key"]=="education"))')
chk "required section is protected"    400 "$(code -X DELETE -H "$A" $B/api/resumes/$RID/sections/$EDU/)"
chk "duplicate section is refused"     400 "$(code -X POST -H "$A" -H "$J" -d '{"section_type_key":"courses"}' $B/api/resumes/$RID/sections/)"

echo "GITHUB (unconfigured)"
chk "status reports unconfigured"      200 "$(code -H "$A" $B/api/resume-renderer/github/status/)"
chk "connect returns 503"              503 "$(code -H "$A" $B/api/resume-renderer/github/connect/)"

echo "ISOLATION"
chk "another user cannot read it"      404 "$(code -H "Authorization: Bearer dev:someoneelse" $B/api/resumes/$RID/)"

echo "RENDER"
chk "render compiles a PDF"            200 "$(code -X POST -H "$A" $B/api/resumes/$RID/render/)"

echo "SHARING, HISTORY, AI USAGE"
TOK=$(curl -s -X POST -H "$A" -H "$J" -d '{"expires_in_days":7}' $B/api/resumes/$RID/share/ | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
chk "share link created"               yes "$([ -n "$TOK" ] && echo yes || echo no)"
chk "anyone with the link can read"    200 "$(code $B/api/shared/$TOK/)"
chk "reviewer can comment"             201 "$(code -X POST -H "$J" -d '{"name":"Senior","text":"Add a number"}' $B/api/shared/$TOK/comments/)"
chk "owner sees the comment"           1   "$(curl -s -H "$A" $B/api/resumes/$RID/share/ | python3 -c 'import json,sys;print(len(json.load(sys.stdin)["comments"]))')"
chk "turned-off link is gone"          404 "$(curl -s -o /dev/null -X DELETE -H "$A" $B/api/resumes/$RID/share/; code $B/api/shared/$TOK/)"
chk "version history lists"            200 "$(code -H "$A" $B/api/resumes/$RID/versions/)"
chk "AI usage reports"                 200 "$(code -H "$A" $B/api/resumes/ai-usage/)"
chk "file upload needs a file"         400 "$(code -X POST -H "$A" $B/api/resumes/import/extract/)"

echo
echo "  $pass passed, $fail failed"
curl -s -X DELETE -H "$A" $B/api/resumes/$RID/ -o /dev/null
