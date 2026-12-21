# ACC-011 persisted synthetic document metadata

Scoped to the document metadata server binding and focused checks from main
`1a11270`. The Database officer owns WEB-065 and the separate order reader
has its own implementation assignment. Windows and linked Mac active
sessions showed no overlapping metadata implementation claim.

Recovered both retained transfer patches for Mac archive `6afac8f` from
the PC evidence directory `souqak-acc011-k3-6afac8f-pc`. Their SHA-256
digests matched the Database officer handoff. The original commit object
is unavailable locally. The retained Windows TAP log reports 11 passing
native checks. Integration commit `f1f149b` supplies historical receipt
evidence. Neither the archive object nor that commit is a build dependency.

The default-off server binding composes the existing actor, durable team
reader, account login pools and typed document service. The synthetic
caller supplies the trusted persisted selection from its authenticated
request context. The binding checks that selection again before returning
the metadata projection. The fixture harness provisions all test data and
roles in the disposable cluster. No application write or hosted entry
point is part of this change.

With Node 24, `pg` 8.23.1 and `SOUQAK_ACC011_PG_BIN` pointing at the
PostgreSQL 17 bin directory, run
`node --test tests/document-metadata-read-native.mjs`. Windows PostgreSQL
17.12 passed 12 checks with zero skips. The cluster stopped, the port was
released, and the scratch directory was removed. The recovered PGlite
fixture and document unit checks also passed, 26 in total. The older
POSIX-native document scripts stopped on migration digest mismatches in
the Windows CRLF checkout.

A focused independent review of the first draft found that sign-out during
the final persisted selection lookup could allow a stale response. The
binding now checks the live actor selection synchronously after that lookup.
The PostgreSQL 17.12 suite passed 13 checks, including sign-out while the
last database query was pending and verification that the port was released.
The revised draft awaits review. Any use outside the guarded fixture requires
an approved request-context authority and dedicated account pools.
