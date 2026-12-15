# Hosting and preview environments

| Environment | Purpose | Entry point |
| --- | --- | --- |
| Development | Fast feedback on the current checkout | [Local setup](../README.md#start-development) |
| Local production build | Reproduce a reviewed revision and exercise the access gate | [Preview checks](../docs/TEST-PREVIEW.md) |
| Protected staging | Share an approved synthetic build with reviewers | [Guarded launcher](../tools/render-preview.mjs) |

This directory contains documentation only. It does not provision infrastructure or trigger a deployment. Keep hosted credentials in the hosting provider's secret store. Never enable local editor flags or a local dashboard origin on the hosted service.

## Staging policy

The existing protected preview automatically deploys commits on the dedicated staging branch. Promote only reviewed revisions from main after checks succeed. Exercise the access gate and verify the served build identifier. Retain the previous verified build for rollback. Keep database changes and production releases separate.

## Recovery

The [recovery runbook](../docs/operations/hosting.md) covers a historical synthetic rehearsal. Its platform-specific paths and earlier schema limit what it proves. Verify the complete current schema and access controls on an isolated restore before relying on it.
