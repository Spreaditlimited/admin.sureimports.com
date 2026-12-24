"""One-time private initialization through the restricted SSH channel."""
import json
import os
import re
import sys

values = json.loads(sys.stdin.read(8193))
key = values.get("apiKey", "")
token = values.get("token", "")
if not re.fullmatch(r"[A-Za-z0-9_-]{30,512}", key) or not re.fullmatch(r"[a-f0-9]{64}", token):
    raise SystemExit("Invalid private relay settings")
path = "/etc/sureimports-brevo-relay/runtime.env"
fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w") as target:
    target.write("BREVO_API_KEY=" + key + "\nBREVO_RELAY_TOKEN=" + token + "\n")
print("Private relay settings initialized; values are not displayed.")
