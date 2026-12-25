#!/usr/bin/env bash
# Deploy the already-built ./dist to the live Hostinger site.
#
#   npm run build && bash scripts/deploy-hostinger.sh
#
# Safe by construction:
#   1. refuses to ship if dist contains anything but the public anon key
#   2. uploads outside the web root and verifies the sha256
#   3. takes a tarball backup AND keeps the previous folder for instant rollback
#   4. swaps by renaming (atomic) and rolls back by itself if the swap fails
#   5. verifies the LIVE site serves the new build before saying "done"
#
# Rollback:  ssh ... 'cd ~/domains/aflix.co.in/public_html && mv borofirst borofirst-bad && mv ~/backups/borofirst-prev-<TS> borofirst'
# The database is NOT touched by this script.
set -euo pipefail

HOST=u481271067@82.25.106.239
PORT=65002
KEY="$HOME/.ssh/hostinger_daksh"
SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -p "$PORT")
SCP=(scp -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -P "$PORT")
LIVE_URL=https://borofirst.aflix.co.in
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

[ -f dist/index.html ] || { echo "dist/ is missing — run: npm run build"; exit 1; }

echo "1/6 secret scan"
python - <<'PY'
import re, base64, json, pathlib, sys
roles, bad = set(), []
for f in pathlib.Path("dist").rglob("*"):
    if not f.is_file() or f.suffix not in (".js", ".html", ".css", ".json", ".webmanifest"):
        continue
    t = f.read_text(encoding="utf-8", errors="ignore")
    for m in re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", t):
        pl = m.split(".")[1]; pl += "=" * (-len(pl) % 4)
        roles.add(json.loads(base64.urlsafe_b64decode(pl)).get("role"))
    for n in ("SERVICE_ROLE_KEY", "service_role", "postgres://", "postgresql://"):
        if n in t:
            bad.append((n, f.name))
if roles - {"anon"} or bad:
    print("REFUSING TO DEPLOY — secret material in dist:", roles, bad); sys.exit(1)
print("   ok — only the public anon key is embedded")
PY

echo "2/6 package"
mkdir -p release
python - <<'PY'
import zipfile, pathlib
root = pathlib.Path("dist"); out = pathlib.Path("release/2-UPLOAD-THIS-dist.zip")
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(root.rglob("*")):
        if f.is_file() and f.name != ".git-keep":
            z.write(f, f.relative_to(root).as_posix())
names = zipfile.ZipFile(out).namelist()
assert ".htaccess" in names and "index.html" in names, "zip is missing index.html or .htaccess"
assert not any("\\" in n for n in names), "zip has backslash paths"
print(f"   ok — {len(names)} files")
PY

echo "3/6 upload + verify checksum"
"${SCP[@]}" release/2-UPLOAD-THIS-dist.zip "$HOST:~/borofirst_dist_new.zip" >/dev/null
LOCAL_SUM=$(sha256sum release/2-UPLOAD-THIS-dist.zip | cut -d' ' -f1)

echo "4/6 backup + atomic swap"
"${SSH[@]}" "$HOST" "set -e
[ \"\$(sha256sum ~/borofirst_dist_new.zip | cut -d' ' -f1)\" = '$LOCAL_SUM' ] || { echo 'checksum mismatch — abort'; exit 1; }
TS=\$(date +%Y%m%d-%H%M%S); WEB=~/domains/aflix.co.in/public_html; STAGE=~/borofirst_stage_\$TS
tar czf ~/backups/borofirst-before-\$TS.tar.gz -C \$WEB borofirst
mkdir -p \$STAGE && unzip -q -o ~/borofirst_dist_new.zip -d \$STAGE
test -f \$STAGE/index.html && test -f \$STAGE/.htaccess
N=\$(find \$STAGE -type f | wc -l); [ \"\$N\" -ge 100 ] || { echo \"only \$N files staged — abort\"; exit 1; }
find \$STAGE -type d -exec chmod 755 {} \\; ; find \$STAGE -type f -exec chmod 644 {} \\;
mv \$WEB/borofirst ~/backups/borofirst-prev-\$TS
if mv \$STAGE \$WEB/borofirst; then echo \"   swapped; previous kept at ~/backups/borofirst-prev-\$TS\"; else mv ~/backups/borofirst-prev-\$TS \$WEB/borofirst; echo 'swap failed — rolled back'; exit 1; fi
rm -f ~/borofirst_dist_new.zip; echo \$TS > ~/backups/.borofirst_last_ts
echo \"   world-writable files: \$(find \$WEB/borofirst -perm -o+w | wc -l)\""

echo "5/6 verify the live site serves this build"
NEW=$(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' dist/index.html | head -1)
LIVE=""
for i in 1 2 3 4 5; do
  LIVE=$(curl -s -m 20 "$LIVE_URL/?v=$RANDOM" | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1 || true)
  [ "$LIVE" = "$NEW" ] && break; sleep 3
done
echo "   local $NEW | live $LIVE"
[ "$LIVE" = "$NEW" ] || { echo "LIVE SITE DOES NOT SERVE THE NEW BUILD — investigate / roll back"; exit 1; }

echo "6/6 route check"
for p in / /dashboard /partner/register /legal/privacy-policy; do
  printf "   %-24s %s\n" "$p" "$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$LIVE_URL$p")"
done
echo "DEPLOYED ✓  $LIVE_URL"
