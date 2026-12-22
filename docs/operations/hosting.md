# Souqak hosting and recovery

## Boundary on 13 December 2026

The recorded baseline is the protected Render Free synthetic preview in Frankfurt
at `493d9fa`, automatic deploys off. Leave it protected and unchanged. This
offline exercise did not contact it. There is no production target. The earlier
preview exception grants no further release rights. No new region, provider
account, service, timer, access, billing or spend is authorized.

## Repeat the offline drill

From the checkout root on an isolated Apple Silicon Mac with Node 24, the
project's pg from npm ci, /usr/bin/tar and the existing embedded PostgreSQL
17.12 binaries, run

```sh
node --check tests/recovery-rehearsal.mjs
node tests/recovery-rehearsal.mjs
```

The optional first argument is a trusted local bin directory containing initdb
and postgres. Default is node_modules/@embedded-postgres/darwin-arm64/native/bin.
Use a dedicated OS user without concurrent untrusted processes. The test uses
local trust inside a private random directory under /private/tmp. It accepts
no database URL, data directory or backup. It checks the hashes of the E6
bootstrap, merchant boundaries migration and E6 seed. Review any drift first.

1. Initialize a new cluster with TCP disabled. Check the actual data path,
   version and socket connection on each start. Generate three stores, six
   products, two orders, two requests and four document references plus
   identities and memberships. Hash sorted complete rows across all seven tables.
2. Require clean exit, shutdown log and absent socket and PID before capture.
   With no pg_dump in the fixture, compress the whole stopped cluster in
   memory. Encrypt once with AES-256-GCM, a fresh random key and 96-bit nonce.
   No backup or key file is written. The key buffer is cleared on exit from
   the drill. Process memory, swap and crash dumps are outside that guarantee.
3. Change order o1 and revoke guest view access. Restart the same directory
   and confirm both changes persist. Flip a ciphertext bit and require
   authentication failure with the new target still empty.
4. Authenticate before extraction. Start the recovered copy with the source
   stopped. Require the original digest and repeat access checks under
   non-owner session identities with row security active. A and B read their
   own orders, requests and documents only. A also has explicit catalog read
   on B. B cannot read A's private products. Neither can read order notes.
   Guests see cup and lamp only, excluding drafts and inactive stock. Base
   reads and writes fail. Require four clean stops and fixture removal.

Two local runs with Node 24.14.1 measured 8,369,843 database bytes and
4,761,628 encrypted bytes including the compressed cluster, nonce and tag.
Capture after shutdown took 694 and 642 ms. Recovery from encrypted memory
through verified SQL and access checks took 590 and 372 ms respectively,
including 506 and 219 ms to authenticate and unpack. This excludes provisioning,
download, key retrieval, application checks, traffic switching and shutdown.
Keep only the summary and exit status. Any assertion or cleanup failure fails
the drill. If interrupted, identify the exact new directory and matching
postmaster before stopping it locally. Never target another cluster.

This is a small cold copy on the same build and architecture with no external
tablespaces. It needs downtime and bounded memory. Both copies share a system
identifier. Never attach either to replication or shared WAL archives. The
ephemeral key makes later recovery impossible. The drill covers neither the
full application schema nor object contents, login flows, load, point-in-time
recovery, offsite durability or a managed database restore. These times are
not service targets.

## Portable operating plan, pending approval

Keep a reproducible immutable application build with commit and artifact
digest, external configuration, a health endpoint and a revision endpoint.
Require a supported Node runtime, private PostgreSQL connectivity with TLS,
bounded connections, separate migration and runtime privileges, durable
storage, secret rotation, restricted audit logs and independent encrypted
backup storage. Keep files outside the application filesystem with versioned
references. Evaluate Google Cloud and other targets against the same checks.
Verify compatible PostgreSQL versions, extensions, role and RLS semantics,
export and import permissions, capacity, data location and exit procedures
before choosing. Prefer tested logical exports with a separate role and grant
manifest for cross-host moves. Validate native recovery options independently.

Before enabling anything, obtain owner decisions on geography and residency,
provider, quotas, itemized costs and ceiling, acceptable lost writes (RPO),
maximum outage (RTO), retention, key custody, recovery operators and escalation.
Choose backup frequency within RPO, allow retry margin, and schedule isolated
restore drills against RTO after approval. Retain independent protected copies,
checksums, schema and build manifests, object versions and separately recoverable
keys. Test key recovery. Require explicit approval per real restore or deletion.

## Incident and release checklist

- Monitor availability, latency, errors, revision drift, authentication denials,
  database storage, connections, replication lag where applicable, backup age,
  integrity failures and last successful drill. Page the designated operator
  for failed restores, suspected cross-merchant exposure, sustained outage or
  backup age approaching RPO. Alert early on capacity trends. Agree thresholds,
  acknowledgement window and fallback contact before launch. Redact payloads.
- Record incident time, last known good revision and recovery point. Freeze
  writes and outbound jobs, preserve the failed state and audit trail, estimate
  lost writes and obtain approval. Restore to an empty isolated target with
  matching roles, schema and file versions. Stop on authentication, checksum,
  version or permission mismatch. Never overwrite the only source.
- Compare totals and representative record hashes, foreign keys, ownership,
  hidden rows and positive and negative grants. Verify the approved commit
  and artifact against build records and the protected version response.
  Smoke-test readiness, guest visibility and both merchant sessions privately.
  Require release approval before switching traffic. Ensure a single writer,
  reconcile later writes, record elapsed time and actual data gap, then monitor.
- For a bad build with compatible schema, return to the last approved artifact
  and verify its revision and permissions again. Use additive migrations to
  keep that path open. For incompatible changes, keep writes frozen and use
  the approved isolated restore or a reviewed forward repair. If checks fail,
  keep the candidate fenced and escalate. Retain both states pending disposition.
