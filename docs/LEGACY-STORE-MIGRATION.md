# Legacy Loja Pronta data migration

## Member continuation (October 27, 2026)

Members resume an owned store at `/loja-pronta/previous-stores/<id>/continue`. The page preserves
historical records and current setup, resolves linked product ownership through the existing
reader, and routes members to import or review without repeating onboarding or brand creation.
The recovered catalog accepts an owned `store` filter, keeps it through import and pagination,
and displays persisted publication states. An invalid or foreign filter cannot expose another
store. Connection alone is explicitly distinguished from completed publication.

This rollout builds on the current import and confirmed-publication tables and requires no
additional schema migration. The existing migration journal, pilot allowlist and
customer confirmation requirements remain intact. See [publication requirements](RECOVERED-PUBLICATION.md).

The previous `loja-pronta-entrega` project contains delivery records, not the authentication or progress model used by this application. The migration preserves its four tables as local historical records and links customers to accounts by trimmed, lowercase email. The application never needs a Supabase key to read imported data.

## Source inventory

The October 21, 2026 export contains 9,858 customers, 5,014 stores, 52,964 products and 8,827 Hotmart transaction references. All customer emails are valid and unique after normalization. Every customer has a store or transaction reference. All store, product and transaction relationships resolve. Eighty-three customers have multiple stores; all stores are preserved. Fifty-six stores reference another store belonging to the same customer; that relationship is preserved and checked again when displaying products.

The source has no authentication users and no storage buckets or objects. It does not contain logos, current API authorizations, purchase approval/refund status or course progress. Historical delivery and listing states are never treated as live Shopee confirmations. No new Shopee connection is created by the import.

## Account and access rules

- Existing account IDs, passwords, roles, email verification, blocks, current store setup and course progress remain unchanged.
- New accounts start without a password. They can create a personal password through email recovery.
- The importer creates historical links and records only. A Loja Pronta entitlement requires a dated Hotmart purchase or an explicit dated administrative grant. Transaction references in the snapshot do not establish a paid access term.
- Each snapshot is imported once. Replaying it verifies the records and does not restore revoked access or replace passwords. A different snapshot from the same source requires explicit reconciliation.

## Private export files

Keep exports and credentials outside the repository. The importer reads `customers.json`, `stores.json`, `products.json`, `purchases.json` and `manifest.json` from a private directory. The manifest identifies source project `voslzzgajgatdcrueikw`, export time, row counts and SHA-256 for each source file. Original fields and values are retained in JSONB alongside indexed relationships.

The manifest is limited to 1 MiB and must declare an ISO timestamp with an offset or `Z`. The importer accepts up to 200,000 rows and 128 MiB per data file, with a combined data-file limit of 256 MiB. Files must be valid UTF-8. The manifest and the data files must come from a trusted private export.

Never commit source records, passwords, API keys or database backups. Remove temporary export credentials after the final source reconciliation.

## Rehearsal and execution

Apply the generated Drizzle migration before running the importer. Take a destination backup first and retain a complete source export.

```bash
# Read-only preview against the intended database.
bun --env-file=.env.local scripts/import-legacy-stores.ts --input=/private/snapshot

# Atomic import after reviewing the preview.
bun --env-file=.env.local scripts/import-legacy-stores.ts --input=/private/snapshot --apply
```

The production runtime includes the same command:

```bash
node /app/build/runtime/import-legacy-stores.mjs --input=/private/snapshot
node /app/build/runtime/import-legacy-stores.mjs --input=/private/snapshot --apply
```

All source checks happen before writes. The transaction creates missing accounts in batches, locks the matched account bindings, stores the original records, verifies JSONB and indexed relationships, and writes the import receipt. Any failure rolls back the entire import. Concurrent attempts with the same snapshot verify the same receipt. Logs contain counts and error types.

## Verification and cutover

Reconcile every source table's IDs, counts and original records against the destination. Re-run the importer in preview mode to verify the saved snapshot. Check representative accounts with no store, multiple stores, linked products, partial delivery and recorded delivery. Check administrator access to blocked accounts, student ownership enforcement, desktop/mobile layouts and both themes.

Members review their records in Loja Pronta under **Previous stores**. When a member has previous stores and has not started a new setup, that history is their initial Loja Pronta view. Existing current setup is preserved. Administrators find the same records in **View current stage** on the account page, including accounts without current membership. The same page shows original customer contact details and transaction references, including customers who have no saved store.

Before stopping the old system, reconcile changes made after the export and route any remaining purchase notifications to the current webhook. Retain the old project as a backup until this reconciliation and representative access checks pass. Pausing or deleting the source is separate from the data import; a successful import alone does not establish that every external client has stopped using it.
