# Sure Imports Brevo relay

Deployment source is committed. Runtime cutover must be verified separately. No credentials belong in this directory or Git.

## Verified VPS facts (24 December 2026)

- Hostinger VPS 539810: Ubuntu 24.04, IPv4 and observed outbound IPv4 `195.35.29.41`.
- Existing `resclub-proxy.service` runs from `/opt/resclub-proxy` on port 8080.
- Docker and Nginx are already running; n8n has an existing HTTPS site.
- No existing Git checkout was found under `/opt` or `/srv` (depth three).
- Inspection was read-only. Existing services and their credentials were not changed.

## Deployment design

Hostinger's API returned `[VPS:2044]` for the current server: its installed OS
does not support Docker Manager. Do not reinstall the OS or disturb existing
services. The owner approved a **relay-only exception on 24 December 2026**:
GitHub Actions may deploy committed Git source over restricted SSH to this VPS.
Main/admin application releases continue to use Vercel's Git integration.

`.github/workflows/brevo-relay.yml` runs only when explicitly dispatched on main.
It tests the relay, then sends the exact workflow Git SHA to the forced SSH
command. The root-owned release helper accepts only `deploy <40-character SHA>`,
checks that commit belongs to main, checks it out, and builds the isolated relay.
The SSH key cannot open a shell, forward ports or read runtime secrets. A one-time
`configure` command accepts private settings over SSH and refuses overwrites.
GitHub stores only the dedicated deployment key and verified SSH host key.

Bootstrap only from the approved committed source using `bootstrap.sh` and the
public deployment key. Verify the host key directly in the existing VPS console
before adding it to GitHub. Do not run bootstrap again over an existing account.

The new container binds only `127.0.0.1:8081`. It uses a non-root container user,
read-only filesystem and bounded resources. The existing port 8080 proxy, n8n,
database, SSH configuration and firewall are outside this deployment's scope.

Provision `brevo-relay.sureimports.com` with an A record to the verified VPS IPv4
and a valid TLS certificate. Add the separate Nginx site using the example;
validate Nginx configuration before reloading it. Do not replace the existing
n8n site. The application endpoint is `/v1/brevo`; `/health` reports the revision.

## Private environment settings

VPS private runtime settings (root-only `/etc/sureimports-brevo-relay/runtime.env`):

- `BREVO_RELAY_COMMIT`: supplied by the release helper as the exact Git SHA.
- `BREVO_API_KEY`: the existing Sure Imports Brevo key, stored privately.
- `BREVO_RELAY_TOKEN`: independently generated random secret, at least 32 characters.

Admin Vercel production settings, only after the relay passes readiness checks:

- `BREVO_RELAY_URL=https://brevo-relay.sureimports.com/v1/brevo`
- `BREVO_RELAY_TOKEN`: the same private relay secret.

The admin requires both relay settings. It fails closed on a relay error; it
does not fall back to dynamic Vercel egress. A missing or invalid half-configuration is rejected.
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
   through the owner-approved GitHub Actions exception at the approved SHA.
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

## Relay deployment record — 24 December 2026

- GitHub Actions run `51563655973` succeeded at commit
  `fc7c1af01dab9620b43c83656e53454e4d89c96d`.
- HTTPS health returns that exact revision. The container is healthy and binds
  only localhost; public port 8081 is inaccessible.
- A dedicated Nginx site and Let's Encrypt certificate are installed, with
  scheduled certificate renewal and an Nginx renewal reload hook.
- The owner authorized only `195.35.29.41` in Brevo. API unknown-IP blocking
  remains activated. An authenticated read-only account request returned 200;
  an unauthenticated relay request returned 401. No test email was sent.
- Existing n8n and ResellerClub proxy services remained running.
- Admin cutover uses the two production relay variables and the next Git release.

## Scoped application rollout — prepared 27 December 2026

The existing relay is healthy. Recurring alerts were traced to other applications
still making direct provider requests. New application code requires the relay;
the private provider key remains in runtime.env on this VPS only.

`client-policy.mjs` validates unique application tokens and limits writes by
capability, sender, list/folder ownership, campaign prefix, template IDs and exact
webhook callback. Contact writes cannot clear shared suppression flags. The old
Sure Imports token retains its original narrow policy during rollout/rollback.
Metadata logs contain only time, request ID, client ID, operation category,
status and duration. They contain no contact addresses, payloads or credentials.

Private application policy is a JSON array at
`/etc/sureimports-brevo-relay/clients/clients.json`. The root-private parent
prevents host users reading it; the read-only mounted directory allows the
non-root container to read the policy and observe atomic replacements. Policies
refresh within one second. Missing files allow only the old credential; invalid
files return 503 for application credentials while preserving the old service.

After the approved Git relay release, run the **committed**
`configure-clients.py` through the established root administration channel,
providing private JSON on stdin:
`{"expectedVersion":null,"clients":[...]}` for the first install. Subsequent
updates must supply the current SHA-256 version returned by the installer.
It rejects concurrent changes, validates tokens/scopes, backs up the previous
private file and atomically replaces the policy. Never put this input in Git,
terminal history, workflow logs or a public report. Do not change the forced
SSH deployment command, existing provider key, firewall or other services.

Deploy the relay before changing application credentials. Run an authenticated
read-only account/list check per credential, then configure/release applications.
Leave Sure Imports main-site audience sync disabled. Do not enable campaigns,
change schedules or replay uncertain sends during transport cutover. Rollback
uses a new Git commit restoring the earlier approved code and a version-checked
private policy restore; do not silently resume direct Vercel egress.

All relay checks: `node --test ops/brevo-relay/*.test.mjs`.
