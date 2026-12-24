# Sure Imports Brevo relay

Prepared locally, not deployed. No credentials belong in this directory or Git.

## Verified VPS facts (24 December 2026)

- Hostinger VPS 539810: Ubuntu 24.04, IPv4 and observed outbound IPv4 `195.35.29.41`.
- Existing `resclub-proxy.service` runs from `/opt/resclub-proxy` on port 8080.
- Docker and Nginx are already running; n8n has an existing HTTPS site.
- No existing Git checkout was found under `/opt` or `/srv` (depth three).
- Inspection was read-only. Existing services and their credentials were not changed.

## Deployment design

Use Hostinger Docker Manager's **Compose from URL / Git integration**, with the
Compose URL pinned to the owner's approved full Git commit. `compose.yaml` builds
the relay from that same Git commit, not an uploaded working tree. A private
repository requires Hostinger's authorized repository connection; never place a
GitHub token in the Compose URL. If that connection is unavailable, stop and
resolve it rather than uploading source manually.

The new container binds only `127.0.0.1:8081`. It uses a non-root container user,
read-only filesystem and bounded resources. The existing port 8080 proxy, n8n,
database, SSH configuration and firewall are outside this deployment's scope.

Provision `brevo-relay.sureimports.com` with an A record to the verified VPS IPv4
and a valid TLS certificate. Add the separate Nginx site using the example;
validate Nginx configuration before reloading it. Do not replace the existing
n8n site. The application endpoint is `/v1/brevo`; `/health` reports the revision.

## Private environment settings

Hostinger project settings:

- `BREVO_RELAY_COMMIT`: exact approved 40-character Git SHA.
- `BREVO_API_KEY`: the existing Sure Imports Brevo key, stored privately.
- `BREVO_RELAY_TOKEN`: independently generated random secret, at least 32 characters.

Admin Vercel production settings, only after the relay passes readiness checks:

- `BREVO_RELAY_URL=https://brevo-relay.sureimports.com/v1/brevo`
- `BREVO_RELAY_TOKEN`: the same private relay secret.

The admin remains on its existing transport until both relay settings are
configured. Once configured, it fails closed on a relay error; it does not fall
back to dynamic Vercel egress. A missing or invalid half-configuration is rejected.
The Brevo key can be removed from the admin after successful cutover verification.

## Scope and safety

Only the current integration's contact/list operations, sender verification,
account read and transactional email endpoint are permitted. The upstream host
is fixed; redirects, arbitrary URLs and destructive routes are rejected. Email
sending is restricted to the configured sender. No payloads, recipient addresses,
API keys or authorization headers are logged. Outbound HTTPS uses IPv4 explicitly.
The relay does not retry requests, so an uncertain email delivery is not silently
submitted twice. Existing application eligibility and suppression checks remain
in the admin.

## Release and verification

1. Obtain owner approval for this specific relay/admin release before pushing.
2. Reconcile live commits, commit intended source, push Git and deploy the relay
   through Hostinger's Git integration at the approved SHA.
3. Configure HTTPS and the private relay settings. Confirm public port 8081 is
   closed and `/health` returns the approved revision.
4. Authorize only the verified VPS IPv4 in Brevo, keeping unknown-IP blocking on.
   Authorization is a separate security-sensitive action requiring confirmation.
5. Run an authenticated **read-only** `/account` request through the relay. Do not
   print the response or send a campaign as a smoke test.
6. Configure the admin relay settings and release committed admin code through
   its Vercel Git integration. Verify scheduled contact sync succeeds, preserves
   exclusions and produces no new dynamic-IP alerts over subsequent runs.
7. Any test email needs an explicitly named recipient. Do not replay campaign
   sends, change list membership manually or rotate keys as part of a smoke test.

For rollback, deploy the previously approved Git revision through the same
integration. Reverting to direct Vercel traffic reintroduces the IP problem; do
not disable Brevo IP protection as an automatic fallback.

Run `node --test ops/brevo-relay/server.test.mjs` locally. Tests use a fake upstream
and fake credentials; no Brevo API or email-send request is made.
