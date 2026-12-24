#!/bin/sh
# Forced SSH command. No shell, forwarding, arbitrary arguments or secret output.
exec sudo -n /usr/local/sbin/sureimports-brevo-release "${SSH_ORIGINAL_COMMAND:-}"
