# Engineering audit and architecture proposal

Baseline: `8be7dbe` on `origin/main`, reviewed on November 12, 2026. The initial GitHub inventory
returned zero open pull requests for `HanielCota/loja-pronta-prime`. The audit branch starts at the
remote baseline so it excludes unrelated changes in the original checkout.

## Findings

| Priority | Evidence                                                                                                                                                                                       | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | `src/features/shopee/server/remote-file.ts`, `downloadPublicFile`                                                                                                                              | The pinned DNS callback returned one address while modern Node can request a list when no family is set. A rejected response was drained without applying the body size limit. The audit branch pins the validated family, uses a fresh connection and destroys rejected responses.                                                                                                                                                                                                            |
| High     | `src/server/auth/rate-limit.ts`, `countInDatabase` and `consumeAttempt`                                                                                                                        | The application rewrote the same saturated counter on every denied request and scheduled cleanup in proportion to traffic. The audit branch stops writes at the threshold and bounds cleanup frequency per process. The row lock remains a point of contention. A trusted ingress is still required for reliable IP limits and the fallback budget applies per instance.                                                                                                                       |
| High     | `src/features/hotmart/server/first-access-email.ts`, `claimFirstAccessEmail` and `processHotmartFirstAccessEmail`                                                                              | The worker could send an invitation after entitlement expiry if a membership row remained. An older sender could also delete the queue row after a later attempt claimed it. The branch checks the same effective entitlement used by the application and fences cleanup by attempt. Sending to an external provider remains a separate step from claiming.                                                                                                                                    |
| Medium   | `src/features/legacy-stores/server/publication-options.ts`, `recoveredCategoryOptions`                                                                                                         | The attribute limit was checked per recursive call, allowing a large flat list past the cap. The branch enforces the combined limit and skips empty child lists before allocating dependency paths. The raw recursive response is still parsed before flattening.                                                                                                                                                                                                                              |
| Medium   | `src/lib/visit-window.ts`, `isVisitOver`                                                                                                                                                       | An invalid clock or overflowed deadline could leave an impersonation visit active. The branch only treats the visit as active when the timestamp is strictly earlier than a valid deadline.                                                                                                                                                                                                                                                                                                    |
| Medium   | `src/features/assistant/server/supplier-sync.ts`, `syncSupplierFeeds`                                                                                                                          | A feed of up to 2,000 products issued one upsert per product inside a transaction. The branch batches upserts into groups of 100 and preserves the newer-offer rule.                                                                                                                                                                                                                                                                                                                           |
| Medium   | `src/features/legacy-stores/server/publication-data.ts`, `locked` and the review writers                                                                                                       | The transaction reloaded and rehashed the same source product after establishing ownership under lock. The branch reuses the already validated import ID, while retaining the explicit user predicate.                                                                                                                                                                                                                                                                                         |
| Medium   | `src/features/shopee/server/connection.ts`, `locked`; `src/features/assistant/server/supplier-sync.ts`, `syncSupplierFeeds`                                                                    | Session advisory locks hold a pool connection across external calls. Queued contenders and nested database work can compete for the same pool. Separate reservation from execution only after tests establish fencing, disconnect ordering, and recovery after an uncertain provider result.                                                                                                                                                                                                   |
| Medium   | `src/features/assistant/server/operations.ts:741`, `processAssistantJob`; `src/features/loja-pronta/server/assisted-delivery-actions.ts`, `submitAssistedDelivery` and `startAssistedDelivery` | Lease renewal errors were silent, and delivery infrastructure errors resembled ordinary refusals. The branch records operation, error class and job or delivery ID when available. Extend safe context to other operations while omitting provider messages, credentials, customer content and SQL parameter values.                                                                                                                                                                           |
| Medium   | `next.config.ts`, `contentPolicy`; `.github/workflows/ci.yml`                                                                                                                                  | The CSP protects framing, form targets and object embedding. It has no script-source policy. Introduce CSP reporting first and test framework scripts and required embeds before enforcing. A targeted scan of tracked files and 847 reachable commits found no matches for the credential patterns checked. The scan did not validate arbitrary secret formats or external CI configuration.                                                                                                  |
| Medium   | `bun.lock`; `bun audit --production` and `bun audit --json`                                                                                                                                    | The registry reported zero advisories in 227 production packages. The audit branch applied eight compatible development dependency updates, closing 22 advisories. Four remain outside their parents' version ranges: `deepmerge`, `esbuild`, `minimatch` and Zod 3. Resolve them through supported tooling upgrades.                                                                                                                                                                          |
| Medium   | `src/features/support/server/maintenance.ts:194`, `runSupportMaintenance`                                                                                                                      | The worker previously marked a daily window before running retention, delaying interrupted work until the next day. The branch uses a non-blocking database lock and marks the day complete after draining successful batches. Sequential deletion still limits throughput.                                                                                                                                                                                                                    |
| Medium   | `src/features/support/server/maintenance.ts`, `applyRetention`; `src/server/db/schema/support-tickets.ts`                                                                                      | Historical retention left filenames, storage keys, free-text ratings and several requester links. The branch clears these fields, revokes residual access links and revisits earlier records in batches. It preserves ticket counts, ratings and staff audit attribution. Some earlier status events can still retain their historical actor when the original requester can no longer be identified.                                                                                          |
| Medium   | `src/app/api/health/storage/route.ts`, `GET`                                                                                                                                                   | Requests arriving together at cache expiry could each start a storage check. The audit branch shares one in-progress result per process and handles missing or null error metadata without throwing.                                                                                                                                                                                                                                                                                           |
| Medium   | `src/app/(member)/suporte/whatsapp/[assunto]/route.ts`, `GET`; `src/features/support/server/whatsapp-clicks.ts`                                                                                | The public redirect inserted an analytics row before returning, including for anonymous and speculative requests. The branch caches contact reads, filters prefetches and requests without browser navigation signals, and records eligible clicks after responding. Budgets are limited to 120 per process and 12 per trusted IP per minute in that process. Header signals are heuristic, and the analytics budget scales with replica count.                                                |
| Medium   | `src/features/brand/logo-studio/server/actions.ts`, `draw`; `src/features/brand/logo-studio/server/studio-store.ts`, `addLogo`                                                                 | If object storage accepts a generated logo and the database write fails, the uploaded object can become unreferenced. Reconcile stored objects after an uncertainty window, preserving files whose database commit may have succeeded.                                                                                                                                                                                                                                                         |
| Medium   | `src/server/storage/index.ts`, `removeAll`                                                                                                                                                     | S3 can return individual deletion failures alongside HTTP 200. The test cleanup could report completion while objects remained. The branch propagates partial failures and validates continuation tokens and the listed prefix.                                                                                                                                                                                                                                                                |
| Medium   | `src/lib/forwarded-client-ip.ts:4`, `forwardedClientIp`                                                                                                                                        | The original parser allocated a full list, dropped empty fields and accepted arbitrary values at the configured position. The branch preserves positions, validates the selected address and canonicalizes IPv6. Confirm actual ingress sanitization and proxy count independently.                                                                                                                                                                                                            |
| Medium   | `video/scripts/make-voice.ts:74`, `polishNarration`, and `:165`, `parseNarrationTiming`                                                                                                        | Malformed WAV or non-finite timestamps could produce corrupt narration or break caption rendering. The branch bounds provider responses, validates PCM and timestamps, and limits error logs to HTTP status. The current generator depends on models scheduled for shutdown, with details below.                                                                                                                                                                                               |
| Low      | `src/features/products/manual-access-term.ts`, `parseManualAccessTerm`                                                                                                                         | Tomorrow's purchase date could pass one millisecond before midnight, and an invalid reference time disabled comparison checks. The branch validates the reference and tests both sides of the Brasília boundary.                                                                                                                                                                                                                                                                               |
| Low      | `src/features/legacy-stores/server/catalog-data.ts`, `importedProducts`; `src/features/hotmart/sales-history.ts`, `prepareSalesHistory`                                                        | A direct catalog caller could pass non-finite, fractional or oversized offsets. Historical import counters inherited properties from ordinary objects. The branch normalizes offsets and counts imported labels as literal keys.                                                                                                                                                                                                                                                               |
| High     | `src/features/admin/server/account-actions.ts:52`, `createAccount`                                                                                                                             | An administrative account could survive a failed credential or grant write and then reject a retry with the same email. The branch persists the account, credential, memberships, grants and audit entries in one transaction. It uses the configured Better Auth hasher and starts the invitation after commit.                                                                                                                                                                               |
| High     | `src/server/auth/password-recovery.ts`, `completePasswordRecovery`; `src/features/admin/server/account-actions.ts`, `saveAccount`                                                              | The Better Auth reset handler wrote the credential before the application callback checked its version. A concurrent administrative password or email change could therefore finish before the older request wrote its credential. The branch validates and consumes the link under the account lock used by password, email and role changes. It atomically replaces the credential and invalidates sessions and other reset links.                                                           |
| Medium   | `src/server/auth/email-verification.ts`, `confirmAccountEmail`; `src/app/api/auth/verify-email/route.ts`                                                                                       | The original verification link identified an email address without the issuing account. The branch stores a digest tied to the account, invalidates issued links when its address changes and consumes the token under the same account lock. Links issued by the former address-only verifier prompt a new sign-in and preserve the safe login destination. The callback adds an IP attempt budget and suppresses caching and referrers.                                                      |
| Medium   | `src/features/leads/server/actions.ts:262`, `importLeads`; `src/features/leads/server/queries.ts:73`, `listLeadsForExport`                                                                     | Import could issue 2,000 data statements in a transaction for 1,000 new contacts. Batches reduce that to at most 20 data statements and preserve first occurrences. Export now selects only CSV fields in one bounded query without a count or an owner join.                                                                                                                                                                                                                                  |
| Medium   | `scripts/import-sales-history.ts`, `readSalesHistory` and `importSalesHistory`                                                                                                                 | The importer created accounts one at a time while holding the exclusive Hotmart mapping lock and compared timestamp strings with potentially different fractional precision. The branch validates manifest fields, compares timestamp values and uses one set-based insert. The preview remains read-only and application reports the actual number of accounts created. Equal purchase times use the transaction ID to select a consistent buyer name.                                        |
| High     | `src/features/hotmart/event.ts`, `shouldApplyEvent`; `src/features/hotmart/server/process-event.ts`, `processHotmartEvent`                                                                     | A refund delivered after a newer confirmation could be ignored, and two concurrent deliveries of one event ID could change separate purchases before conflicting on the audit record. The branch makes refund and chargeback terminal, serializes delivery by event ID and checks stored identity before retrying. Formerly ignored terminal events become eligible for admin recovery.                                                                                                        |
| Medium   | `src/app/api/hotmart/webhook/route.ts`, `POST`                                                                                                                                                 | Requests without usable credentials still queried and decrypted the stored token, and a configuration lookup failure bypassed the controlled retry response. The branch rejects missing and oversized headers first and reports configuration failures as temporary without logging the token or buyer data.                                                                                                                                                                                   |
| High     | `src/features/products/server/manual-access.ts`, `revokeProductAccess`; `src/features/admin/server/actions.ts`, `changeStudentProductAccess`                                                   | Administrative revocation used the membership row as proof of an underlying grant. When that row was missing, later reconciliation could restore access that the administrator believed was removed. The branch revokes matching source records even without membership and rechecks the target email after acquiring the account lock.                                                                                                                                                        |
| Medium   | `src/features/products/server/reconcile-access.ts`, `reconcileMappedBuyers`; `src/features/products/server/eligibility.ts`                                                                     | Adding an area to a mapped offer previously performed account locking, three eligibility reads and a membership write per buyer under an exclusive mapping lock. The branch computes eligibility using the member access predicate and reconciles the full buyer set in one parameterized statement. Measure the query plan and lock duration on production-scale data.                                                                                                                        |
| High     | `src/features/sll/server/experience.ts`, `getStudentExperience`                                                                                                                                | A saved manual expert preference could still authorize the other expert when the corresponding manual grant had expired or been removed, as long as another purchase kept SLL active. The branch applies manual preferences only to active manual grants.                                                                                                                                                                                                                                      |
| Medium   | `src/app/api/sll/material/[blockId]/route.ts`, `GET`; SLL banner and course cover routes                                                                                                       | Versioned course images were reusable from the browser cache for one year, after the lesson, entitlement or session changed. These routes now send private no-store responses, and generated image URLs use a fresh cache key. The origin accepts existing version formats while the file is current. Previously cached responses and copies cannot be recalled.                                                                                                                               |
| Medium   | `src/features/sll/server/media-response.ts`; published and draft material routes                                                                                                               | Historical file metadata could cause an invalid response header or make a download use an unexpected MIME type. Responses now validate MIME and length and encode filenames consistently. Banner and cover reads stream the stored body.                                                                                                                                                                                                                                                       |
| Medium   | `src/features/presence/presence.ts:18`, `describePresence`; `src/features/admin/server/online.ts:31`, `withLessonTitles`                                                                       | Presence strings that only resembled UUIDs could make PostgreSQL reject the entire online list or account detail lookup. Canonical validation covers stored rows as well as new ones, and an indexed map replaces the repeated in-memory scan of lesson titles.                                                                                                                                                                                                                                |
| Medium   | `src/app/api/presence/route.ts:11`, `POST`; `src/features/presence/server/record.ts`, `recordPresence`                                                                                         | A signed-in account could repeatedly change paths to force writes. The route now caps requests at 60 per account per process per minute, declines temporary credentials, and handles invalid UTF-8 and device strings PostgreSQL cannot store. The atomic upsert compares UTC statement timestamps so an earlier database statement cannot overwrite a newer row. The process-local cap starts after session lookup.                                                                           |
| Medium   | `src/features/sll/server/progress-actions.ts:104`, `changeProgress`; `src/app/api/sll/progress/view/route.ts:14`, `POST`                                                                       | A view or position write could pass the stage check and then save after another tab removed the prerequisite completion. The stage check and write now share a PostgreSQL transaction and a lock keyed by student and track. The view API applies the same expert entitlement as the course and returns the documented JSON denial.                                                                                                                                                            |
| Medium   | `src/features/admin/server/node-drafts.ts`, `readPreviousNodeVersion`; `restorePreviousNodeVersion`, `restoreSllBannerVersion`, `restoreSllResourceVersion`                                    | Concurrent restorations could both read the same historical version and overwrite the rollback history after serializing their writes. History now loads under the node lock, so each operation swaps the committed versions in turn.                                                                                                                                                                                                                                                          |
| Low      | `src/features/admin/server/learning-content.ts`, `getAdminLearningContent` and `getAdminLessonPreview`; `src/features/admin/publication-rules.ts`, `isStoredMaterial`                          | The editor loaded full historical snapshots to show a boolean, and the preview loaded every lesson draft. The branch projects history keys and restricts preview drafts to the lesson's module. Publication rejects zero, fractional, non-finite and unsafe integer file sizes.                                                                                                                                                                                                                |
| Medium   | `src/features/admin/server/structure-actions.ts`, `moveLearningNode`, `reorderLearningNodes`, `saveLearningNode` and `setFeaturedCourse`; `src/features/admin/server/structure-order.ts`       | Move buttons omitted the track kind and could swap positions across catalog lists. Reorder issued up to 500 individual updates and competing actions could read the same list or allocate the same slug and position. Server-side scoping and collection locks now serialize moves, reorders, creates, archives, restores, track kind edits, and featured toggles. A parameterized set-based update writes only changed positions.                                                             |
| Medium   | `src/features/admin/server/banner-actions.ts`, `reorderSllBanners`; `src/features/admin/server/resource-actions.ts`, `reorderSllResources` and `saveSllResource`                               | Banner and resource actions validated an unlocked list and updated each position separately. Concurrent archive or restore could make that list stale. Resource group publication could acquire the same rows in a different order. Shared collection locks and a parameterized batch write protect membership and order. New resources now commit their draft lesson references together with the resource row.                                                                               |
| High     | `scripts/apply-production-migrations.ts`; `scripts/migrate-production.ts`                                                                                                                      | Drizzle reads migration history before opening its DDL transaction. Two replicas starting together could attempt the same pending SQL. The production migrator now locks a single PostgreSQL session before the history read and closes it after DDL, preserving the existing journal.                                                                                                                                                                                                         |
| Medium   | `src/features/sll/tools/server/import-tools.ts`; `src/features/assistant/server/initial-playbooks.ts`; `src/features/sll/initial-content.ts`                                                   | Fresh catalog installs could associate Pri resources or starter playbooks with lessons from another expert. Tool imports also made repeated reads and individual link inserts. The branch filters published Pri lessons, batches writes and rejects ambiguous references and out-of-range durations. Earlier release records, published playbooks and administrator edits are preserved.                                                                                                       |
| Medium   | `src/features/sll/tools/server/publish-materials.ts`, `publishToolMaterials`                                                                                                                   | Concurrent startup processes could both see a missing object and write the same key. Verification buffered arbitrary remote objects and never read a successful upload back. The branch locks publication on PostgreSQL, compares the byte stream against the packaged file with a size check and deadline, and reads every new upload back before proceeding. The lock covers publishers running this code against the same database.                                                         |
| Medium   | `src/app/api/sll/ferramentas/material/[slug]/route.ts`, `GET`                                                                                                                                  | A direct download relied on the cached resource list, so a warm replica could continue serving an archived resource. The branch reads the resource's publication state by its unique slug, uses one access check, and returns a localized no-store 503 if storage cannot open the file. An already started response can still finish.                                                                                                                                                          |
| Medium   | `src/app/(member)/loja-pronta/videos/[slot]/route.ts`, `GET`; `src/features/videos/byte-range.ts`                                                                                              | The browser could reuse a video or captions after entitlement changed, and caption reads buffered unbounded objects. New links use the current object version. Every request checks current access. Responses use private no-store, captions have a one MiB cap and a read deadline, and the route validates the requested range and the provider's response. Copies previously retained by browsers cannot be recalled.                                                                       |
| Medium   | `src/features/videos/server/videos.ts`, `saveVideo`; `scripts/enviar-video.ts`                                                                                                                 | Concurrent publishers read the previous row before uploading, leaving intermediate files behind or applying a caption to another video. The branch validates both inputs before upload, publishes the pair in one transaction, and serializes selection and replacement by slot. Cleanup failures are logged without reversing a committed publication. A crash or uncertain database commit can leave files for later reconciliation.                                                         |
| Low      | `src/features/videos/components/video-gate.tsx`, `track`, `onSeeked` and `onEnded`                                                                                                             | A seek can set the baseline near the end and let the following update advance the watched fraction. An ended event always enables Continue. The screen offers an explicit skip, so this is inaccurate progress feedback rather than an authorization boundary.                                                                                                                                                                                                                                 |
| Medium   | `src/app/(member)/perfil/foto/[foto]/route.ts`; member and administrative logo routes; `src/server/storage/private-image.ts`                                                                   | Profile photos remained in the private browser cache for a day, and member logo previews for a year. Logo reads buffered whole objects and the selected logo route trusted the stored key without validating its owner. The branch issues fresh no-store URLs, verifies ownership and published studio references, and bounds reads with byte and time limits. Previously cached copies may persist.                                                                                           |
| Medium   | `src/features/auth/server/profile.ts`, `updateProfilePhoto`                                                                                                                                    | An error after the database committed could trigger deletion of the newly referenced photo, and a session could be revoked during image processing while the pending update still completed. The branch checks the account and session under lock before writing and retains the uploaded image on an uncertain commit. A failed or uncertain cleanup can leave a file for reconciliation.                                                                                                     |
| Low      | `src/features/auth/server/session.ts`, `readSession`; `src/features/auth/server/profile.ts`, `updateProfilePhoto` and `updateName`                                                             | A Server Action could refresh the current page with the pre-mutation session from the request cache. Profile photo and name writes now invalidate that request's cached session before refresh.                                                                                                                                                                                                                                                                                                |
| Medium   | `next.config.ts`, standalone output tracing                                                                                                                                                    | The Windows standalone bundle traced Sharp's native module without its two adjacent libvips DLLs. Rendering and profile-photo requests failed when the packaged server loaded Sharp. The branch explicitly includes the installed platform libraries.                                                                                                                                                                                                                                          |
| Medium   | `src/features/loja-pronta/delivery-workbook.ts`, `fillDeliveryWorkbook`; `src/server/storage/read-object.ts`                                                                                   | The template was fully buffered before its size check. Worksheet XML was fully inflated before its limit, and other archive entries could be inflated during repackaging. The branch limits storage reads and counts expanded ZIP bytes across all entries before repackaging. It also validates the shared-string index and bounds DOM traversal. The configured template remains an operator-controlled input.                                                                               |
| Medium   | `src/features/loja-pronta/server/assisted-delivery.ts`, `requestAssistedDelivery`, `claimAssistedDelivery`; admin workbook route                                                               | Workbook generation and supplier scans extended the publication lock. An old form could become valid after the same operator claimed the delivery again. The branch validates the workbook before opening the transaction, rechecks the selected offers and current entitlement under the publication lock, assigns a fresh UUID at each claim and rechecks the delivery before sending the generated workbook. Manual uploads and listing confirmations in the Seller Centre remain external. |
| High     | `src/app/(admin)/admin/entregas/[id]/page.tsx`; `src/features/loja-pronta/server/assisted-delivery.ts`, `revealDeliveryAccess`                                                                 | The delivery page included the Shopee member login and password in HTML for all authorized staff while unassigned, and included it before the assignee opened the disclosure. The branch retrieves credentials only after an explicit POST by the current assignee and records the disclosure without secret values. Previously disclosed passwords and copies remain usable until revoked in Shopee.                                                                                          |
| Medium   | `src/features/loja-pronta/server/delivery-staff.ts`; assisted delivery mutations and file route                                                                                                | The page-level staff guard ran before workbook reads and transactions, letting an in-progress claim proceed after a concurrent role or session revocation. Delivery writes now lock and verify the staff account and session before applying changes. Both file types recheck staff access and the assignment after reading. Queue and member views omit credential columns.                                                                                                                   |
| Medium   | `src/app/(member)/loja-pronta/(painel)/marca/banners/[variant]/route.ts`; `src/features/brand/banner-kit/server/kit.ts`                                                                        | The export checked the session, grant, brand and approval before rendering. A change during rendering could leave the route returning an obsolete or unauthorized image. The branch queries live authorization and revision in one database snapshot before rendering and again before returning the bytes. Repeated approval preserves its original timestamp.                                                                                                                                |
| Medium   | `src/features/brand/banner-kit/server/images.ts`; `src/features/brand/banner-kit/server/render.ts`                                                                                             | A stalled or oversized logo read could occupy a shared render slot, and one account could fill the pending queue. The branch bounds the read, validates PNG input and caps pending jobs per account as well as per process. Cache hits inspect only the requested entry. The limit is local to each replica.                                                                                                                                                                                   |

An additional high-severity issue affected the Shopee store-change queue. Brand and listing
preparation could read one authorization while enqueueing or dispatch used a later authorization
for the same shop. The branch binds jobs to the original authorization and checks the current
connection, product access, pilot membership, lease and approved brand before dispatch. Listing
attribute reads and media preparation use the same destination. Pending legacy jobs without a
saved authorization are blocked. An approved brand can be prepared under the current connection,
and listing changes require a new submission. Uncertain jobs remain eligible for read-only
reconciliation on the same destination. Requests already handed to Shopee can complete.

| Severity | Evidence                                                                                                                            | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | `src/features/assistant/server/store-changes.ts`, `processStoreChange`, `finishClonedVariations`                                    | Different workers could apply later edits before earlier edits finished reading their baseline. The worker now claims one ordered job per member, shop, application and operation kind at a time and uses PostgreSQL time for leases. An unresolved earlier listing edit does not stop the queue indefinitely. A late provider-side write after a lost response can still overwrite later fields.                                                         |
| Medium   | `src/features/assistant/server/store-changes.ts`, `completeStoreChange`, `finishClonedVariations`                                   | Concurrent requests could send the same clone activation twice, and completion could commit before its collection job. Activation reserves the attempt before sending, a lost response leaves a read-only reconciliation path, and completion and collection commit together. A process crash between reservation and send can also leave the job in read-only recovery. The SLL screen still shows its existing activation control for uncertain clones. |
| Medium   | `src/features/assistant/model.ts`, `publicationPayloadSchema`; `src/features/shopee/server/variations.ts`, `modelsMatchPublication` | Duplicate option combinations could let one returned model satisfy more than one expected row. Publication validates distinct option combinations, verifies each returned row at most once in linear time over model counts and refuses initialization if any remote models already exist.                                                                                                                                                                |

| Severity | Evidence                                                                                                                                                                 | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| High     | `src/features/assistant/server/operations.ts`, `createPublicationBatch`, `publishItem`, `finishVariationPublication`; `src/features/assistant/server/corrections.ts`     | The batch's earlier approval could authorize a later connection to the same shop. Migration 0085 persists the authorization per item. The displayed offer and explicit reconfirmation include the current authorization, and dispatch checks the live permission, authorization and lease before every write. Legacy pending items require reconfirmation once blocked. Uncertain results can be reconciled by reading the same shop. An item whose activation may have been sent keeps that state across worker interruption. |
| Medium   | `src/features/shopee/server/listing-search.ts`, `findListingsBySku`; `src/features/assistant/server/operations.ts`, `reconcilePublicationItem`                           | Catalog detail responses could include unrelated or repeated listing IDs, and reconciliation could replace an already recorded remote listing ID. The shared Shopee adapter requires exact ID coverage, deduplicates paginated reads and rejects incomplete pagination. Reconciliation preserves the recorded remote ID. The search still scales with the size of the remote catalog for each SKU.                                                                                                                             |
| Medium   | `src/features/assistant/server/operations.ts`, `createPublicationBatch`, `confirmPublishedItem`; `src/features/assistant/server/catalog.ts`, `availableSupplierProducts` | Batch creation made two writes per selected item, completion transferred every payload to find remaining work, and the available catalog scanned previously used SKUs for each offer. The branch uses two writes per batch, checks for one unfinished row, and indexes used SKUs in memory. The two locked reads per selected offer remain a batching opportunity.                                                                                                                                                             |

| Severity | Evidence                                                                                                                       | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | `src/features/assistant/server/supplier-sync.ts`, `syncSupplierFeeds`; `drizzle/0086_supplier-feed-watermark.sql`              | A complete snapshot could arrive out of order and introduce a SKU absent from the newest accepted catalog. The branch commits the per-supplier snapshot timestamp with the catalog mutation, ignores catalog writes on same-timestamp replays, and rejects older snapshots. The first accepted snapshot after migration establishes the timestamp. A supplier must provide increasing snapshot timestamps to publish catalog changes. |
| Medium   | `src/features/assistant/server/supplier-actions.ts`, `subscribeSupplierFeed`; `src/features/assistant/server/supplier-sync.ts` | An older refresh could overwrite a newer request, replace a concurrent mapping correction, or save preparation after a same-shop reconnection. The branch versions refresh requests, checks current authorization before uploads and mapping writes, and compares mapping state before updating it.                                                                                                                                   |
| Medium   | `src/features/assistant/server/supplier-sync.ts`, `syncSupplierFeeds`                                                          | Retiring absent products fetched the previous catalog and issued an update per missing SKU. A set-based update now zeros parent and variant stock. Due subscriptions are processed oldest first, and the worker sorts eligible products once and reads only the mappings selected for preparation. The supplier advisory lock still holds a connection through remote preparation.                                                    |

| Severity | Evidence                                                                                                                                                                                                                          | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   | `src/features/assistant/server/metrics.ts`, `collectStoreMetrics`, `loadStoreObservations`                                                                                                                                        | Duplicate or unrelated detail rows could be ignored or overwrite counters. Interrupted authorizations could still finish a collection, and a long failure streak hid the last good results. The branch validates the requested IDs, checks the current shop authorization and access before completion, removes staged snapshots on handled failures, and falls back to the last completed runs. A process crash can still leave an unfinished run. |
| Medium   | `src/features/assistant/model.ts`, `observationSeries`, `compareCategories`; `src/features/assistant/server/experiments.ts`, `readCategoryExperiments`; `src/features/assistant/server/operations.ts`, `evaluatePublicationBatch` | Invalid timestamps or unsafe numeric values could reach comparisons, and a report could extend past its collection. The branch validates counters and time bounds, excludes runs completed after the evaluation cutoff, and avoids loading historical traffic payloads for batch evaluation. Observation series now validate adjacent rows in one pass without allocating an intermediate window per row.                                           |

| Severity | Evidence                                                                                                                 | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   | `src/features/assistant/server/advice.ts`, `generateAssistantAdvice`, `isCurrentAdviceSource`, and `readAssistantAdvice` | A response could be saved after the shop was reconnected, access ended, or a newer collection superseded the source. The branch checks the current authorization and source before reserving and saving, and validates stored priorities against current candidates. A request already in flight can still reach the provider.                                                          |
| Medium   | `src/features/assistant/server/advice.ts`; `drizzle/0087_assistant-advice-quota.sql`                                     | Provider responses used default application-state storage and were accepted without a completed-status check or an explicit body size limit. The branch sets `store: false`, bounds the read to 128 KiB and 25 seconds, rejects incomplete responses, and logs only attempt metadata and error class. The daily quota query stops at three rows and uses a per-account timestamp index. |
| Low      | `src/features/assistant/guidance.ts`, `guidanceCandidates`                                                               | Candidate construction searched all windows for each listing and allocated candidates beyond the limit. The branch indexes windows by listing ID, rejects invalid counts, and stops after 24 listing candidates.                                                                                                                                                                        |

The API application-state setting follows the [OpenAI Responses API migration guide](https://developers.openai.com/api/docs/guides/migrate-to-responses).

| Severity | Evidence                                                                                                                                                     | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   | `src/features/assistant/server/plans.ts`, `lockAssistantPlan`, `recordAssistantIntake`, `setAssistantTask`, `getAssistantPlan`                               | Plan writes could proceed after a request-level entitlement check even if access changed while waiting. Intake and restart used different write paths, and the page read plan and intake in separate snapshots. The branch rechecks Pri access under the account and plan locks, serializes mutations, refuses intake changes on an active plan, and reads plan, intake and progress in one statement.                                |
| Medium   | `src/features/assistant/server/plans.ts`, `publishAssistantPlaybook`, `prepareAssistantPlaybookDrafts`; `src/features/assistant/server/initial-playbooks.ts` | Editor checks issued a query per lesson before writing and accepted references to other experts. Draft installation and publication used different locks. The branch checks published Pri lesson references and their ancestors in one locked query, and uses the same per-strategy lock for all writers. An existing plan retains its authored snapshot. A later lesson unpublication is handled by the normal lesson access checks. |

| Severity | Evidence                                                                                                                                                                          | Impact and disposition                                                                                                                                                                                                                                                                                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   | `src/features/sll/server/progress-access.ts`, `currentProgressAccount`; `src/features/sll/server/progress-actions.ts`, `changeProgress`; `src/app/api/sll/progress/view/route.ts` | A progress request could pass its initial guard, wait for a lock and write after the session or entitlement ended. The branch checks the current account, expert entitlement and originating session under the write transaction. Pri progress checks the current published lesson ancestry and ignores late position writes for a completed lesson. |
| Medium   | `src/features/ze-mauro/server/actions.ts`, `setZeLessonCompletion`                                                                                                                | Completion used the cached course tree to authorize a write and copied the entire lesson hierarchy to find one lesson. The branch locks the current published ancestry, checks the lesson's video and the active student session, and preserves the first completion time on repeated submissions.                                                   |

| Severity | Evidence                                                                                                                                                                                                                | Impact and disposition                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   | `src/features/sll/server/media-access.ts`, `readMediaPermissions`; `src/features/sll/server/media-response.ts`, `confirmLearningMedia`; the lesson material, course cover, banner, tool download and draft-media routes | Revocation, unpublication or an object replacement during storage open could let a response deliver the earlier file. The branch checks access and object selection in read-only snapshots before and after opening storage and cancels the body on a failed recheck. This adds database reads on successful downloads. Bytes already sent cannot be recalled, and a revocation after the final snapshot can still occur while the response streams. |

| Severity | Evidence                                                                                                                      | Impact and disposition                                                                                                                                                                                                                                                                                                                     |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Medium   | `src/features/admin/server/media-session.ts`; the lesson media, banner media and course cover upload routes                   | A request could commit media after the initiating administrator lost the role or session during storage upload or lock contention. The branch locks the current account and session before saving and cleans up a rejected upload only if no version references it. Storage cleanup can still fail independently of the database mutation. |
| Medium   | `src/app/api/admin/learning-content/media/route.ts`, `POST`; `src/app/api/admin/sll-banners/[bannerId]/media/route.ts`, `GET` | An older attachment replacement could overwrite a newer upload to the same block. The branch compares the original and current object keys under the node lock. Banner preview streams the object and rechecks access and its current key before returning bytes.                                                                          |

## Proposed architecture

Keep a modular monolith on Next.js and Postgres, with the existing Bun worker as a separately
supervised process. Preserve the current UI and URLs. Set module boundaries around identity and
staff permissions, entitlements and purchases, learning, store onboarding and branding, marketplace
connections, catalog and publication, and support. Keep the admin area as a presentation and
orchestration layer that calls those modules. It can retain its own read models and administrative
policies.

Within a module, let pages, Route Handlers, Server Actions and worker entry points call named use
cases. Keep state transitions and validation in framework-independent functions. Use an adapter
around provider operations, storage and clocks where the use case requires a real substitution for
tests or a clean integration boundary. Keep ordinary Drizzle reads simple. Add a transaction-scoped
repository only when a workflow repeatedly needs the same locking and ownership guarantees.

The marketplace adapter should own Shopee wire formats, signing, error classification and
capabilities. Publication should own approval, eligibility, idempotency and reconciliation. Move
the shared listing vocabulary to the publication module instead of having legacy catalog code
depend on the assistant feature for payload types and supplier variation rules. Define explicit
state transitions for publication jobs, including the case where the provider may have accepted a
request and a second send would create a duplicate. Use a transactional outbox for database changes
that require eventual external delivery, starting with the existing Hotmart email queue.

Keep request-level memoization for duplicate session and entitlement reads. Consider a short-lived
shared cache only for measured bottlenecks with defined ownership, freshness and invalidation. Good
initial candidates are category and brand metadata with keys that include environment, market and
category. Treat seller-specific channels and authorization state separately. Verify query plans with
representative row counts before adding indexes or changing pagination. A batched Postgres feed is
the first step. A staging table or `COPY` is justified if measured catalog sizes outgrow it.

## Adoption order

1. Finish the defensive review and separate fixes by domain. Verify invalid inputs and boundary
   values, authorization, concurrent retries and compatibility with persisted rows and external
   payloads. Keep public interface copy in Brazilian Portuguese and translate internal vocabulary.
2. Define and enforce server-side import boundaries around purchases, publication and worker
   orchestration. Characterize each workflow with tests before moving it. Stabilize public module
   interfaces with types for accepted inputs and expected business refusals.
3. Standardize job claims, attempt fencing, retry schedules, and structured, redacted error events.
   Monitor queue age, retry exhaustion, database pool waits and uncertain marketplace writes before
   separating more worker processes. Splitting worker supervision first reduces the risk that a
   worker failure restarts the web server.
4. Measure throughput and latency before introducing a dedicated queue or a separate marketplace
   service. A managed queue adds operational cost and delivery semantics to verify. A new service
   adds deployment, compatibility and data-ownership work. Revisit these options when independent
   scaling or failure isolation outweighs that cost.

## Review coverage and outstanding verification

The first pass inspected rate limiting, proxy configuration, Better Auth, staff impersonation,
Hotmart invitations, entitlement predicates, Shopee remote downloads, recovered publication,
supplier catalog synchronization, support retention and CI. A repository-wide search identified
conversion boundaries, raw SQL construction, HTML insertion, transactions and internal Portuguese
logs. The tracked baseline contains 1,262 files, including 805 under `src`. Search hits identify
review targets and do not establish manual coverage of all files.

The route inventory maps authorization and public endpoints, including the retired ticket APIs and
private media routes. The four `sql.raw` calls examined build schema constraints from code constants.
The one direct HTML insertion renders the theme's script built from constants. Route inventory and
these targeted checks do not substitute for tracing user-controlled values through each handler.

The audit branch passed typecheck, lint, 763 unit tests, nine isolated logo tests, 191 PostgreSQL
integration tests with the visit stress suite enabled, and 20 isolated Shopee browser tests across
desktop and mobile in both themes. Five further browser tests cover support, access to administrative
patch notes, accessibility and operation without JavaScript. The Shopee navigation fixture now
applies theme before loading the page and uses distinct fixture identities for repeated runs. Its
mobile-dark case passed three consecutive runs. The browser tests use an isolated Shopee fixture
and the Hotmart tests stub email delivery. A local HTTPS smoke check verified the pinned download
through Node.

The next pass verified 767 application unit tests, 194 PostgreSQL integration tests with the visit
stress suite enabled, five browser tests for support and administrator notes, and four video tests.
The application and video typechecks, application lint and production build passed. This pass also translated
development scripts and storage diagnostics while preserving the existing package commands, flags,
persisted fields and user-facing text. The video lockfile resolved four `fast-uri` advisories. One
Zod advisory remains there because Remotion pins its version.

OpenAI lists January 6, 2027 for the shutdown of the video generator's text-to-speech model and
February 26, 2027 for `whisper-1` word timing. Plan a separate migration that preserves recorded
speech and verifies caption alignment. The platform's logo-studio transcription already uses
`gpt-transcribe`. [Text-to-speech guide](https://developers.openai.com/api/docs/guides/text-to-speech),
[file transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text#timestamps).

The administrative pass verified the account creation rollback and retry, concurrent submissions,
revocation of both reset link types, lead import across batch boundaries, and historical sales
eligibility and timestamp ties. Typecheck, lint, build, 767 unit tests, and six administrative
browser tests passed. The full PostgreSQL suite passed with 200 tests, including the visit stress
suite and the added date-format case. The GitHub queue was empty on recheck.

For account provisioning, keep the credential persistence and grant audit in one application
transaction, with Better Auth supplying password hashing and session handling. Add a contract test
when changing the authentication adapter or adding account-create hooks. The application now owns
the password recovery write transaction, while Better Auth still hashes passwords and redirects
existing recovery links. Keep the user row as the serialization point for credential and role
changes, including reset link issuance. Hash outside the transaction and revalidate the link inside
it. Check both Hotmart invitations and previously issued links when upgrading the auth adapter.

Recovery regression coverage exercises parallel submissions for the same link and for different
links, temporary-password issuance while recovery is hashing, profile password changes, and
single-use Hotmart invitations. Administrative invitations now wait for the delivery result so the
screen can distinguish successful delivery from a committed account whose invitation failed.
Provider delivery and retries can extend the admin request. Typecheck, lint, production build,
767 unit tests, 203 PostgreSQL integration tests with visit stress enabled, and 23 browser tests
for Hotmart recovery and administrative flows passed. The browser suite uses test email delivery.
Production email delivery remains unverified.

The confirmation audit traced the sign-in rate limits and password check through Better Auth,
the email delivery callback, the public route and the account transaction. Integration tests
cover concurrent redemption, expired links, address reassignment and returning to an earlier
address. Browser tests cover a new confirmation, sign-in, legacy link guidance and the effective
cache and referrer headers. During rollout, serve the new verifier and issuer together so old
instances cannot continue to accept address-only links. The existing administrative edit still
preserves the account's verification flag when it changes a verified address. Decide whether the
administrative change itself is sufficient proof before changing that policy or the current
account-edit workflow.

The profile device query now sorts once in PostgreSQL and maps the rows into the response.
Sharp returns its normalized photo buffer directly, avoiding a second copy of the image.
Administrative access-date fixtures now use the Brasília calendar day. Tests had sent the next
calendar day between midnight UTC and midnight in Brasília, where the production validator
correctly rejects a future purchase.

The combined browser check passed 26 scenarios for email confirmation, Hotmart recovery,
administrative accounts, manual access and administrative patch notes. The isolated mailer
check passed seven tests with provider responses simulated.

The WhatsApp pass traced public login help, the member profile, legacy redirect URLs, the
analytics insert, the staff visit guard and administrative contact edits. Concurrent requests
above the per-IP allowance still reached the redirect. The browser regression also exercised an
anonymous link with JavaScript disabled. Contact settings use one parameterized upsert and
expire the deployment's cached contact data on save. Local checks passed typecheck, lint, a
production build, 768 unit tests and 206 PostgreSQL integration tests with visit stress enabled.
The analytics limit is process-local and capture depends on the browser's navigation metadata.
Production ingress, cache sharing across replicas and actual click volume remain unverified.

The historical retention pass checked which ticket writes survive the retired inbox. Object
deletion stays outside database transactions, and failed objects keep their keys for retry. A
bounded update clears names and keys of previously deleted objects. The ticket cutoff uses
calendar years, with a strict comparison at the exact threshold. The new completion marker
allows backfill even when the former worker marked the current day complete. Retention runs
alongside the main worker loop and remains serialized across replicas. The PostgreSQL fixtures
exercise same-day retry, concurrent workers, legacy rows and preservation of staff attribution.
The fixtures simulate object storage. Production backlog size and object deletion remain
unverified.

The Hotmart webhook pass traced credential validation, bounded body parsing, event persistence,
duplicate delivery, reconciliation and administrative recovery. Legacy ignored refunds and
chargebacks require original provider metadata or a fresh redelivery. Recovery remains an
administrative operation and is not executed against production by the audit. The settings
route and the webhook continue to share the product-mapping lock. Processing still uses several
eligibility reads per mapped area, and the recovery batch prioritizes refunds. Measure pending
queue age and replay progress before changing its ordering or introducing a separate worker.
Typecheck, lint, the production build, 769 unit tests, 211 PostgreSQL integration tests with
visit stress enabled, and seven Hotmart browser and HTTP scenarios passed.

The entitlement pass traced Hotmart reconciliation, administrative grants and removals, member
guards, and SLL experience selection. The product module now owns both membership
reconciliation and source revocation. PostgreSQL fixtures exercise missing membership, the
other area of the same account, repeated revocation and an email change while a grant waits
for the account lock. The SLL experience now checks expiry before admitting a manual expert
preference, even for a member whose purchase still grants SLL from another expert. The
experience and profile expiry queries still express their own source predicates. Consolidating
those read models must preserve their ordering and public expiry wording. Typecheck, lint, the
production build, 769 unit tests and 214 PostgreSQL integration tests passed. Browser runs
covered manual access, the administrative notes and five expert course scenarios across
desktop and mobile, both themes, direct links and operation without JavaScript.

The course-media pass traced published materials, course covers, banners, tool downloads and
administrator draft previews. Integration fixtures verify cross-course denial, stale versions,
no-store responses and legacy download metadata. The separate production-build browser
scenario checks the same cover URL before and after revocation. The broader cache browser
suite exposed a keyboard focus issue in the administrative sidebar: a link could take focus
while the opening group still clipped it, and the scroll mask could fade the focus outline.
The shared sidebar clears its fade for visible keyboard focus and forced colors, leaves room
for the outline and immediately reveals a focused link when a group opens. The browser test
checks the full hit area and runs axe once the focused link is visible. Both production-build
browser scenarios passed using local test storage. The broader scenario covers desktop and
mobile layouts in both themes. Typecheck, lint, 769 unit tests and 216 PostgreSQL integration
tests passed. Production storage and rollout remain unverified.

The presence and progress pass traced the heartbeat write, online count and last-seen reads,
the SLL view endpoint and Server Actions for playback position and completion. Integration
fixtures exercise a malformed stored lesson ID, invalid JSONB strings, an older presence
write, the exact request allowance and two SLL writes queued behind the same transaction lock.
Progress serializes changes within a student and track. Publication and entitlement changes
do not share that lock, and the server orders requests by when they take the lock. The presence
cap applies per process. Validate actual replica counts, pool waits and ingress request rates
before setting a distributed limit or changing the database pool.

Typecheck, lint, the production build, 771 unit tests and 221 PostgreSQL integration tests passed.
Chromium passed 13 scenarios against the development server, including the welcome sequence,
no-JavaScript completion, the visual matrix and administrative notes. The production build
passed eight browser scenarios covering HTTP guards, notes and shared content caching. The
welcome suite uses direct database catalog fixtures and is configured to run in development.
In the experimental production run, a preceding SLL sign-in warmed the empty welcome index.
Inserting rows through SQL bypassed the publication invalidation. A dedicated production-build
scenario now warms the empty catalog, publishes and unpublishes through the admin panel, and
checks the next student navigation in both directions. Browser runs used local object storage.

The editorial pass traced publication, version rollback, and the data needed for lesson previews.
The PostgreSQL regression queues two restorations behind one node lock and verifies both the live
title and the prior version for tracks, banners, and resources. The lesson preview also checks an
explicitly cleared draft description on desktop and mobile in both themes. The production build,
typecheck, lint, 776 unit tests, 224 PostgreSQL integration tests and three production-build
Chromium scenarios passed. Importers run before the new web process
starts in the documented deployment path. A live SQL import bypasses application invalidation, and
tag propagation across production replicas remains unverified.

The catalog-order pass followed the buttons, drag input, archive and restore, node creation,
and course highlighting. PostgreSQL tests cover mixed track kinds, duplicate UUIDs with varied
casing, tied positions, queued moves, double restores and concurrent slug allocation and highlight
toggles. Root ordering shares one lock because track slugs are globally unique. Other node lists
lock by parent. An absolute drag request still uses the last submitted order if membership has not
changed. The deployment importers use their own locks and the normal startup sequence runs before
serving traffic.
Typecheck, lint, the production build, 776 unit tests, 229 PostgreSQL integration tests and four
production-build Chromium scenarios passed. The move buttons were exercised on desktop and at
mobile width, with local test storage.

The banner and resource pass traced editor saves, group publication, archive, restore, move,
and drag actions. A global lock per entity type protects creation and existing list membership;
the resource lock also covers publication because a group rename can update sibling resources.
An archived banner or resource keeps its stored position and is restored as a draft. Integration
tests queue an archive before a drag and verify that only a fresh list is accepted afterward.
Concurrent resource creation and publishing preserve all lesson links. The panel reads only the
history identifiers needed for its controls. Typecheck, lint, the production build, 776 unit
tests, 232 PostgreSQL integration tests and five production-build Chromium scenarios passed.
The browser run used local object storage and covered the banner move in desktop layout and
the resource move in mobile layout, then reloaded to check persistence. Production lock wait
times remain unmeasured.

The production-startup pass traced migration history, catalog and tool imports, the bundled
materials, playbook initialization, and supervisor exit codes. Schema migration and catalog
collection locks coordinate concurrent starts, with the latter also used by current admin
actions. Existing tool imports and playbooks are not replayed. The local tests use a dedicated
PostgreSQL database and a local object-storage fixture. Two processes running the packaged
`migrate.cjs` concurrently completed with one migration history, five Pri tracks, one Zé track,
three starter playbooks and one tools release. Typecheck, lint, the production build, 783 unit
tests and 234 integration tests passed. The Windows runner skipped the POSIX signal case. A
separate Linux container confirmed that SIGTERM during migration exits cleanly without starting
the web server or worker. Production lock waits, startup and shutdown remain unverified.

The catalog startup follow-up found a **medium-priority** scaling issue in
`src/features/sll/server/import-initial-content.ts` (`importInitialSllContent`) and
`src/features/ze-mauro/server/import-course.ts` (`importZeCourse`). On first install, the two
bundled catalogs issued 341 write statements while holding catalog locks. The new importers
allocate IDs in advance and insert each track's stages, modules, lessons and videos in batches.
Lesson references are set in the insert, including references to rows later in the same batch.
The same bundled input uses 31 write statements, excluding locks and transaction control.
The importers preserve draft and archived tracks on reruns and discard the pooled client if
rollback fails. Runtime packaging diagnostics and Panda Video comments now use English.

The fresh-database test verifies preview rollback, concurrent import, counts by expert, lesson
links and preservation of administrator edits. Two packaged `migrate.cjs` processes completed
against an isolated PostgreSQL database and local storage fixture, installing both catalogs and
one tools release. Typecheck, lint, the production build, 833 unit tests, 394 PostgreSQL
integration tests and six Chromium scenarios passed. The browser checks covered course access,
editor preview, cache invalidation and administrator notes. One POSIX signal test was skipped
on Windows. Production startup time and lock waits remain unmeasured. GitHub listed no open PRs.

The bundled materials pass followed the startup publisher and the authenticated download route.
The publisher compares the versioned file in bounded chunks and uses a database advisory lock to
coordinate application startups. The download route performs one indexed publication lookup before
opening the object. PostgreSQL integration tests cover simultaneous publishers, same-length
corruption, oversized objects without a length header, stalled reads, missing upload readback and
private HTTP errors. Chromium exercised a signed-in student downloading from an already open page
after a database archive without cache invalidation and received a 404. Typecheck, lint, the
production build, 783 unit tests, 240 PostgreSQL integration tests and six production-build
Chromium scenarios passed. The Windows runner skipped the POSIX signal case. Two packaged
initializers also completed against local PostgreSQL and an HTTP object storage fixture. The
fixture does not establish production storage behavior, and older app versions or external tools
can still write the same keys independently of the new lock.

The Loja Pronta video pass followed the CLI, bucket uploads, database slot replacement, both player
pages, and full, partial and caption responses. PostgreSQL tests cover competing publishers, invalid
captions, upload failure, current and stale versions, and media reads after revocation. The range
parser tests exercise the exact final byte, zero-length suffixes, reversed ranges, huge decimal
values and unsupported formats. The CLI published a pair and retained it when the next invocation
supplied invalid captions. Four Chromium scenarios against the packaged server used both players
and verified metadata loading, byte ranges, captions and revocation at desktop and mobile widths
in both themes. Typecheck, lint, the build, 787 unit tests and 244 PostgreSQL integration tests
passed. The Windows runner skipped the POSIX signal case. The browser and CLI used a local HTTP
object-storage fixture. Playback on production storage and ingress was not measured.

The follow-up found a race in `src/app/(member)/loja-pronta/videos/[slot]/route.ts` (`GET`).
The bucket could return an open stream or finish a caption read after the viewer lost access
or a replacement was published. `readAccessibleVideo` in `src/features/videos/server/videos.ts`
checks the current session, account, entitlement and slot in one statement before storage access
and again before the response. An open stream is canceled if the recheck rejects delivery. The
video response checks the actual byte count against the requested segment, and captions reuse the
bounded storage reader. Integration tests change the account, staff visit, session and publication
during storage reads. They also cover exact, truncated and oversized segments with no provider
length. A video already streaming can continue until that response ends. The extra indexed read
per delivered request trades database load for a smaller revocation window.

Typecheck, lint, the production build, 833 unit tests, 394 PostgreSQL integration tests and five
Chromium scenarios passed. The browser scenarios covered desktop and mobile widths, both themes,
and administrator notes using local services. The Windows runner skipped one POSIX signal test.

The private account images pass traced profile photos, the member logo gallery and download,
administrator previews, and the assigned delivery operator's logo download. PostgreSQL tests
simulate a commit acknowledgement loss and revoke the session after the action's initial access
check. They also verify gallery ownership, the bound on oversized storage responses, and delivery
downloads before and after completion. The Windows standalone server initially failed to load
Sharp. After including the missing native libraries, Chromium exercised member and administrator
image flows, desktop and mobile layouts, both themes, and profile uploads without JavaScript.
The profile update now evicts the request's cached session before refreshing the current view.
Typecheck, lint, the production build, 789 unit tests, nine isolated logo tests and 246 PostgreSQL
integration tests passed. The Windows runner skipped the POSIX signal case. A 20-case browser
run passed, followed by seven targeted scenarios against the final build, including display name
refresh and all four profile-photo viewport and theme combinations.
The browser and integration tests use local services. Production bucket latency and the storage
cost of disabling reuse of private images remain unmeasured.

The assisted delivery pass followed the configured workbook, initial approval, offer review,
operator assignment, workbook downloads and listing confirmation. The request validates the
workbook outside its database transaction and rechecks the selected offers by catalog key before
saving. The workbook preserves styles and untouched sheets, writes supplier text as inline cells,
and rejects oversized expanded entries, invalid shared-string references and excessively nested
worksheet XML. PostgreSQL tests update the price during the template read, change the assignment
during a workbook download, and verify that release and reassignment to the same operator invalidate
the earlier confirmation form. Migration 0083 adds a nullable assignment identifier for existing
deliveries, with new claims receiving a unique value. During a rollout, workers running the earlier
application version still use the earlier confirmation rules. The real Seller Centre import and
the current production template remain unverified.
Typecheck, lint, the production build, 792 unit tests and 246 PostgreSQL integration tests passed.
The integration suite ran concurrent production migrators on a fresh database. The schema
generator reported no additional changes. The Windows runner skipped the POSIX signal case.

The delivery credential pass traced the queue, detail page, reveal action, both download paths,
claim, confirmation and recovery. The initial response and queue projections exclude member
credentials. The reveal action requires the current assignment and a live staff session, and writes
an audit entry before returning the login and password. Staff role and session checks use the same
account-before-session lock order as account administration. Integration tests cover disclosure to
the assignee only, a revoked session during claim, role removal, recovery permissions, completion,
and rejection of ciphertext for a different shop. Four Chromium scenarios exercised the packaged
server across both themes and viewport sizes, including one without JavaScript. The browser tests
seeded the assignment directly. The integration tests exercised the claim operation with local
storage. Typecheck, lint, build, 792 unit tests and 246 PostgreSQL integration tests passed. The
Windows runner skipped the POSIX signal test. The real Seller Centre and the production rollout
remain unverified. Existing copies of a disclosed credential can only be revoked in Shopee.

The banner kit pass followed preview generation, approval, PNG download, session revocation and
the render cache. PostgreSQL tests change the brand, approval, entitlement and session while the
renderer runs and verify the response against the new state. The queue tests confirm that one
account cannot reserve every slot and that failed jobs free capacity. The renderer accepts owned
PNG inputs and applies an 8 MiB object limit, a read deadline and an input pixel limit. Typecheck,
lint, the production build, 792 unit tests and 250 PostgreSQL integration tests passed. Seven
Chromium scenarios passed against the packaged server and local storage, including approval and
download on desktop and mobile in both themes, and forms without JavaScript. The Windows runner
skipped the POSIX signal case. Replica-wide saturation and production storage latency remain
unmeasured.

The store automation pass traced authorization through brand and listing preparation, job
creation, worker dispatch and uncertain-result reconciliation. Regression tests change the
authorization before and after media upload, process a legacy job with no recorded authorization,
and revoke listing access while the worker reads the baseline. Typecheck, lint, the production
build, 792 unit tests and 254 PostgreSQL integration tests passed. The Windows runner skipped
the POSIX signal case. The packaged migrator and a one-cycle worker completed against an isolated
database and local storage with the marketplace disabled. Shopee calls were simulated. Concurrent
brand preparations can still upload more than one media object before the queue deduplicates
their writes. The provider may retain an uploaded object if preparation is interrupted.

On 2026-11-13, an integration test held the first worker inside its baseline read and verified
that another worker could process an independent store while leaving the second edit queued.
Activation tests cover concurrent requests, disconnect, a definitive rejection and read-back
after a lost response. Unit tests cover duplicate expected and returned option combinations,
out-of-range indexes, missing stock and an incomplete provider response with existing models.
Typecheck, lint, the production build, 795 unit tests and 257 PostgreSQL integration tests
passed. The Windows runner skipped one POSIX signal test. The marketplace transport was
simulated. The GitHub repository returned zero open PRs.

The batch publication pass exercised offer selection, reconnection before queueing, reconnection
before dispatch, legacy rows without an authorization, explicit reconfirmation, entitlement
revocation between variation creation and activation, and read-only reconciliation after a lost
activation response. Catalog fixtures cover missing, unexpected, duplicate and overlapping listing
IDs. Reconciliation also rejects a different remote ID even when the SKU and title match. The
production build, typecheck, lint, 795 unit tests and 265 PostgreSQL integration tests passed.
Concurrent migrators applied migration 0085 on a fresh local database. One POSIX signal test was
skipped on Windows. The marketplace transport was simulated, and the GitHub repository returned
zero open PRs. Large-catalog API latency and production rollout remain unverified.

The supplier feed pass verified equal and out-of-order snapshots, retirement of missing parent
and variant stock, a refresh requested during preparation, and a concurrent mapping correction.
Lock tests cover contention and lost acquisition and release responses. Typecheck, lint, the
production build, 795 unit tests and 266 PostgreSQL integration tests passed, including
concurrent migration of an empty database. One POSIX signal test was skipped on Windows.
Supplier and Shopee transports were simulated. The GitHub repository returned zero open PRs.

The metrics pass verified that duplicate listing details, foreign counters, reconnection and
revoked access invalidate a run after its first batch was staged. A failure streak of 100 runs
still exposes the last successful collection. Tests also reject unsafe counters, invalid
dates, a report extending past its collection, and a run completed after the evaluation
cutoff. The build, typecheck, lint, 797 unit tests and 270 PostgreSQL integration tests passed.
One POSIX signal test was skipped on Windows. Shopee responses were simulated, and the GitHub
repository returned zero open PRs. The external traffic-report provider was not exercised.

The assistant advice pass verified the three-attempt daily quota and single reservation per run
under concurrent requests. Provider fixtures cover successful advice, stored priorities outside
the current candidates, incomplete status, an oversized streaming body, reconnection, entitlement
revocation and a newer completed collection during a request. The production build, typecheck,
lint, 797 unit tests and 275 PostgreSQL integration tests passed. The migration passed with two
concurrent migrators on a fresh database. One POSIX signal test was skipped on Windows. The
OpenAI transport was simulated and zero open pull requests were returned. Real provider behavior
and the project's data-retention settings remain unverified.

The SLL plan pass verified concurrent plan creation, progress ownership and idempotency, active
plan protection, preservation of archived progress, the seven-day boundary and revocation before
subsequent writes. Playbook tests reject a published lesson from the other expert. Typecheck,
lint, the production build, 797 unit tests and 275 PostgreSQL integration tests passed. Six
Chromium scenarios passed against the development server with local storage, including desktop
and mobile in both themes, an intake form without JavaScript, and the administrative views.
The administrative browser scenario checks page accessibility. The lesson validation write is
covered by integration tests. One POSIX signal test was skipped on Windows. The GitHub
repository returned zero open PRs.

The course progress pass used a PostgreSQL lock to hold a Pri lesson view until the initiating
session had been removed, then verified that the pending write was refused. Integration tests
also verify late position updates, archive and session checks for Zé completion, and preservation
of the first completion time. The build, typecheck, lint, 797 unit tests and 276 PostgreSQL
integration tests passed. Four Chromium scenarios passed across the two courses, including
desktop and mobile coverage and completion without JavaScript. The Pri fixture now grants the
same effective entitlement required by the application. Its passing run logged transient
connection resets on the development server. One POSIX signal test was skipped on Windows.
The GitHub repository returned zero open PRs.

The learning-media delivery pass changed lesson materials, covers, banners, tools and draft
media to recheck current access and file selection after storage opens. PostgreSQL tests replace
a material, revoke its initiating session and archive a tools resource during storage open.
Each denial cancels the stream. Typecheck, lint, the production build, 797 unit tests and
278 integration tests passed. Three Chromium scenarios passed against the production build
using Next start and local object storage. They covered an already open browser, cover changes,
resource archival and private cache behavior. One POSIX signal test was skipped on Windows.
The GitHub repository returned zero open PRs.

The administrative media pass used storage gates to remove the initiating role or expire the
session while lesson attachments, covers and banners were uploading. PostgreSQL tests also verify
that a slower attachment upload cannot replace a newer committed file, a session switched to an
impersonated visit cannot remove a cover, and an object referenced by a committed update survives
cache invalidation failure. Typecheck, lint, the production build, 797 unit tests and 283
integration tests passed. Three Chromium scenarios against the production build with Next start
and local object storage covered draft cover upload, preview and removal, revocation, and cache
behavior. One POSIX signal test was skipped on Windows. GitHub returned zero open PRs.

The follow-up presence pass found that `src/app/api/presence/route.ts` checked a cached session
before reading the body, and `src/features/presence/server/record.ts` could subsequently write
after the session had been removed. The write now checks the initiating session, its expiry,
staff impersonation, account blocking and first-password state in the same statement as the
upsert. The check uses the statement snapshot. The body has a five-second deadline, and the
existing write suppression and device fallback still apply. The test removed the session after
the route started reading and verified a 401 with no presence row. A second test verified a 408
and stream cancellation when the body stopped delivering data. The request limit still applies
per process after session lookup. Query plans and ingress behavior under load remain unverified.
Typecheck, lint, the production build, 797 unit tests and 286 PostgreSQL integration tests
passed. Two Playwright scenarios exercised anonymous, cross-origin, authenticated and invalid
path requests on the development server. One POSIX signal test was skipped on Windows. The
GitHub repository returned zero open PRs.

The presence privacy pass closed two related findings. **Medium, data exposure:**
`src/features/presence/presence.ts`, `normalizePresencePath` and `describePresence`, now keep a
canonical member page, a canonical lesson ID or an unknown-page marker. Previously the panel
displayed arbitrary segments of unrecognized paths. Existing rows receive the same safe display
labels and are replaced by canonical values on subsequent heartbeats. No migration rewrites
historical rows that have yet to receive another heartbeat. **Low, read consistency:**
`src/features/admin/server/online.ts`, `getOnlineStudents`, now reads its list and uncapped count
in one PostgreSQL statement. The query orders tied timestamps by account ID, applies the same
visibility condition to both reads, and excludes future timestamps. `/admin/online` now renders
the 120-second window from the shared constant. The database tests covered an empty result,
both time boundaries, a future timestamp, hidden accounts, masked legacy values and a list
larger than the 500-row cap. Typecheck, lint, the production build, 798 unit tests and 289
PostgreSQL integration tests passed. Four Chromium scenarios passed against Next start with
the production build, covering desktop and mobile in both themes. A POSIX signal test was
skipped on Windows. The GitHub repository returned zero open PRs. Query plans at production
scale remain unverified.

The Bling pass found two high-priority issues in `src/features/bling/server/connection.ts`.
`finishBlingAuthorization` called the provider before committing the single-use OAuth claim,
so a database rollback could leave an already exchanged code eligible for another attempt.
It also saved the connection using the administrator session observed before the provider calls.
The claim now commits before provider I/O. The save locks and checks the initiating account and
session, the current authorization, and its deadline. A new attempt replaces older attempts for
the shared pilot, and disconnect clears pending attempts. `readBlingPreview` now checks the
initiating session and connection version before returning catalog results. Only a remote
authorization error for the same connection version can revoke it. Catalog reads and the OAuth
exchange release the database lock before calling the provider. Refresh still holds the shared
lock through a bounded provider call to prevent concurrent token rotation. A process crash
after a remote rotation and before local commit can still require reauthorization. Preview
requests from different administrators can overlap, so account-wide provider throttling remains
an operational follow-up. `src/features/bling/server/client.ts` now cancels non-success response
bodies, rejects invalid UTF-8 and enforces the request deadline through body consumption.
The PostgreSQL tests paused a callback at the provider, verified its committed claim and
rejected a concurrent replay. They also removed the initiating role, disconnected during a
callback, and expired a session during a catalog read. Typecheck, lint, the production build,
799 unit tests and 292 integration tests passed. One POSIX signal test was skipped on Windows.
Four Chromium scenarios against the production build verified the callback and panel in both
themes on desktop and mobile. The provider transport was simulated. GitHub returned zero
open PRs.

The speech and webhook intake pass found two authorization gaps. **Medium, quota and data
access:** `src/app/(member)/loja-pronta/marca/transcrever/route.ts` lacked the staff-visit guard
and checked entitlement before receiving audio. The route now refuses and audits staff visits,
rechecks the initiating session, effective entitlement and brand stage before contacting OpenAI
and before returning text, and uses a fixed filename. Provider errors log type and status without
raw messages. A 15-second body deadline bounds the upload, and browser cancellation propagates to
the provider request. Revocation after the preflight can still occur during provider processing,
so the final check protects delivery of the text. **Medium, credential rotation:**
`src/app/api/hotmart/webhook/route.ts` validated the token only before reading the body. Before
changing purchases or access, `processHotmartEvent` now checks the stored credential version
under the same lock used to update it. The 10-second read deadline cancels a stalled webhook body
and returns a retryable status. Already processed duplicates remain read-only. Both routes keep
their byte limits, and neither stores the inbound body. Ingress behavior and provider billing
after cancellation remain unverified.
The tests revoked a session during upload, removed entitlement during transcription, and
replaced the webhook token during body read. They verified the fixed upload filename, blocked
staff visits, retryable webhook timeouts and cancellation of the body stream. Typecheck, lint,
the production build, 800 unit tests and 298 PostgreSQL integration tests passed. Two
Playwright scenarios covered the microphone interface and the Hotmart intake response. OpenAI
transcription was simulated, and the GitHub repository returned zero open PRs. One POSIX signal
test was skipped on Windows.

The runtime readiness pass found **medium-priority** issues in `src/server/runtime-health.ts`
and `scripts/run-assistant-worker.ts`. A worker clock in the future could keep a dead process
eligible, stale rows could accumulate after forced exits, and a one-shot maintenance run could
report readiness for a stopped service. Heartbeat writes and reads now use PostgreSQL time.
Readiness accepts only assistant timestamps in the previous 90 seconds, and the hourly worker
maintenance removes assistant rows older than one hour. Migration `0088` indexes the service and
timestamp used by both operations. The continuous worker serializes its writes and drains the
last write before deleting its row during graceful shutdown. It resets its failure count only
after processing the claimed job successfully or completing an idle cycle.

`src/app/api/health/route.ts` now shares each in-flight check within a process and returns 503
after four seconds even if pool checkout is pending. PostgreSQL client reads are bounded to two
seconds after checkout. `/api/health/storage` forwards a five-second cancellation signal to its
S3 check. The worker still reports process and database reachability. Queue throughput and
external provider health require separate observations.
Typecheck, lint, the production build, 800 unit tests and 301 integration tests passed.
The readiness tests used a real PostgreSQL table lock and a pending probe, and two migrators
concurrently applied the migrations to a fresh database. A local smoke test observed HTTP 503
before the packaged worker started and HTTP 200 after its first heartbeat, using Next start
with the production web build. One POSIX signal test was skipped on Windows. GitHub returned
zero open PRs. Production health-check and S3 behavior remain unverified.

The support attachment pass found a **medium-priority** retention issue in
`src/features/support/server/maintenance.ts`. One run could make 500 sequential object deletes
and keep selecting the same failed rows ahead of untouched rows. The worker now sends one
bounded multi-object request per batch, records per-key successes, and prioritizes unattempted
attachments ahead of retries. It defers failures for 15 minutes while keeping the day incomplete.
The database operations use the same connection that holds the retention lock. Historical support
objects with a live reference on another ticket are preserved. The worker only sends recognized
support keys to storage, and migration `0089` adds the retry timestamp and an index for checking
unpurged references. Already redacted tickets are revisited if their message body remains present.
The storage adapter rejects unidentified per-object failures and detects repeated pagination
tokens, including cycles spanning more than one page. Bucket versioning and lifecycle rules still
need deployment evidence to determine when older object versions are physically removed.
Typecheck, lint, the production build, 800 unit tests and 304 PostgreSQL integration tests
passed. The tests covered partial S3 results, shared references across open and closed tickets,
retry cooldowns, concurrent workers and pagination cycles. The object storage transport was
simulated. One POSIX signal test was skipped on Windows, and GitHub returned zero open PRs.

The assistant lease pass found a **high-priority** race in `collectStoreMetrics`: an expired
attempt could mark staged marketplace metrics as complete after another worker had reclaimed the
job. The metrics commit now locks and checks the exact attempt before publishing its run. A lost
attempt marks only its own run as failed and removes its staged snapshots. The same guard covers
batch evaluation, clone experiment creation and follow-up scheduling. `claimAssistantJob` uses
PostgreSQL time for due jobs and lease deadlines. `processAssistantJob` checks the result of its
completion update and stops sending periodic renewals once it detects a lost lease. Confirmed
marketplace writes still persist their acknowledgement through the established reconciliation path.
Follow-up evaluations are inserted in one batch. A worker interrupted before it can clean up its
staged collection can still leave an unpublished running record for later maintenance.
The PostgreSQL regression test reclaimed a collection during marketplace I/O and verified that
only the replacement could publish metrics. Existing tests covered both an expired publication
that had not sent a request and an acknowledged write that arrived after expiry. Typecheck,
lint, the production build, 800 unit tests and 305 integration tests passed. Marketplace calls
were simulated. One POSIX signal test was skipped on Windows, and GitHub returned zero open PRs.

The collection maintenance pass closed the remaining **medium-priority** cleanup gap in
`src/features/assistant/server/metrics.ts` and `collection-maintenance.ts`. Migration `0090`
records the owning job attempt on new runs. Each staged batch checks that attempt and locks the
running collection before writing. Hourly worker maintenance processes at most ten abandoned
runs, marks them failed and removes their staged snapshots in the same transaction. The cleanup
rechecks ownership under the job lock and skips busy jobs. Historical runs without an attempt get
a one-day grace period and stay protected while their account has an active collection job.
Completed runs and their snapshots stay available. The old worker's write behavior during a
mixed-version deployment remains a rollout consideration.
PostgreSQL tests covered expired, superseded and deleted jobs, legacy grace, completed history,
and a job locked by a concurrent transaction. Typecheck, lint, the production build, 800 unit
tests and 306 integration tests passed. Two concurrent migrators also applied the schema to
a fresh database. One POSIX signal test was skipped on Windows. GitHub returned zero open PRs.

The publication observation pass addressed a **medium-priority** scaling issue in
`src/features/assistant/server/operations.ts`, `evaluatePublicationBatch`. The former query
sent one parameter per historical run and built an application-side matrix of all five products
across the entire history. `server/publication-observation.ts` now uses one database snapshot and
window functions to find the latest shared restart, returning at most five endpoint rows. It
preserves the inclusive five-day threshold and restarts after missing samples, category changes,
view-counter resets and equal sample times. Invalid listing IDs are refused before querying, and
unsafe view or category values cannot become comparison endpoints. PostgreSQL still scans the
relevant history. Query plans at production scale and the separate category experiment history
remain open for review.
The PostgreSQL regression compares the returned baseline to the previous application algorithm
for valid counters and exercises the exact five-day boundary, a late completion and an unsafe
counter. Typecheck, lint, the production build, 800 unit tests and 307 integration tests passed.
One POSIX signal test was skipped on Windows. GitHub returned zero open PRs.

The category experiment pass addressed the remaining **medium-priority** history read in
`src/features/assistant/server/experiments.ts`. The reader previously loaded all intermediate
snapshots into Node.js and traversed them for every experiment. `category-observation.ts` now
checks each distinct listing's history once and returns at most two results per experiment.
The connection, experiments, baselines and latest collection use the same read-only PostgreSQL
snapshot. Future collections are excluded, while historical completed rows without a recorded
completion time remain eligible. A missing sample or category change invalidates the comparison.
Counter resets affect only their own metric, and the authorized traffic report remains the
preferred source when it covers the experiment's period. PostgreSQL still scans the history from
the oldest baseline, so production plans and latency remain unverified.
Integration tests covered shared listings with different baselines, counter resets, missing
snapshots, shop ownership, future completions and the report cutoff. Typecheck, lint, the
production build, 800 unit tests and 308 integration tests passed. Four Chromium scenarios
visited the comparison page without a marketplace connection on desktop and mobile in both
themes. One POSIX signal test was skipped on Windows. GitHub returned zero open PRs.

The category experiment write pass found a **medium-priority** stale-authorization window in
`src/features/assistant/server/experiment-actions.ts`. The action previously read and assembled
shop-wide observations before locking the experiment. A queued request could then save after
entitlement or marketplace authorization changed. `experiment-write.ts` verifies the original
Shopee authorization, the initiating session, the SLL entitlement and the expert under the
transaction locks before selecting the most recent completed collection and the two listings.
It rejects staff visits and preserves idempotent submission of the same pair and baseline.
Expiry is checked against the statement time after waiting for the account lock. The form also
rejects nondecimal values without relying on JavaScript coercion. The page can still render an
earlier collection while a newer one is being saved. The action intentionally uses the latest
eligible collection at save time.
The PostgreSQL test queued a write behind an advisory lock, rotated the Shopee authorization,
removed and expired SLL access, and switched the session to a staff visit. Each change blocked
the write. Two concurrent valid submissions created one experiment. Typecheck, lint, the
production build, 800 unit tests and 309 integration tests passed. One POSIX signal test was
skipped on Windows. GitHub returned zero open PRs.

The automatic clone experiment pass found a **medium-priority** authorization and read-volume
issue in `src/features/assistant/server/clone-observation.ts`. A clone completed under a previous
authorization could be paired with a collection for the same shop after reconnection. The branch
records the authorization on new collections in migration `0091` and requires it to match the
current connection and the completed clone. The writer also rechecks SLL entitlement under the
account lock. Rows without an authorization remain readable in historical views and are skipped
by automatic experiment creation. The candidate query excludes existing pairs, and the snapshot
query fetches only the candidate listing IDs. The writer validates both listing and category IDs
and skips a clone whose reported ID matches its source. Clone history still grows with the shop,
and the candidate query plan remains unverified at production scale.
The PostgreSQL integration exercised idempotency, an SLL-only entitlement, reconnection with
an old collection or old clone, a clone reporting its own source ID, and SLL access removal.
Typecheck, lint, the production build, 800 unit tests and 309 integration tests passed. Two
concurrent migrators applied the schema to an empty database. Marketplace calls were simulated.
One POSIX signal test was skipped on Windows, and GitHub returned zero open PRs.

The marketplace history pass found a **medium-priority** attribution issue in `metrics.ts`,
`advice.ts`, `experiments.ts` and the publication observation reader. A same-shop reconnection
could combine counters from different authorizations, or use an earlier collection as input for
new AI advice. `observation-scope.ts` defines the shared history predicate. Once the shop has an
attributed collection, the current views and comparisons use only its active authorization.
Legacy-only history remains visible, but neither a new advice request nor a previously saved
AI response uses an unattributed run. The metrics reader uses a single read-only snapshot and
does not fetch encrypted tokens. Advice rechecks the current authorization and source run at
reservation and persistence. Publication evaluations already marked complete retain their
stored result. Legacy rows are not assigned a guessed authorization.
Typecheck, lint, the production build, 800 unit tests and 310 integration tests passed. The
integration regression checked legacy display, isolation after reconnection and suppression of
AI requests before a current collection. Four Chromium scenarios verified the SLL plan's
waiting state and the switch to current data on desktop and mobile in both themes. A presence
warning occurred in the browser run. One POSIX signal test was skipped on Windows. GitHub
returned zero open PRs.

The collection queue pass found a **medium-priority** authorization and availability issue.
`src/features/assistant/server/actions.ts` previously refreshed credentials while handling the
form, then queued a job with a deduplication key shared by all authorizations for the account.
`collection-request.ts` now rechecks the initiating session and entitlement, reads only the
local connection ID, reuses due or running work, and deduplicates per authorization. Migration
`0092` adds the authorization to queued collections from manual requests, connections, clones,
publication batches and recurring work. The worker checks it inside the Shopee connection lock
before decrypting or refreshing tokens. Existing unbound jobs can start once under the active
connection and bind their authorization at the first collection write. Subsequent jobs inherit
that authorization. A request already dispatched before revocation can still complete remotely;
the collection commit separately checks the current authorization before publishing metrics.
The PostgreSQL test verified duplicate requests, reconnection in the same request window,
expired credentials, and refusal after the initiating session was removed. Typecheck, lint,
the production build, 800 unit tests and 311 integration tests passed. Four Chromium scenarios
submitted the form and verified the queued authorization on desktop and mobile in both themes.
The browser run logged one presence warning. Marketplace access was simulated. One POSIX signal
test was skipped on Windows, and GitHub returned zero open PRs.

The collection scheduling pass found a **medium-priority** race in
`src/features/assistant/server/operations.ts` (`claimAssistantJob`, `scheduleNextCollection`).
Row locking let two workers claim different collection jobs for the same account. Bucketed
schedule keys could also leave multiple recurring jobs after closely spaced collections.
The queue skips accounts with a running collection, then takes a nonblocking account lock and
rechecks before claiming a row. Read Committed gives that recheck a fresh database snapshot.
Recovery handles expired and missing leases before selecting new work. Interrupted publication
writes still require reconciliation when the provider may have received them. Migration `0093`
adds a partial unique index for pending periodic jobs per account and authorization. An early
manual refresh preserves the current schedule, and a retry can coexist with a future periodic
job. Existing schedule rows can still run, including duplicates already present at upgrade.
The concurrency guarantee applies to workers running the updated claim code.

PostgreSQL regressions covered concurrent claims, progress for another account, recovery from a
missing lease, a manual refresh ahead of the schedule, and exhaustion of overlapping legacy
jobs. Typecheck, lint, the production build, 800 unit tests and 314 integration tests passed.
Four Chromium scenarios verified the manual request on desktop and mobile in both themes.
Marketplace responses were simulated. One POSIX signal test was skipped on Windows, and
GitHub returned zero open PRs.

The Shopee transport pass found a **medium-priority** connection and error-handling issue in
`src/features/shopee/server/client.ts` and `resources.ts`. Token exchange, resource reads and
writes, and media uploads left non-success response bodies unread. The shared reader now
cancels those bodies, keeps the numeric HTTP status for diagnostics, applies the request
deadline during bounded body reads, and rejects invalid UTF-8 before JSON parsing. These
changes retain the existing HTTP failure classification and single-attempt provider writes.
The resource adapter keeps signed requests behind the approved path wrappers, reuses its
validation schemas, and avoids a second byte copy for ordinary image buffers.

A separate **medium-priority** observability issue affected assistant jobs and collection runs.
`operations.ts` and `metrics.ts` labeled unexpected local failures as provider outages and
cleanup could replace the original error. The worker now records internal failures separately
and logs the job ID, attempt, outcome and a numeric HTTP status or a validated SQLSTATE when
available. It omits raw messages, query parameters and provider response bodies. A collection
still keeps a periodic successor after an internal failure. If its immediate cleanup fails,
the caller receives the original error and existing maintenance can remove the staged data.

Typecheck, lint, the production build, 810 unit tests, and 316 PostgreSQL integration tests
passed. Four Chromium scenarios verified the manual refresh on desktop and mobile in both
themes, with one presence warning. Provider responses were simulated, including rejected
statuses and stalled response bodies. The Windows run skipped one POSIX signal test. GitHub
returned zero open PRs.

The listing pagination pass found a **medium-priority** data integrity issue. The collection
and SKU search had separate traversal logic, and both could accept an omitted item array on
a terminal page even if the provider reported a nonzero total. `src/features/shopee/item-list.ts`
now validates nonterminal pages and optional cursor and count fields. The shared reader in
`src/features/shopee/server/listing-pages.ts` compares the highest reported total for a status
with the number of unique listing IDs, rejects nonadvancing cursors and stops at the existing
100-page boundary. The collection preserves the latest complete metrics after a failed read.
Publication refuses to proceed when its duplicate check cannot cover the advertised catalog.

The SKU search still reads the remote catalog for each lookup. Listing IDs can overlap across
pages and statuses, so repeated IDs are counted once per status and their details are fetched
once per search. Offset pagination cannot prove a stable catalog snapshot while remote
listings change. Without a provider total, the reader still uses the terminal page as the
end of the traversal. The live endpoint contract could not be verified from the provider
reference, so the regression uses synthetic responses.

Unit coverage includes invalid numeric values, missing items and cursors, repeated offsets,
overlapping IDs and the exact page limit. A PostgreSQL regression verifies preservation of
the previous metrics and refusal before sending a publication write. Typecheck, lint, the
production build, 815 unit tests and 317 integration tests passed. Four Chromium scenarios
verified manual refresh on desktop and mobile in both themes, with one presence warning.
One POSIX signal test was skipped on Windows, and GitHub returned zero open PRs.

The Shopee authorization pass found a **high-priority** stale-session and entitlement gap in
`src/features/shopee/server/connection.ts`. Finishing a callback matched the state to a session
ID but did not verify that session in the database. A sign-out, account block, password reset,
pilot-role change or entitlement loss during the token exchange could still leave a saved
connection and a queued collection. The callback now verifies live state before consuming
the code and again in the transaction that saves the connection. The account and session
checks run under the entitlement advisory lock and row locks. Intent expiry uses PostgreSQL
time, and the one-use claim still commits before the external call. If access changes after
the remote exchange starts, the provider may already have rotated tokens. The response is
discarded locally, and an existing authorization for the same shop may require reconnection.

A **medium-priority** configuration issue in `src/features/shopee/authorization.ts` allowed
ambiguous partner ID coercions and treated a delimiter-only live pilot list as unrestricted.
Only a safe positive integer or its decimal string is accepted for the partner ID.
The pilot list accepts an empty setting for unrestricted live access or a list of nonempty
account IDs. A malformed setting disables the integration through the existing configuration
validation and logs the invalid field name.

PostgreSQL regressions exercised session deletion and expiry, a staff visit, a temporary
password, account blocking, entitlement removal, loss of the role granting pilot access and
a store phase reset, each before and during token exchange. Typecheck, lint, the production
build, 817 unit tests and 325 integration tests passed. Twenty Chromium scenarios passed in
desktop and mobile profiles in both themes, including native form submissions with JavaScript
disabled. Shopee was simulated, one POSIX signal test was skipped on Windows, and GitHub
returned zero open PRs.

The Shopee setup transition pass found a **medium-priority** race in
`src/features/shopee/server/actions.ts`. Continuing to products verified the token first
and updated the store separately. A disconnected or replaced authorization could still
advance the store, and a staff visit could invoke the action through the default recorded
policy. `advanceWithShopeeConnection` rechecks account and session access and locks the
verified authorization before advancing the store. The action is blocked during staff visits.
Repeating the action for a store already at products still succeeds with a valid connection.
The preceding phase transition also checks the current session and entitlement in its write
transaction. Disconnect rechecks the initiating session after obtaining the connection lock
and leaves both the connection and pending authorization intact if access was lost.

PostgreSQL regressions covered the expected phase, repeated submission, sandbox rejection,
session loss while disconnect waits for its lock, and session loss or an authorization change
after a refresh. The browser regression revoked the connection after rendering the continue
button and verified that only restoring the connection allowed progression. Typecheck, lint,
the production build, 817 unit tests, 330 integration tests and 24 Chromium scenarios passed.
The browser profiles covered desktop and mobile in both themes. Shopee was simulated, one
POSIX signal test was skipped on Windows, and GitHub returned zero open PRs.

The Shopee intent pass found a **medium-priority** authorization gap at the start of the flow.
`beginShopeeAuthorization` could replace an active intent after the initiating session or
entitlement was lost while waiting for the connection lock. The transaction now verifies the
current account, session, entitlement, pilot role and applicable setup phase before changing
intents. SLL entry also requires current Pri access at both start and return. The callback
checks that the intent belongs to the initiating session and application before acquiring the
shop lock. Expired-state deletion moved from every start request to hourly worker maintenance
in batches of at most 5,000 rows. The maintenance uses the existing expiry index and leaves
locked rows for a later pass.

The automatic callback in `src/app/api/shopee/callback/route.ts` now honors the configured
callback mode and uses the configured origin, no-store and no-referrer for each redirect,
including blocked visits and failures. Application logs record the failed stage and safe
provider status when available. Upstream request logs can still see the original callback
query, so their redaction remains a deployment verification item.

PostgreSQL regressions covered a revoked session at start, changed Pri access, expiry cleanup
and a callback for an unknown intent while the shop lock was held. Typecheck, lint, the
production build, 817 unit tests, 334 integration tests and 24 Chromium scenarios passed.
The browser suite verified sanitized redirect headers and destinations in desktop and mobile
profiles in both themes. Shopee was simulated, one POSIX signal test was skipped on Windows,
and GitHub returned zero open PRs.

The SLL calculator pass found a **medium-priority** correctness issue in
`src/features/sll/tools/calculations.ts` (`suggestPrice`). The search skipped bands when
nominal fees plus target margin reached 100 percent. At some prices, separately rounded
fees can still leave enough to cover the cost. The search now checks one rounding period
when the nominal slope is nonpositive and rounding can affect feasibility. Each later period
has the same rounding pattern and can only reduce the result or leave it equal. A positive
slope still uses the interval bounded by the maximum rounding error. The search visits
ordered bands and returns the first matching price, reusing validated costs and the current
band without constructing a full result for each candidate. Its longest positive-slope
interval is 50,001 candidates, and a nonpositive slope checks at most 10,000 per band.

`roasRoundedUp` now uses one bounded integer ceiling operation. It rejects cents outside
the calculator's monetary range, keeping intermediate values safe. The calculator's form
reader rejects oversized values and file parts before parsing. The redisplay value can
still be shortened. The fee schedule and its source dates were not refreshed in this pass.

Tests exercised the one-cent price at and above the nominal threshold, infeasible costs,
ROAS limits and nontext form parts. Typecheck, lint, the production build, 819 unit tests and
334 integration tests passed. Four Chromium scenarios submitted the calculation and verified
the one-cent result on desktop and mobile in both themes. One POSIX signal test was skipped
on Windows. GitHub returned zero open PRs.

The Shopee price pass found a **medium-priority** consistency issue. Recovered catalog review
could save prices above the publishing payload limit, and supplier matching and remote
verification could treat a fractional-cent price as the agreed value after rounding.
`src/features/shopee/price.ts` provides the existing R$ 1,000,000 ceiling and exact-cent
validation. Recovered review and publication forms parse decimal text into cents directly.
The publication payload and both remote confirmation paths now require whole cents. A
fractional price received after an external write leaves the recovered job unconfirmed and
prevents activation. Previously stored prices outside the supported range require review
before publication.

Typecheck, lint, the production build, 822 unit tests and 335 integration tests passed.
The PostgreSQL regression used a simulated Shopee response and verified that a mismatched
model price blocked activation. Four Chromium scenarios accepted the exact cap, rejected
one cent above it and checked the stored price in both themes and viewport sizes. One POSIX
signal test was skipped on Windows. GitHub returned zero open PRs.

The recovered catalog write pass found a **medium-priority** authorization and observability
gap in `src/features/legacy-stores/server/catalog-actions.ts` and `catalog-data.ts`. The
request guard could become stale before import or review committed. Both member actions now
check the account, underlying entitlement and initiating session under the account lock.
The existing staff visit policy continues to allow a current, recorded visit. Reviews retain
the imported row lock and verify the recovery source before updating. They validate the
revision as a positive PostgreSQL integer, stop before overflow, and update only the three
reviewed JSON fields. A storage or database failure gets a retry message and a log containing
the operation and a validated SQLSTATE when available. A stale revision still gets the
conflict message. Failure to roll back discards the database connection.

The PostgreSQL regression verified that two submissions with the same revision commit once
and that losing the session while waiting for the account lock prevents import and review.
Typecheck, lint, the production build, 822 unit tests and 335 integration tests passed.
Four Chromium scenarios forced a write failure, checked the retry message, and verified that
the saved price was preserved on desktop and mobile in both themes. One POSIX signal test
was skipped on Windows. GitHub returned zero open PRs.

The recovered publication confirmation pass found a **medium-priority** race and an
unnecessary provider call in `src/features/legacy-stores/server/publication-actions.ts`
and `publication-data.ts`. The action could refresh tokens for a stale confirmation, and
the saved request could use the time captured before a lock wait. Preparing, reviewing
and confirming now recheck the initiating session in the write transaction. Confirmation
rejects staff visits and uses the PostgreSQL statement clock at the queue transition.
Review and confirmation read the current connection locally and lock the matching
authorization while writing. New option snapshots carry their authorization and require
fresh preparation after reconnection. Existing option rows without an authorization can
still be reviewed against the active connection. Preparation still needs provider
metadata, and the publication worker still performs the actual provider writes.

The browser page suppresses stale preparation fields and offers fresh preparation after a
reconnection. PostgreSQL tests covered staff impersonation at the write boundary, expiry
during a lock wait and replacement of the authorization attached to an editing row.
Typecheck, lint, the production build, 822 unit tests and 337 integration tests passed.
Twenty-four Chromium scenarios passed on desktop and mobile in both themes. They confirmed
that an expired access token did not trigger renewal during confirmation. Shopee was
simulated. The browser server logged one aborted connection, and one POSIX signal test was
skipped on Windows. GitHub returned zero open PRs.

The recovered publication worker pass found a **high-priority** dispatch fencing gap and a
**medium-priority** recovery gap. The worker previously checked its lease before taking the
Shopee write lock, and its failure handler classified uncertainty using a process-local flag.
`src/features/legacy-stores/server/publication-worker.ts` now reserves the sending state
under the Shopee lock before dispatch and rechecks the lease before subsequent writes.
Error handling classifies uncertainty from the persisted state. An expired attempt cannot
overwrite recovery, and a stale claim is rejected before reading provider credentials.
The worker passes the confirmed authorization to credential refresh and reuses its image
lookup for the run. Provider calls that have already started can still complete remotely.

`claimRecoveredPublication` now uses database time to claim and recover work. Recovery treats
a missing lease or a lease ending at the current timestamp as interrupted, processes at most
100 rows per pass, and skips locked rows. An interrupted preparation becomes blocked. An
interrupted send becomes uncertain, with no automatic requeue. Queue throughput at production
volume remains unmeasured.

PostgreSQL regressions covered a missing lease during a send, no credential read for a stale
attempt, and pending work progressing while an interrupted row is locked. A separate
assistant queue test now specifies the intended order of tasks with otherwise tied
timestamps. Typecheck, lint, the production build, 822 unit tests and 339 integration
tests passed. Shopee was simulated, one POSIX signal test was skipped on Windows, and
GitHub returned zero open PRs.

The recovered listing readback pass found a **medium-priority** confirmation gap in
`src/features/legacy-stores/server/publication-worker.ts`. A duplicated response could
confirm an item, and details for a different item could clear the historical listing check.
The worker requires exactly one matching item after creation and activation. The historical
lookup accepts an empty response or the requested item marked deleted. For listings with
variations, the worker reads and checks each model again after activation. If the second
read fails or shows price or stock drift, the worker records an uncertain send and keeps the
remote item ID for reconciliation. The post-activation model read adds one provider request
for listings with variations.

`src/features/shopee/price.ts` and `src/features/shopee/server/variations.ts` require a
consistent price in BRL. Explicit BRL rows take precedence over other currency rows. For
older responses that omit the currency on every row, all amounts must agree in whole cents.
Missing or conflicting prices cannot confirm a listing. Unit and PostgreSQL regression
tests cover conflicting prices, duplicated item details, historical item mismatch and model
price drift after activation. Typecheck, lint, the production build, 823 unit tests and
342 integration tests passed. Shopee responses were simulated, one POSIX signal test was
skipped on Windows, and GitHub returned zero open PRs.

The listing duplication pass found a **medium-priority** price and identity issue in
`src/features/assistant/server/listing-clones.ts`. The source read accepted duplicate item
details, and the first model price could be in a foreign currency. The offer now requires one
matching active, new listing, a consistent BRL price on the parent and each model, and agreement
between the variation arrays and the parent flag when that flag is present. Responses that
omit currency throughout retain the same compatibility rule used for recovered publication.
The worker in `src/features/assistant/server/store-changes.ts` reuses the validated source
listing as the baseline, removing one remote request per clone attempt. Tests cover a mixed
currency offer with a zero-stock variation and blocking a queued clone when the source model's
price becomes ambiguous before dispatch.

Typecheck, lint, the production build, 823 unit tests, 349 integration tests and five Chromium
scenarios passed. The browser suite verified that only the unambiguous offer could be selected
for cloning, and checked ordinary listing edits on desktop and mobile in both themes. Its
fixtures needed effective grants and collection authorization for the current access model.
Shopee responses were simulated, one POSIX signal test was skipped on Windows, and GitHub
returned zero open PRs.

The store change readback pass found a **medium-priority** confirmation gap in
`src/features/assistant/server/store-changes.ts`. A successful response could complete an
edit or clone even when the requested changes were absent. Readback now requires one exact
item ID. An edit confirms its requested fields, and a clone confirms its SKU, name, category
and active state plus its BRL price and stock or its exact variation models. A clone cannot
use the original item ID. A missing or mismatched read after an acknowledged write leaves
the job uncertain. Reconciliation uses the persisted remote ID when available and searches
by SKU when it has no ID. Edits also compare nested attributes without depending on JSON
object key order and ignore fields outside the submitted attribute contract.

The worker verifies the identity of a hidden variation clone before setting up its models.
Manual activation requires the approved listing to be hidden and have matching models,
then verifies it again after activation. An already active listing can be reconciled by
reading it, and model drift after activation leaves the job uncertain.

Typecheck, lint, the production build, 824 unit tests, 354 integration tests and five Chromium
scenarios passed. The regressions cover duplicate edit responses, mismatched category, price
and stock, an original item ID returned as the clone, and model drift after activation.
Shopee responses were simulated and one POSIX signal test was skipped on Windows.

The store change worker pass found a **high-priority** attempt ownership gap in
`src/features/assistant/server/store-changes.ts`. A recovered job could be completed or
changed by the expired worker, and a missing deadline prevented recovery. Migration
`0094_store-change-attempt` adds a per-claim UUID. Baseline, remote item ID, dispatch and
terminal updates check the UUID and database clock under the row lock. The worker reserves
dispatch under the Shopee authorization lock before calling the provider. Recovery skips
locked rows and processes at most 100 interrupted jobs per pass. An interrupted new attempt
with no dispatch is blocked and can be retried. A job that may have reached Shopee stays
uncertain. Legacy running jobs retain their existing deadline and are treated as uncertain
when interrupted. The migration also moves legacy blocked clones with a remote item ID
to reconciliation. An already-started provider call can still complete after expiry.

Typecheck, lint, the production build, 824 unit tests and 362 integration tests passed.
PostgreSQL regressions covered missing deadlines, skip-locked recovery, stale confirmations
and rejections, and replacing an attempt while the previous worker was reading the baseline.
A separate upgrade check migrated a database at 0093 twice and confirmed that the remote
item ID and uncertain activation marker survived. Shopee was simulated, and one POSIX
signal test was skipped on Windows.

The store change authorization pass found a **medium-priority** race in
`src/features/assistant/server/store-change-actions.ts` and `store-changes.ts`. A session
could expire during preparation or remote confirmation, while a reconnection during
readback could allow completion under an authorization other than the one used to read
the result. Manual submissions, retries, brand confirmation and clone activation recheck
the initiating session and product access at their local write or dispatch reservation.
Listing retry compares the original authorization with the locked current connection and
does not refresh tokens. Reconciliation rechecks the session when initiated by a person,
the account and the same authorization used for readback before completing the job.
Read-only reconciliation remains available after reconnecting the same shop, while clone
activation remains tied to the original authorization. A reconciled clone from an older
authorization does not queue an observation under that stale authorization. Manual checks
also restrict the kinds of job they accept and log provider failures without response
bodies, credentials or request URLs.

The worker also rechecks eligibility for the Pri experience before dispatch and
completion. Typecheck, lint, production build, 824 unit tests, 369 integration tests and
five Chromium scenarios passed. PostgreSQL regressions cover session loss at queueing and
activation, reconnection and entitlement revocation during readback, and a change to
Zé-only access before dispatch. Shopee was simulated and one POSIX signal test was skipped
on Windows.

### PR 201 — SLL mentorship

The PR opened while the Shopee verification was running. Review compared `8bd48e3` against
`main` at `8be7dbe`. The mentorship mutations had a **medium-priority** authorization race:
`src/features/sll/server/mentorship-actions.ts` checked the request session before writing,
with no live role or session check at the write boundary. Follow-up commit `bfea5d9` checks
both under database locks and gives the editor an explicit result for database failures
and concurrent deletion. Local typecheck, lint, 766 unit tests, 187 PostgreSQL integration
tests and three Chromium scenarios passed. The Chromium suite covered
the administrator workflow, the student view in both themes and viewport sizes, and the
Zé-only redirect. All three checks passed on GitHub Actions run `43462825773` for
`bfea5d9`, and GitHub reported a clean merge against the reviewed base. GitHub's
authenticated account also authored the PR, so formal approval requires an eligible reviewer.

The PR subsequently added independent Hotmart purchase access and refund recovery in
`e4c169a` and `c6e5203`. Review found a **medium-priority** identity mismatch between
the purchase handler and the mentorship access predicate. The handler treated a refund
for a different numeric product ID as pending for the same purchase, and a later notice
could erase a known ID by omitting it. Follow-up commit `e9f6c20` makes both checks
use the available product identity and retains a previously known ID. The same fix was
adapted to the audit branch's existing event replay and credential checks. The audit branch
passed 370 integration tests after this change. The PR passed local typecheck, lint, 766 unit
tests, 190 integration tests and six Chromium scenarios, including standalone mentorship
access and refund revocation. The development server logged connection resets during
browser navigation. GitHub Actions run `43466765879` passed on `e9f6c20` and GitHub
reported a clean merge. PR 201 remained the only open PR and the author still matched
the authenticated account.

The audit branch and this PR both introduce a migration numbered 0083. If the mentorship
migration lands first, regenerate the audit branch's migration sequence on the updated
base and reconcile the shared administrator-session helper and daily notes before opening
an audit PR. Verify the resulting migrations on a fresh database and a database already at
the new base.

The Hotmart recovery pass found a **medium-priority** authorization gap in
`src/features/hotmart/server/actions.ts`, `pending-events.ts`, and
`src/features/sll/server/experience-actions.ts`. Settings and offer writes now check the
initiating administrator after acquiring the mapping lock. Each manual replay checks that
the stored event still exists and revalidates the administrator before the transaction
commits. Losing access rolls back the purchase, invitation and event changes and stops
the batch. `src/features/admin/server/current-session.ts` evaluates session expiry after
the database locks the session row. Provider-authenticated webhook calls still use their
credential check.

Pending recovery also accepts a refund for a matching recorded purchase when its
product is unconfigured. Concurrent replays that encounter an already processed event
do not count it as another recovery. Course and store mappings reject the configured
standalone mentorship code, and the administrative history search normalizes and bounds
its input at the server boundary.

Typecheck, lint, the production build, 827 unit tests, 376 integration tests and six
mentorship Chromium scenarios passed. PostgreSQL regressions verified rollback of
purchase and event effects after administrator revocation, recovery of an unmapped
refund and expiry during a session row lock wait. One POSIX signal test was skipped on
Windows. GitHub listed no open pull requests.

The rate limit follow-up found a **medium-priority** contention issue in
`src/server/auth/rate-limit.ts`. Rejected requests still competed for the counter row
lock, and request-triggered cleanup could delete an unbounded number of rows. A committed
full window now skips the upsert. The conflict path still serializes the remaining points
and uses the database clock for expiry. The worker prunes at most 5,000 expired counters
per minute per process, skips locked rows and retains a one-hour grace period. Migration
`0096_rate-limit-expiry-index` supports the expiry scan. Process-local fallback logs are
limited to one per minute per process.

The application still needs a trusted ingress for reliable client IP limits. The fallback
budget is process-local. Counter cleanup throughput and migration lock time on the
production table remain unmeasured.

Typecheck, lint, the production build, 827 unit tests, 378 PostgreSQL integration tests
and 12 Chromium scenarios passed. The database tests verified that a full window rejects
while another transaction holds its row lock, that concurrent attempts still stop at the
threshold, and that cleanup skips locked rows while preserving active and recently expired
windows. One POSIX signal test was skipped on Windows. GitHub listed no open PRs.

The password recovery link pass found a **medium-priority** boundary gap. The public GET
callback used the authentication library's generic callback and rate limit. The application
now handles the existing URL at `src/app/api/auth/reset-password/[token]/route.ts`. It limits
link openings by trusted client IP, bounds token input before lookup, checks expiry using
PostgreSQL time and sends the token only to the dedicated reset page. It preserves a safe
on-site destination supplied in existing links. Opening a link does not consume it.
The callback and reset page send no-store and no-referrer headers, and the email verification
handler includes those headers on its direct responses as well.

Typecheck, lint, the production build, 827 unit tests, 378 PostgreSQL integration tests and
26 Chromium scenarios passed. One POSIX signal test was skipped on Windows. The browser
tests verified destination filtering, rate limits, token reuse before submission, one-time
password changes, and the Hotmart pending-purchase flow on desktop and mobile in both
themes. That suite now runs its Hotmart recovery tests in one worker because parallel
fixtures had overwritten the shared webhook secret. GitHub listed no open PRs.

Reset links still depend on a trusted ingress for IP limits.

The recovery token storage pass found a **high-priority** exposure in
`src/server/auth/password-recovery.ts` and `src/server/auth/first-password-link.ts`.
A read-only database copy contained valid bearer tokens for password recovery and first
access. New links store a SHA-256 digest under the existing indexed identifier namespace.
The Hotmart queue persists a per-invitation random nonce in migration
`0097_hotmart-first-access-link-nonce` and reconstructs its token using the application
secret. The nonce and digest do not suffice to reconstruct the link from the database.
Retries keep the same URL and the same provider idempotency key while application
configuration stays stable. Credential changes still revoke both identifier formats.
Existing links and in-flight legacy retries keep their original expiry.

Typecheck, lint, the production build, 827 unit tests, 379 PostgreSQL integration tests
and 26 Chromium scenarios passed. One POSIX signal test was skipped on Windows. The
database tests checked the delivered token against its digest, rejected the digest and
queue nonce as tokens, exercised concurrent link use, and verified identical retry URLs
for new and legacy invitations. GitHub listed no open PRs.

Apply the additive migration and coordinate web and worker cutover. Earlier versions
cannot verify new digests or retry invitations created by the new worker. Rotating the
application secret interrupts reconstruction of queued invitations, though previously
delivered links still verify by digest. Legacy bearer tokens can remain in historical
database copies. Development-only delivery logs can contain links.

The email confirmation pass found a **medium-priority** issue in
`src/app/api/auth/verify-email/route.ts`. An automated email link check could mark an
address verified and consume the proof before the recipient opened the message. The
existing URL now redirects without querying verification state. `/confirmar-email`
uses the access layout and submits a Server Action with the original token. The action
retains the per-IP limit and applies the staff visit guard before changing account state.
The original account lock and single-use database check still govern concurrent submissions.

Chromium exposed a related regression in the password reset form. `no-referrer` on an
HTML page caused a native POST to send `Origin: null`, which the Server Action rejected.
Both form pages now use `strict-origin` and `no-store`. The email callback redirects
retain `no-referrer`. Neither form page sends the token in its referrer, and the native
submission retains the browser origin for Next.js's cross-origin checks. The shared
network recovery instructions are in Brazilian Portuguese, and its browser log records
the error class without including the raw message.

Typecheck, lint, the production build, 829 unit tests, 379 PostgreSQL integration tests
and 33 Chromium scenarios passed. One POSIX signal test was skipped on Windows. Browser
coverage included repeated GETs, one-time use, a blocked attempt and successful retry,
the original sign-in destination, native confirmation and reset submissions, and axe
checks on desktop and mobile in both themes. GitHub listed no open PRs.

An automated client capable of obtaining and submitting a valid proof can still complete
verification. The token remains in the confirmation URL until submission, so ingress
access logs must redact sensitive query strings. Production deployment and ingress
behavior remain unverified.

The account email delivery pass found a **medium-priority** reliability gap in
`src/features/auth/server/actions.ts` and `src/server/auth/auth.ts`. The web process
could acknowledge password recovery or report an unverified address before the email
request became durable. Migration `0098_account-email-queue` adds a PostgreSQL queue
for both flows. Recovery inserts one request for either outcome and drops unknown
addresses and their destinations before persistence. Verification enqueues only for
the account, address and credential version checked at sign-in. The worker claims
jobs with `SKIP LOCKED`, rechecks account state before issuing a proof, and sends
outside the transaction. Credential changes revoke queued resets as well as issued
links. The attempt number fences queue cleanup by late workers.

Jobs expire after 30 minutes and have at most three delivery cycles. A UUID and the
application secret derive the same token for every attempt; the verification record
contains only its digest. Resend receives the same idempotency key when the URL and
recipient are stable. The transport retries Resend's in-progress request conflict
and treats a changed-payload conflict as terminal. Administrative invitations still
use the synchronous path because the admin screen reports immediate delivery status.

Typecheck, lint, the production build, 829 unit tests, 386 PostgreSQL integration tests
and 33 Chromium scenarios passed. One POSIX signal test was skipped on Windows. The
integration tests used a disposable database and stubbed delivery, checking concurrent
claims, late completion, proof revocation, and identical retry requests. Browser tests
verified persisted requests and exercised the sign-in and recovery flows using test
proofs. GitHub listed no open PRs.

The queue adds a database write to recovery, and existing accounts can still have
different lock timing from unknown addresses under contention. Queue throughput,
provider delivery, and production startup with the migration remain unverified.
Delivery can race with revocation after the final check. The delivered link then
fails verification if the credential change revoked the proof. Rotating the application
secret or changing the sender, template or public origin can interrupt pending retries.

The application log pass found a **high-priority** exposure in the installed Next.js
development request logger and a **medium-priority** exposure in Better Auth and the
logo image error path. `next.config.ts` disables default request logging because it
includes complete query strings and paths containing password and OAuth tokens. The
Better Auth hooks in `src/server/auth/report-error.ts` record a fixed operation and
bounded error metadata in place of raw messages, database errors and arguments.
Routine rejected credentials no longer generate library warning logs. Logo generation,
upload and voice transcription log metadata without provider messages. The OpenAI
clients suppress SDK diagnostics so a debug setting does not print prompts or audio.
Staff visit exit failures retain the visit ID and omit the raw provider error.

Typecheck, lint, the production build, 831 unit tests, nine isolated logo tests,
387 PostgreSQL integration tests and 33 Chromium scenarios passed. One POSIX signal
test was skipped on Windows. The integration test verified a wrapped database failure
at the HTTP session endpoint and confirmed that its SQLSTATE remained available without
the query argument. A local HTTP request to the email callback returned 303 and its
synthetic query token was absent from the Next.js development log. GitHub listed no open PRs.

Development email delivery intentionally prints links when it uses the local fallback.
The Next.js configuration does not change reverse-proxy, CDN, tracing or database logs.
Production ingress and log collection must be checked for query strings, credential-bearing
path segments, request headers and bodies. The reviewed repository does not configure
production access-log redaction.

The lead export and write pass found **medium-priority** gaps in
`src/features/leads/server/queries.ts`, `src/features/leads/server/actions.ts` and
`src/features/leads/csv.ts`. The export trusted the earlier session snapshot and could
return contacts after an intervening role change. It now rechecks the initiating
administrator and session after reading the export rows. Writes recheck and lock that
same authority in the transaction, and new owners must still be eligible when assigned.
The edit timestamp advances on every write even within the same millisecond, so a
stale form cannot pass version validation in that case. Exports guard full-width
formula prefixes and serialize one row at a time without keeping a second table of
formatted fields. The parser applies its row cap equally to files with and without a
final newline.

Typecheck, lint, the production build, 832 unit tests and 390 PostgreSQL integration
tests passed. One POSIX signal test was skipped on Windows. Integration tests exercised
the CSV endpoint while an administrator role change held the account lock and verified
that a stale edit failed after a same-millisecond update. The Chromium patch-note test
checked administrator access and rendering on desktop and mobile in both themes.
GitHub listed no open PRs.

CSV uses an apostrophe guard to preserve compatibility with existing exports. The
[OWASP CSV guidance](https://community.owasp.org/attacks/CSV_Injection) documents that
spreadsheet software may strip protections when users save and reopen CSV. An export
format with explicitly typed text cells would address that workflow. An export already
authorized and returned cannot be recalled. The existing 10,000-contact cap still
applies, and export memory and query latency at that cap remain unmeasured in production.

The historical sales preparation pass found a **medium-priority** integrity and resource
gap in `scripts/prepare-sales-history.ts`, `scripts/extract-sales-history.py` and
`scripts/import-sales-history.ts`. The preparer fingerprinted the source separately from
the read used by the extractor, and the extractor accepted ambiguous cells and negative
shared-string indexes. The preparer now uses one bounded byte sequence for both operations.
The reader bounds compressed and expanded input, depth, entries, and rows, releases parsed
row elements, and validates the worksheet relationship and consumed cells. New packages
include a digest of `purchases.json`; the importer checks it before parsing. The manifest
is written last and the CLI prints counts and fingerprints instead of input-derived labels.

Typecheck, lint, the production build, 832 unit tests, 390 PostgreSQL integration tests
and two isolated extractor tests passed. One POSIX signal test was skipped on Windows.
Synthetic reports covered accented text, rich shared strings, invalid references,
formulas, duplicate fields, XML depth and document types. The import test verified both
manifest versions and detected an altered purchase file. The bundled Node CLI rejected
missing arguments. GitHub listed no open PRs.

Version 1 packages remain readable for compatibility. Version 2 detects accidental mismatch
between files; an operator still needs to trust the source and the package directory. Windows
file privacy depends on the parent's ACL. The production source report was not available in
the isolated workspace. No production import was performed.

The legacy store snapshot pass found **medium-priority** import integrity and scalability
gaps in `scripts/import-legacy-stores.ts` and `src/features/legacy-stores/model.ts`. A failed
preview could return a connection to the pool with a read-only transaction open. Applying
the snapshot created accounts one at a time and checked each matched account again even
though the import grants no product access. The importer now rolls back failures and
discards connections if rollback fails, creates accounts in batches of 500, and locks the
matched account rows before writing customer bindings. Concurrent attempts with the same
snapshot verify the same receipt. Preview runs in a read-only repeatable-read snapshot.

The package reader validates the manifest, file size, UTF-8, checksums and row counts.
Relationship validation uses sets and maps rather than scanning every store and purchase
for each customer. UUID comparison follows PostgreSQL case-insensitive identity while
preserving source values. Verification checks indexed foreign keys and JSONB content,
including nullable purchase links, and scopes account checks to the source snapshot.
The recovered catalog uses the same UUID comparison for historical linked stores.

Typecheck, lint, the production build, 833 unit tests, 391 PostgreSQL integration tests,
two isolated sales-extractor tests and seven Chromium legacy store scenarios passed.
One POSIX signal test was skipped on Windows. Tests covered concurrent replay, rollback,
connection reuse, altered foreign keys, manifest checksums, and mixed-case links with
account isolation. Browser coverage included desktop and mobile in both themes and a
native flow without JavaScript. GitHub listed no open PRs.

Production snapshot size, lock duration and peak memory remain unmeasured. The original
export was unavailable in this checkout. The importer retains the existing policy of
linking accounts by normalized email and creating accounts without credentials or grants.

The manual access maintenance pass found a **medium-priority** scalability and reporting issue
in `scripts/reconcile-manual-access.ts` (`reconcileManualAccess`). Each report aggregated purchases
for all buyers and the preview ran the query twice. An apply repeated the aggregation while
holding the exclusive mapping lock shared by webhook processing and administrative access changes.
The new query starts with undated grants and looks up purchase evidence by account and product.
The apply derives both reports from one statement, commits deadline and audit changes together,
and bounds lock waits to 30 seconds. If rollback fails, the client is removed from the pool.

The PostgreSQL integration case verifies exact preview and apply counts, future and revoked
purchases, product isolation, the later of two evidence sources, and concurrent applies that
record each changed deadline once. A separate fixture with 10,000 purchases and two undated
grants used `hotmart_purchases_user_idx` for two account lookups. The packaged Node.js 24 command
passed preview, apply and replay against that fixture. Production query plans and lock duration
remain unmeasured. Typecheck, lint, the production build, 833 unit tests, 394 integration tests,
and the Chromium administrator notes scenario passed. One POSIX signal test was skipped on Windows.

The administrative access write pass found a **medium-priority** authorization race in
`src/features/admin/server/actions.ts` (`changeStudentProductAccess`). The initiating session
could be revoked while the action waited for the target's entitlement lock. The action now
locks both accounts in ID order and uses the current administrator session check before any
grant, revocation or audit write. It reads the resulting access in the same transaction.
The integration tests revoke the initiating session or change the target's email while the
write waits and verify that neither a grant nor an audit event is created.

Typecheck, lint, the production build, 833 unit tests and 395 integration tests passed. The
Windows runner skipped one POSIX signal test. Two Chromium scenarios passed, covering mobile
and desktop widths, both themes, administrator notes and access changes with JavaScript disabled.
The browser test now verifies that the review count drops by one alongside other seeded grants.
GitHub listed no open PRs at the end of the pass.

The administrative account lifecycle pass found a **high-priority** authorization race in
`src/features/admin/server/account-actions.ts` and `src/features/admin/server/reset-student-password.ts`.
Creation, promotion, blocking, session termination and password resets used the initial
administrator session even if it was revoked while work was pending. Writes now check the
initiating account and session in the transaction. Operations on an existing account use the
same ordered account locks as manual product access. Password hashing and invitation delivery
stay outside the transaction.

Blocking or disconnecting an account now removes both its own sessions and staff visits it
started. The sign-in hook locks the account while reading its current credential version and
blocked state, so a request creating a session during a credential or role change waits for
that change before accepting the session. Legacy accounts with a null credential version stay
eligible for the retired-password scan. Staff visit creation still runs through Better Auth and
a dedicated visit lock. Its race with a concurrent block or disconnect needs a separate review.

Typecheck, lint, the production build, 833 unit tests and 398 PostgreSQL integration tests
passed. Windows skipped one POSIX signal test. The 17 Chromium scenarios covered account
management, temporary passwords, notes, both viewport sizes, both themes and native forms.
The development server logged two response stream errors during the parallel run. Five affected
scenarios passed in a serial rerun without those errors. GitHub listed no open PRs.

The staff visit pass found a **high-priority** authorization race in
`src/features/staff/server/visit-actions.ts` (`startVisit`). The former flow could create a
visit after a concurrent block, staff session revocation or target account change. The
visit audit ran separately and could fail after the session was written. The action now locks
the staff and student accounts in ID order and validates the live initiating session. Better Auth
uses the same transaction for session creation, and the visit, its audit and any ticket link
commit together. The action applies signed cookies after commit. It retains the previous
per-staff advisory lock key for overlapping versions and no longer needs a dedicated connection.
The Better Auth endpoint requires the transaction adapter context when called by server code.

PostgreSQL tests held the account lock while revoking the staff session or blocking the student.
Both requests returned a refusal and left the original cookies in place. An injected audit write
failure rolled back the newly inserted visit. The concurrency suite also covers many visitors
on one account and repeated start and exit requests. An older application replica still uses
its previous authorization path until replaced.

Typecheck, lint, the production build, 833 unit tests, 401 PostgreSQL integration tests and
five Chromium scenarios passed. Windows skipped one POSIX signal test. Chromium covered desktop
and mobile widths, both themes, the visit audit, restoration of the staff session and notes.
The mobile light scenario used keyboard submission without JavaScript after pointer automation
reported that the neighboring card intercepted the click. GitHub listed no open PRs.

The historical sales apply pass found a **medium-priority** account binding race in
`scripts/import-sales-history.ts` (`importSalesHistory`). It looked up normalized emails again
after locking and reviewing accounts, so a newly visible account could receive a purchase without
that review. Apply now materializes the locked account IDs and adds only the accounts it creates.
A concurrent conflict on email aborts the import and a retry reviews the new account. Membership
and audit writes use the same set of eligible accounts and the same database timestamp.

Preview reads one repeatable snapshot and acquires no account or mapping locks. Apply stages and
analyzes the temporary rows before taking the mapping lock, limits lock waits to 30 seconds, and
rechecks the import receipt under the lock. A failed rollback removes the client from the pool.
The integration test holds an account lock, verifies that preview completes, creates a conflicting
administrator account, then verifies rollback and a concurrent retry with a single applied receipt.
Existing application writers normalize email before creation. Independent database writers need
to follow the same convention until a normalized uniqueness constraint is introduced.

Typecheck, lint, the production build, 833 unit tests and 402 PostgreSQL integration tests
passed. Windows skipped one POSIX signal test. The packaged Node.js 24 command passed preview,
apply and replay on an isolated database. Chromium verified the administrator notes at both
viewport sizes and in both themes. The production report and lock duration remain unverified.
GitHub listed no open PRs.

The worker shutdown pass found a **medium-priority** scheduling gap in
`scripts/run-assistant-worker.ts`. A stop during maintenance or an earlier queue operation
could leave the worker claiming from a later queue. An idle or retry wait could consume five
seconds of the supervisor's shutdown budget. The worker now checks the stop signal before
each new queue operation, interrupts idle waits and completes jobs whose claims are already
in progress. The shutdown drains background tasks and removes the heartbeat before closing
the database pool. Worker logs use bounded error metadata.

Three integration scenarios exercise a stop during work, a stop during a claim and an idle
stop. The packaged worker ran in a Linux container with Node.js 24 and removed its heartbeat
before exiting with status 0 on SIGTERM. The local idle run took 347 ms from signal delivery
command to verification. Typecheck, lint, the production build, 833 unit tests, 405 integration
tests and the Chromium administrator notes scenario passed. Windows skipped one migration
signal test. The supervisor still has a 30-second grace period, so longer operations can be
interrupted and rely on their queue recovery rules. GitHub listed no open PRs.

The authentication retention pass found a **medium-priority** database contention issue in
`src/features/auth/server/maintenance.ts` (`pruneExpiredAuthRows`). The worker deleted every
expired session and verification past the seven-day retention window in unbounded statements.
The new queries process up to 5,000 rows per table in expiry and ID order, skip rows held by other
transactions and stop scheduling batches during shutdown. The worker runs auth cleanup about once
per minute to drain backlogs. Migration `0099_auth-expiry-indexes` adds the two ordered indexes.
Each index build can block writes to its table during migration. Index build time and production
cleanup throughput remain unmeasured.

The PostgreSQL fixture loads 5,002 expired rows per table, locks the oldest rows and verifies that
the first run skips them and deletes exactly one batch. Two later runs remove the remaining expired
rows and preserve records within retention. The existing Shopee test still verifies that cleanup
keeps current OAuth return origins. The packaged worker exited cleanly on SIGTERM under Node.js 24
in Linux after the migration was applied to an isolated database.

Typecheck, lint, the production build, 833 unit tests, 406 PostgreSQL integration tests and
the Chromium administrator notes scenario passed. The integration runner skipped one POSIX
migration signal test on Windows. Drizzle found no further changes after generating the indexes.
GitHub listed no open PRs.

The account listing pass found **medium-priority** input and consistency issues in
`src/app/(admin)/admin/contas/page.tsx`, `src/features/admin/server/accounts.ts` and
`src/features/admin/server/manual-access-review.ts`. Repeated search parameters could reach
`trim()` as an array. Separate database statements could disagree about the number of results,
the page and the products shown. Both listings now read one snapshot and clamp stale page
requests to the last available page. Account search treats wildcard characters literally and
normalizes the input before querying. Account details count sessions whose expiry is in the future.
Migration `0100_admin-account-list-indexes` indexes account ordering and undated grants.

The integration fixture covers equal creation timestamps, literal search, effective product access,
expired sessions and the final page of legacy grants. An exact total and a substring search can
still scan many rows. Measure production query plans and index build time before changing the
pagination strategy or adding a substring search index.

Typecheck, lint, the production build, 833 unit tests and 407 integration tests passed. Six
Chromium scenarios verified repeated search parameters, administrative role checks, responsive
account listings, undated grant pagination, native forms and notes. One POSIX signal case was
skipped on Windows. Drizzle found no further schema changes. GitHub listed no open PRs.

The Hotmart listing pass found a **medium-priority** consistency issue in
`src/features/hotmart/server/pending-events.ts` (`getHotmartPendingState`) and the administrator
Hotmart page. Three independent queries could disagree when recovery removed an event during a
request. The list and both counts now share one read-only snapshot, and the query combines the
counts in one scan. Out-of-range pages resolve to the last populated page, including when the
last event on a later page is recovered. Both forms preserve the other search filter. URL inputs
use the first repeated value, remove null characters and escape SQL wildcard characters.

The PostgreSQL regression covers the 25/26 row boundary, stable ordering for equal timestamps,
duplicate URL parameters, a literal wildcard, and an event leaving the pending set. The pending
list still uses an exact total and substring filters. Production query cost remains unmeasured.

Typecheck, lint, the production build, 834 unit tests and 408 integration tests passed. One
POSIX signal case was skipped on Windows. Chromium verified filter preservation on desktop and
mobile in both themes, native form submission without JavaScript, and administrator access to
the patch notes. GitHub listed no open PRs.

The contact listing pass found **medium-priority** consistency and input issues in
`src/features/leads/server/queries.ts:96` (`getLeadListing`),
`src/features/leads/model.ts:159` (`parseLeadFilters`) and `src/app/(admin)/leads/page.tsx:45`.
An archive between the count and list queries could produce an empty last page. The overview,
listing and visual status could also disagree across midnight in São Paulo. The list and overview
now share a read-only repeatable-read transaction and the same calendar day as the page. Desktop
and mobile use the same follow-up status, including for closed legacy records. Filtered results
project only the displayed fields. The contact detail query joins the owner without an extra
round trip and still resolves inactive owners.

The page and export now normalize the same first filter values, remove embedded null characters,
preserve literal SQL wildcards, and carry only recognized filters into generated links. The
existing search permits email or phone in a GET query. Browser history and ingress logging can
retain those terms. Verify query-string redaction on the deployed ingress and evaluate a private
search flow if operational policy prohibits retaining contact identifiers in URLs. Measure the
exact-count and substring plans against representative contact volumes before adding indexes.

Typecheck, lint, the production build, 835 unit tests and 409 integration tests passed. One
POSIX signal case was skipped on Windows. The regression covers the 30/31 boundary, stable ordering,
today's reminders, future and null dates, and closed and archived contacts. Two Chromium scenarios
covered desktop and mobile widths in both themes, accessibility, native filters, CSV export and
the administrator notes. GitHub listed no open PRs.

The previous-store read pass found **medium-priority** consistency and routing gaps in
`src/features/legacy-stores/server/queries.ts:47`,
`src/app/(admin)/admin/contas/[id]/previous-stores/[storeId]/page.tsx:24` and
`src/features/legacy-stores/components/store-detail.tsx:37`. Ownership, linked store, product
count, product rows and purchase references were read from independent snapshots. A stale page
returned 404 and the administrator route coerced URL numbers differently. Both detail routes
now use a read-only repeatable-read transaction and render the last available page when needed.
An invalid historical link falls back to the original store. The linked store must belong to
the same customer, and its product links are omitted when its own Shopee store ID is absent.

The admin detail now loads the account email and historical data without reading the current
journey. Continuation reads the product count without loading unused product rows or purchase
references. The detail, continuation and import screens query recovery for the target store
instead of aggregating the account's full catalog. Recovery is a subsequent, owner-scoped read.
The product count and offset still require work proportional to the store size in the worst
case. Measure representative plans before adding a composite index or changing pagination.

Typecheck, lint, the production build, 835 unit tests and 409 integration tests passed. One
POSIX signal case was skipped on Windows. Eight Chromium scenarios verified desktop and mobile
in both themes, native pagination without JavaScript, the 30/31 boundary, account isolation,
continuation and the administrator notes. GitHub listed no open PRs.

The visit exit pass found a **medium-priority** session lifecycle gap in
`src/features/staff/server/impersonation.ts:49` and `src/server/auth/auth.ts:30`. The installed
Better Auth endpoint verified that the original session belonged to the staff member but did not
check the session's expiry or current administrator eligibility before issuing its cookie.
The panel still applied its own authorization guard, but the browser could regain a live account
session after demotion or temporarily receive an expired cookie. The app now holds the cookie
headers until the current account and session pass the existing locked admin check. An invalid
return ends the visit and clears both cookies. A redundant fallback cleanup that finds the visit
already removed leaves cookies alone so it cannot clear a concurrent successful return.

The operational errors in `src/features/staff/server/impersonation.ts:85` and
`src/features/staff/server/visit-log.ts:35` no longer include session identifiers. The database
audit still uses the existing session IDs and event labels to preserve historical correlation.
The administrator guard remains authoritative on the next request because eligibility can change
after the return check commits. Audit writes for completed actions remain best effort and can
fail independently of session closure.

Typecheck, lint, the production build, 835 unit tests and 411 integration tests passed. One
POSIX signal case was skipped on Windows. Integration tests cover lost return cookies, expired
and revoked sessions, demotion, blocking, temporary credentials, and a role change that commits
while return is waiting for a lock. Six Chromium scenarios verify return across both themes and
viewport sizes, the no-JavaScript form, sign-out after demotion, and the administrator notes.
GitHub listed no open PRs.

The expired visit cleanup pass found a **medium-priority** audit completeness gap in
`src/features/auth/server/maintenance.ts:25` and `src/features/staff/server/visit-lock.ts:11`.
The worker could delete an expired visit without recording its exit. The original fallback
would only reconcile it when the same staff member opened another visit. The worker now deletes
expired visit sessions and inserts matching exit events in one statement. It copies attribution
and any ticket reference from the start event, preserves a previously recorded exit, and uses
the database's session deadline, which includes the five-minute return grace period.

Migration `0101_staff-visit-expiry` adds a partial index over visit sessions. Each pass processes
at most 5,000 expired visits, skips rows held by another transaction, and leaves regular session
and verification retention at seven days after expiry. The regression covers competing runs,
locked and grace-period sessions, an existing exit, cancellation and rollback when the audit
insert fails. Historical visits whose session row was already removed still use the original
reconciliation path. This includes sessions removed by Better Auth on a request after expiry
and account-level revocations. Measure index build time and the cleanup plan in production.

Typecheck, lint, the production build, 835 unit tests and 412 integration tests passed. One
POSIX signal case was skipped on Windows. Chromium checked the administrator notes on desktop
and mobile in both themes and without JavaScript. Drizzle found no additional schema changes.
GitHub listed no open PRs.

The session revocation pass found a **medium-priority** audit and lifecycle gap in
`src/features/admin/server/account-actions.ts:342`, `src/server/auth/credential-lifecycle.ts`,
`src/features/auth/server/password.ts:65` and `src/features/auth/server/profile.ts:243`.
Account blocking, disconnects and credential resets could delete a visit without recording why
it ended. Personal password changes and device sign-out also left visits initiated by that
account alive. The shared `revokeSessions` statement in `src/server/auth/session-revocation.ts:14`
deletes the sessions and records at most one exit per recorded visit, preserving attribution and
the ticket reference. The worker and visit replacement use the same statement. Profile device
sign-out rechecks the initiating personal session under the account lock used by visit creation.

The regression covers repeated administrative actions, the retained personal session, visits
initiated by the account, and existing expiry and double-click behavior. The statement only
records visits with a matching start event. Sessions removed outside these flows, including by
the auth library on expiry and by account deletion, still rely on separate reconciliation.

Typecheck, lint, the production build, 835 unit tests and 414 integration tests passed. One
POSIX signal case was skipped on Windows. Seven Chromium scenarios covered visits in both
themes and viewport sizes, account blocking and disconnect, personal password changes, and the
administrator notes. The development server logged an aborted connection during navigation;
the browser assertions passed. GitHub listed no open PRs.

The visit exit reconciliation pass found a **medium-priority** historical accuracy and
performance issue in `src/features/staff/server/visit-lock.ts:10`. A new visit scanned the same
staff member's history and recorded expiry for missing sessions even when the deletion reason
was unknown. A staff member who never returned could leave incomplete history indefinitely.
The background worker now reconciles missing exits through `src/features/staff/server/visit-reconciliation.ts:12`.
It checks at most 5,000 starts per cycle, skips starts within the session lifetime plus one minute,
preserves existing exits, and copies surviving attribution and the ticket reference. When the
session is absent it records that the reason is unknown. Opening another visit still closes
existing session rows and distinguishes a replacement from expiry.

Migration `0102_visit-exit-reconciliation` indexes the ordered start records. The worker holds
its cursor in memory and wraps after the last batch. A restart can repeat work from the first
batch, and multiple workers can inspect the same starts. The unique exit index makes repeated
inserts safe. Reconciliation cannot recover the actual exit timestamp or the reason. Its event
timestamp records when reconciliation ran. Measure the index build and batch latency with
production-sized history.

Typecheck, lint, the production build, 835 unit tests and 415 integration tests passed. One
POSIX signal case was skipped on Windows. Five Chromium scenarios covered both themes and
viewport sizes, native visit forms and administrator notes. The development server logged stream
aborts during navigation, and the browser assertions passed. Drizzle found no further schema
changes. GitHub listed no open PRs.

The Bling authorization lifecycle pass found a **medium-priority** contention and cleanup gap in
`src/features/bling/server/connection.ts:62` and `src/features/auth/server/maintenance.ts:31`.
Expired or already consumed callbacks waited for the shared pilot lock, and expired states
remained until another pilot action. The callback now rejects stale states with an indexed
lookup before taking the lock. The claim and save still recheck the administrator, ownership,
and expiry after acquiring the relevant locks. The five-minute deadline uses the database clock
at creation as well as validation. Migration `0103_bling-authorization-expiry` adds the index
for bounded, skip-locked cleanup. Shopee state cleanup keeps its existing expiry and batch size.

The regression verifies that expired requests bypass the pilot lock, that expiry after row lock
contention prevents provider calls, and that two cleanup runs preserve active and locked states.
The shared pilot still holds its transaction lock while refreshing provider credentials. Moving
refresh outside that transaction requires a durable rotation claim and handling of ambiguous
provider outcomes. No live Bling provider exchange was run.

Typecheck, lint, the production build, 835 unit tests and 417 integration tests passed. One
POSIX signal case was skipped on Windows. Six Chromium scenarios covered the Bling panel in
both themes and viewport sizes, student access denial and administrator notes. Drizzle found
no additional schema changes. GitHub listed no open PRs.

The Bling rotation pass found a **high-priority** replay gap in
`src/features/bling/server/connection.ts` (`claimPreviewCredentials`, `previewCredentials`).
If the provider rotated the token before a process exit or local rollback, the database could
retain the old token as usable. Migration `0104_bling-refresh-attempt` adds a nullable claim ID.
The app commits the claim and revocation marker before calling Bling outside the transaction.
Only the exact claim on the same credential revision can save the returned pair. Disconnect and
new authorization proceed during the provider call and invalidate a late result. On ambiguous
failure or an abandoned claim, the connection requires authorization again. A successful rotation
preserves the shared connection even if the requesting administrator loses access, while that
request must still pass authorization before it can read and display company data.

Concurrent previews wait briefly with unlocked status reads and reuse the committed result.
The tests cover a committed claim visible during provider I/O, a single rotation for concurrent
previews, a late response after disconnect or reauthorization, and a persisted abandoned claim.
Provider exchanges were simulated. During rollout, retire old web processes before permitting
new-version refreshes because the old code can race with the new credential lifecycle.

Typecheck, lint, the production build, 835 unit tests and 420 integration tests passed. One
POSIX signal case was skipped on Windows. Six Chromium scenarios covered the Bling panel and
administrator notes in both themes and viewport sizes, and access denial for students.
GitHub listed no open PRs.

The Shopee callback deadline pass found a **medium-priority** expiry and contention gap in
`src/features/shopee/server/connection.ts` (`finishShopeeAuthorization`). An unknown or expired
state could wait for the account lock. The callback could also save a connection when the state
expired or was removed during provider I/O. The route now checks the state before the account
lock, checks it again before acquiring the shop lock, and uses the database clock after acquiring
the state row lock. The save transaction verifies the same consumed, unexpired state before
writing the connection, enqueueing collection or advancing store setup. The original state row
continues to provide the return destination until the expiry worker removes it.

Shopee refresh already commits a revocation marker before using the old refresh token. This pass
preserves that behavior and the provider call remains serialized by advisory locks. Integration
tests verify that a state removed or expired during the call leaves the store phase, connection
and collection queue untouched. Provider calls use isolated fixtures.

Typecheck, lint, the production build, 835 unit tests and 422 integration tests passed. One
POSIX signal case was skipped on Windows. Twenty-four Chromium Shopee scenarios covered desktop
and mobile, both themes and native forms. One further Chromium scenario covered administrator
notes. The development server logged an aborted request while the browser assertions passed.
GitHub listed no open PRs.

The database diagnostics pass found a **medium-priority** observability gap in
`scripts/run-assistant-worker.ts:40`, `src/app/api/health/route.ts:29`, and
`src/features/legacy-stores/server/catalog-data.ts:106`. Worker logs dropped SQLSTATE when
Drizzle wrapped a PostgreSQL failure. Readiness omitted the code even for direct errors, and
catalog logging only classified direct PostgreSQL errors. The shared diagnostic reads only a
validated five-character SQLSTATE from PostgreSQL errors or their Drizzle wrapper. Worker,
readiness, job, catalog, pool and migration diagnostics reuse it. Public readiness continues to
return only the health status. Regression tests verify the code survives wrapping and the
database message, query text and parameters are excluded from these logs.

Typecheck, lint, the production build, 836 unit tests and 424 integration tests passed. One
POSIX signal case was skipped on Windows. The regression checked the public 503 response and
recovery after a database error. GitHub listed no open PRs.

The heartbeat deadline pass found a **medium-priority** resource control gap in
`src/server/runtime-health.ts`. The pg client read timeout stopped the caller from waiting but
did not set a PostgreSQL statement deadline. The heartbeat paths now use a transaction-local
two-second statement timeout, a three-second client fallback and discard the checked-out
connection after a failure. The public route retains its four-second outer deadline and shares
one pending check per process. Heartbeat cleanup now deletes at most 5,000 stale assistant rows
per pass, skips locked rows, and leaves other services' rows untouched.

The PostgreSQL test holds the table lock while the server returns SQLSTATE `57014`. It checks
that no readiness statement remains active, that the public response contains only its health
status, and that the route recovers once the lock is released. A second fixture checks the batch
boundary and concurrent cleanup. The change adds transaction setup and commit round trips to
heartbeat operations. Verify latency on the deployed database and pool before changing budgets.

Typecheck, lint, the production build, 836 unit tests and 425 integration tests passed. One
POSIX signal case was skipped on Windows. Chromium verified the administrative note on mobile
and desktop, in both themes and without JavaScript. GitHub listed no open PRs.

The storage health pass found a **medium-priority** availability gap in
`src/app/api/health/storage/route.ts`. The route passed a five-second cancellation signal to
S3 but still waited for the SDK promise. A retry delay or a transport that did not settle on
cancellation could therefore hold every request sharing that probe. The route now resolves 503
at its own deadline and signals cancellation. It keeps the single pending slot until the
provider settles and ignores a late success. The 30-second cache uses a monotonic clock, and
provider diagnostics use bounded error metadata.

The regression simulates an adapter that ignores cancellation, checks that callers get 503
without starting more provider work, and verifies recovery after the outstanding check settles
and the cached failure expires. A permanently unsettled adapter leaves this process reporting
storage unavailable. Live S3 transport and multi-process request volumes were not measured.

Typecheck, lint, the production build, 836 unit tests and 426 integration tests passed. One
POSIX signal case was skipped on Windows. Chromium verified the administrative note across both
themes and viewport sizes and without JavaScript. GitHub listed no open PRs.

The recovered catalog image pass found a **medium-priority** availability and authorization
gap in `src/app/(member)/loja-pronta/(painel)/produtos/recovered/[id]/images/[index]/route.ts`
and `src/features/legacy-stores/server/publication-runtime.ts`. Both read complete storage
objects before checking integrity. Preview requests also relied on an access decision made
before the read. Both paths now cap reads at the archived byte count, use the storage read
deadline, and verify the exact byte count and SHA-256 digest. Previews use the existing
10,000,000-byte Shopee image limit, return private no-store responses, and reread the current
session, entitlement, ownership and image metadata after storage finishes.

The preview regression covers a valid image, a same-size checksum mismatch, an oversized body
without a reported length, invalid indexes and a session revoked during the read. The worker
test checks the byte limit passed to storage and verifies that a corrupt image prevents upload
and publication. The preview now needs a second catalog read. Production archive sizes,
storage latency and per-account concurrency remain unmeasured. An archived object over the
preview limit returns 404.

Typecheck, lint, the production build, 836 unit tests, 428 integration tests and eight Chromium
tests passed. The Windows run skipped one POSIX signal test. Chromium covered previous stores
and administrative
notes on desktop and mobile, in both themes and without JavaScript. The recovered image
endpoint used a storage fixture in integration tests, and the browser test intercepted its
image request. GitHub listed no open PRs.

The buffered storage pass found a **medium-priority** availability gap in
`src/server/storage/read-object.ts`, `readStorageObject`. The reader started its 15-second
timer before opening storage, but still awaited the provider's promise if it ignored
cancellation. The reader now rejects on cancellation independently of the provider, cancels
any body delivered after cancellation, and rejects invalid byte limits before opening
storage. The same signal covers opening and body consumption. The provider operation can
remain pending if the underlying transport never honors cancellation or settles. The direct
streaming routes were addressed in the subsequent pass below.

The PostgreSQL and storage fixture regression makes the provider ignore the signal, checks
that the private preview returns 503 before the provider settles, and then verifies that the
late body is cancelled. It also checks pre-aborted requests and nonpositive, fractional
and nonfinite byte limits. Internal storage timeout comments and request-body test descriptions
are now in English. The UTF-8 fixture still uses multibyte characters.

Typecheck, lint, the production build, 836 unit tests and 435 integration tests passed. The
Windows run skipped one POSIX signal test. Chromium verified administrator-only patch notes
on desktop and mobile, in both themes and without JavaScript. GitHub listed no open PRs.

The direct media streaming pass found a **medium-priority** availability gap in
`src/server/storage/open-stream.ts` and its video, SLL media and bundled-material verification
callers. An adapter could remain pending before headers despite its transport timeout. The
shared opener now rejects after 15 seconds or when the caller cancels, and cancels any body
returned late. It removes the opening timer's listener when storage returns, so a valid video
range or other streamed response can finish after the opening deadline. Buffered reads and
startup verification keep their end-to-end deadline. SLL media routes return a private 503
with generic text and structured provider diagnostics if opening fails.

The integration tests verify that a valid partial video can finish after the opening deadline,
startup releases the publication lock on timeout, and lesson downloads return a private
retry response on failure. The production provider and long-running transfers were not
measured. A transport that never settles can still hold its own resources after the caller
has returned.

Typecheck, lint, the production build, 836 unit tests and 438 integration tests passed. The
Windows run skipped one POSIX signal test. Eight Chromium tests passed. They exercised
video ranges and captions on desktop and mobile in both themes, administrator patch notes,
course cover access and draft editing, and tool downloads after archival. Browser requests
used a local S3-compatible service. GitHub listed no open PRs.

The media transfer pass found a **medium-priority** availability gap after storage headers
arrive. The request could keep waiting for bytes from a stalled source after the opening
deadline had been cleared. `src/server/storage/transfer-stream.ts` now closes the response
stream and cancels the upstream reader after 30 seconds of waiting for the next nonempty
chunk. It starts the timer on demand and clears it between reads, so downstream
backpressure does not count against that window. Video range length checks and SLL access
rechecks still apply. An idle timeout after response headers terminates the transfer
instead of changing the HTTP status, and emits a diagnostic without file or user identifiers.

The unit regressions cover stalling after the first bytes, an adapter that never finishes
cancelling, downstream backpressure, a disconnected client and direct consumer cancellation.
The 30-second idle budget has not been tuned against production storage or proxy telemetry.

Typecheck, lint, the production build, 840 unit tests and 438 integration tests passed. The
Windows run skipped one POSIX signal test. Eight Chromium tests with local S3-compatible
storage covered playback and captions, administrative patch notes, course covers and
tool downloads. GitHub listed no open PRs.

The IP identity pass found a **medium-priority** abuse-control gap in
`src/lib/forwarded-client-ip.ts`, `src/server/request/client-ip.ts`, and the authentication
and WhatsApp analytics callers. The application used the full IPv6 address as the key, so
addresses within the same /64 received separate budgets. The application now shares
their budget, and IPv4-mapped IPv6 addresses share the plain IPv4 key. The configured
proxy position and all existing quotas are preserved. Existing IPv6 host counters expire
normally and are no longer consulted after rollout. Multiple legitimate clients on one
/64 share the same quota, as clients behind one IPv4 address already do.

The unit tests cover compression that crosses the prefix boundary, distinct networks,
mapped IPv4, missing and malformed proxy fields, and scoped addresses. Internal proxy
validation messages and rate-limit test descriptions are in English. Production ingress
still needs independent verification. The generic Better Auth HTTP handler also has a
separate library-managed limiter, outside the application counters examined in this pass.
See [RFC 8981 on temporary IPv6 addresses](https://www.rfc-editor.org/rfc/rfc8981.html#section-3.1)
and [RFC 4291 on IPv4-mapped addresses](https://www.rfc-editor.org/rfc/rfc4291.html#section-2.5.5.2).

The Chromium regression exercises the full sign-in action with distinct addresses in one
/64 and then verifies that an account holder on a different /64 can still sign in. Typecheck,
lint, the production build, 841 unit tests, 438 integration tests and 16 Chromium tests
passed. Windows skipped one POSIX signal test. GitHub listed no open PRs.

The Better Auth HTTP pass found a **medium-priority** abuse and availability gap in
`src/app/api/auth/[...all]/route.ts` and `src/server/auth/auth.ts`. The library's default
HTTP limiter used process memory and could group unrelated users when the forwarded header
contained multiple addresses. The catch-all also delegated paths unused by the application.
The route now limits session reads to 100 per minute with the application's trusted proxy
policy and shared PostgreSQL counter, including IPv6 /64 grouping. The health endpoint
remains callable after session requests reach their cap. The separately routed password
reset links and email confirmation keep their existing handling. The HTTP allowlist
preserves GET and HEAD for session and health reads. Other paths return 404.

The PostgreSQL regression starts a counter one point below the cap and verifies that only
one of two concurrent reads from the same /64 succeeds. A request from a different network
and a health check still succeed. Unknown sources share one session-read budget because
their IP addresses cannot be verified. The existing database-outage fallback is process-local.
The shared counter adds a database round trip to public session reads. Production proxy
configuration, the proportion of requests without a verified IP, and counter load across
replicas remain unmeasured.

Typecheck, lint, the production build, 841 unit tests and 439 integration tests passed.
Windows skipped one POSIX signal test. Fourteen Chromium scenarios covered the public
API, sign-in, recovery and administrative notes. The public API scenario passed again
with explicit HEAD and POST coverage on the final route. GitHub listed no open PRs.

The shared counter deadline pass found a **medium-priority** availability gap in
`src/server/auth/rate-limit.ts`, `countInDatabase`. A query on a checked-out connection
had no deadline, so a locked counter could keep authentication requests and pool slots
waiting. The counter now uses the same transaction-local two-second PostgreSQL deadline
as the worker heartbeat and a three-second client timeout per command. The shared
helper in `src/server/db/deadline.ts` discards the connection after failures to prevent
reuse with a possibly open transaction. Timeout and lock-cancellation errors deny the
attempt. Other database errors retain the process-local fallback and log the decision
with safe diagnostic fields.

A PostgreSQL regression holds a counter row one point below its cap. It verifies that
the timed-out request is denied with SQLSTATE `57014`, leaves the counter unchanged,
and that the remaining attempt succeeds after the lock releases. The existing check
for an already-full counter still avoids waiting on the row lock. The pool's five-second
checkout timeout is separate, and the bounded transaction adds setup and commit round
trips. Production latency and pool saturation remain unmeasured.

Typecheck, lint, the production build, 841 unit tests, 440 integration tests and 14
Chromium tests passed. One POSIX signal test was skipped on Windows. Three focused
PostgreSQL regressions were repeated after the final timeout handling adjustment.
GitHub listed no open PRs.

The presence contention pass found a **medium-priority** availability gap in
`src/features/presence/server/record.ts`, `recordPresence`, and
`src/app/api/presence/route.ts`, `POST`. A checked-out database connection could
wait on a locked presence row with no statement deadline. Concurrent reports can
contend for the same row even when PostgreSQL ultimately skips the update. Presence
writes now use the two-second PostgreSQL statement deadline and the per-command
client timeout. The route returns a non-cacheable 503 on failure and logs only
bounded error metadata and the PostgreSQL diagnostic code.

The write still checks current session access in its statement and compares
timestamps in the conflict handler. A precheck against only the previously committed
presence row could discard a return to that page while a concurrent change to
another page was still uncommitted. The integration test holds the row lock and
checks for SQLSTATE `57014`, unchanged presence, and a successful update after
release. The per-account pre-body budget remains process-local. Transaction setup
and commit add round trips to valid reports. Production contention and throughput
remain unmeasured.

Typecheck, lint, the production build, 841 unit tests, 441 integration tests and seven
Chromium tests passed. The integration suite passed on rerun after PostgreSQL terminated
a migration-test connection during the first run. Windows skipped one POSIX signal test.
The browser run covered API presence and administrative patch notes. GitHub listed no open PRs.

The browser presence pass found a **medium-priority** ordering and availability issue in
`src/features/presence/collect-device.ts` and
`src/features/presence/components/presence-heartbeat.tsx`. Every heartbeat waited on
the same optional browser hints promise. A pending promise suppressed reports, and
callbacks already awaiting hints could still send a previous page after navigation or
send from a tab that had become hidden. Collection now returns immediately with the
basic device details, caches optional hints when they arrive, and includes them in
later reports. The request uses low fetch priority where the browser supports it.
Server ordering still follows PostgreSQL statement time if separate requests already
in flight arrive out of order.

The Chromium regression defers the optional hints, observes a request for the
current profile page and then verifies that a subsequent request includes the
resolved device model. Typecheck, lint, the production build, 841 unit tests,
441 integration tests and eight Chromium tests passed. The browser run included
administrative patch notes on desktop and mobile in both themes. Windows skipped
one POSIX signal test. GitHub listed no open PRs.

The administrative presence overview pass found a **medium-priority** scalability and
data minimization gap in `src/features/admin/server/online.ts`, `getOnlineStudents`.
Both the overview page and its 30-second refresh fetched up to 500 people, formatted
device details and looked up lesson titles before sending the rows to a component
that showed six. Both entry points now limit the SQL result to six rows before
formatting and serialization. The same statement still counts all visible online
accounts. The dedicated online view retains its 500-row limit and full total.

The PostgreSQL test seeds more than 500 active rows with tied timestamps and a
hidden account. It checks the six dashboard rows, their deterministic order,
the full list cap and the uncapped total. The count still reads the eligible
presence window, so its cost grows with the number of active accounts. The
deployed query plan and response sizes remain unmeasured.

Typecheck, lint, the production build, 841 unit tests and 441 integration tests
passed. Windows skipped one POSIX signal test. Two Chromium tests checked the
overview and dedicated online list, and the administrative notes. The overview
was checked at mobile and desktop widths in both themes. GitHub listed no open PRs.

The administrative access totals pass found a **medium-priority** reporting issue in
`src/features/admin/server/overview.ts`, `readAdminOverview`. The “Compras ativas” tile
counted every Hotmart purchase flagged active, including expired terms and purchases
whose areas had all been revoked. The per-product totals also counted blocked accounts
with surviving entitlements. The overview now counts a Hotmart purchase once if it is
in term, belongs to an unblocked account, and has a current membership for at least one
mapped area without a purchase-specific revocation. The per-product totals exclude
blocked accounts. The dashboard uses the same term and revocation predicates as the
access checks. The cached overview retains its existing refresh policy and uses a new
cache key for rollout.

The regression covers an eligible two-area purchase, partial and full revocation,
an unmapped offer, a blocked or missing account, an inactive purchase, and future,
expired or missing term dates. The browser checks the tile with one eligible purchase
and one expired purchase. Production query cost and cache freshness remain unmeasured.

Typecheck, lint, the production build, 841 unit tests, 442 integration tests and two
Chromium scenarios passed. The browser covered desktop and mobile, both themes and
the administrative notes. Windows skipped one POSIX signal test. GitHub listed no open PRs.

The pending Hotmart recovery pass found a **medium-priority** inconsistency in
`src/features/hotmart/server/pending-events.ts`, `replayPendingHotmartEvents`, and
`src/features/hotmart/server/pending-events-panel.tsx`. The live processor accepts
historical refunds without a current product mapping. Batch selection only recognized
matching purchases in the webhook table, and the panel suggested configuring the
product even when a recorded purchase was enough. The batch now also checks the
historical transaction and the provider product ID when supplied. The list uses the
same recorded-purchase predicate and still checks whether original fields are present.
Recovery continues to validate product identity and administrative access before committing.

The database regression covers a mismatched historical product ID, successful
recovery after matching the ID, and the resulting removal of the SLL membership.
Chromium covers the guidance and recovery action for a recorded webhook purchase
without a mapping. Selection still scans eligible pending candidates before its
50-row limit. Production backlog and query plans remain unmeasured.

Typecheck, lint, the production build, 841 unit tests and 443 integration tests
passed. Windows skipped one POSIX signal test. Eight Hotmart Chromium tests passed,
including desktop and mobile, both themes and operation without JavaScript. The
administrative notes scenario passed in isolation after a test account query
failed in the combined run. GitHub listed no open PRs.

The remaining audit includes each route and Server Action, their authorization and storage effects,
schema and migration checks, development dependency updates, React/browser behavior, scripts and video code.
Production ingress topology, query plans and runtime telemetry require evidence from the actual
deployment or representative metrics. Coverage should include cross-account authorization,
timestamps and currency boundaries, interrupted workers, stale claims, uncertain provider responses,
and simultaneous entitlement, credential and connection changes.
