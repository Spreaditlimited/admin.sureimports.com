# Brevo fixed-IP transport

All Brevo REST requests use the Sure Imports relay at `https://brevo-relay.sureimports.com/v1/brevo`. Each application owns its transport module and has a distinct private relay credential. No sibling environment files are loaded. The provider API key stays on the relay server.

Server environment:

```dotenv
BREVO_RELAY_URL=https://brevo-relay.sureimports.com/v1/brevo
BREVO_RELAY_TOKEN=<this-application-only-private-credential>
```

Keep the application's existing provider selection, sender, audience IDs, email encryption keys, consent controls and schedules. A raw Brevo API key no longer enables this transport. Missing or invalid relay settings fail closed; failures never fall back to direct Brevo requests. The transport makes one attempt and retains the provider's status, response and Retry-After header. Existing application delivery state machines continue to decide what can be retried.

Do not share another application's relay token or install an operator provisioning credential in a website. One-time setup scripts require a separately approved operator profile when changing sender/domain/attribute infrastructure. Their presence does not authorise running them. Historic copies of scripts outside this repository should be retired or updated before use.

The relay retains global suppression flags and limits mutations to the configured sender and audience resources. New list folders, senders, templates or webhook destinations must be reviewed and added to that application's private relay policy before use. The source guard is a regression check, not a network firewall.

Release order: approved committed relay release → install private policies → authenticated read-only readiness check per application → configure each application credential → release committed application code. Do not replay campaigns or enable disabled sync jobs as a cutover test. Smoke-test sends require a named recipient and explicit approval. Verify the deployed Git SHA and inspect scheduled-run logs after release.

Tests use synthetic credentials and mocked provider responses. No real messages are sent.

```sh
node --test tests/brevo-transport.test.mjs tests/brevo-egress-guard.test.mjs
```

The `prebuild` script runs the source guard before normal builds; existing prebuild commands remain in sequence. Run `npm run test:brevo` for the common transport suite. Provider-specific regression commands are recorded in the release report.

Production cutover approved on 27 December 2026. The scoped relay policies passed authenticated read-only account/list checks before application credentials were configured. This Git release picks up the application-specific production token; no messages were replayed during cutover.
