#!/bin/bash
# Run once as root from an owner-approved, committed Git release.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
if [[ $EUID != 0 || $# != 1 || ! "$1" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ .*)?$ ]]; then
  echo 'Usage: bootstrap.sh "ssh-ed25519 PUBLIC_KEY [comment]"' >&2; exit 64
fi
command -v docker >/dev/null
command -v git >/dev/null
docker compose version >/dev/null
user=sureimports-brevo-deploy
home=/var/lib/sureimports-brevo-deploy
if ! id "$user" >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "$home" --shell /bin/sh "$user"
fi
install -d -m 0755 /opt/sureimports-brevo-relay /usr/local/lib/sureimports-brevo-relay
install -d -m 0700 /etc/sureimports-brevo-relay
install -m 0755 "$(dirname "$0")/deploy-command.sh" /usr/local/sbin/sureimports-brevo-command
install -m 0755 "$(dirname "$0")/release.sh" /usr/local/sbin/sureimports-brevo-release
install -m 0644 "$(dirname "$0")/configure.py" /usr/local/lib/sureimports-brevo-relay/configure.py
install -d -m 0700 -o "$user" -g "$user" "$home/.ssh"
if [[ -e "$home/.ssh/authorized_keys" ]]; then echo 'Existing deployment key found; refusing to overwrite.' >&2; exit 1; fi
printf 'restrict,command="/usr/local/sbin/sureimports-brevo-command" %s\n' "$1" > "$home/.ssh/authorized_keys"
chown "$user:$user" "$home/.ssh/authorized_keys"
chmod 0600 "$home/.ssh/authorized_keys"
printf '%s ALL=(root) NOPASSWD: /usr/local/sbin/sureimports-brevo-release\n' "$user" > /etc/sudoers.d/sureimports-brevo-relay
chmod 0440 /etc/sudoers.d/sureimports-brevo-relay
visudo -cf /etc/sudoers.d/sureimports-brevo-relay
printf 'Restricted relay deployment account configured.\n'
