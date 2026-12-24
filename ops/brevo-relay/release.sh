#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
base=/opt/sureimports-brevo-relay
settings=/etc/sureimports-brevo-relay/runtime.env
if [[ "${1:-}" == configure ]]; then
  exec python3 /usr/local/lib/sureimports-brevo-relay/configure.py
fi
if [[ ! "${1:-}" =~ ^deploy\ ([a-f0-9]{40})$ ]]; then
  echo 'Only an approved Git commit deployment is supported.' >&2; exit 64
fi
revision="${BASH_REMATCH[1]}"
exec 9>/var/lock/sureimports-brevo-relay.lock
flock -w 120 9
test -s "$settings"
if [[ ! -d "$base/repository/.git" ]]; then
  git clone --no-checkout https://github.com/Spreaditlimited/admin.sureimports.com.git "$base/repository"
fi
cd "$base/repository"
git fetch --no-tags origin main
git merge-base --is-ancestor "$revision" origin/main
git checkout --detach "$revision"
export BREVO_RELAY_COMMIT="$revision"
docker compose --project-name sureimports-brevo-relay --env-file "$settings" -f ops/brevo-relay/compose.yaml up --detach --build --wait --wait-timeout 90
curl --fail --silent http://127.0.0.1:8081/health | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") and d.get("revision")==sys.argv[1]; print("Relay healthy at Git commit "+sys.argv[1])' "$revision"
