# Changelog

Dates use the America/Sao_Paulo time zone. Operational verification and rollout limits are
recorded separately from code integration.

## 2026-12-28

- Add the 2026-12-23 Zé Mauro mentorship live recording to `data/mentorship/content.json`
  with its own one-time release key (`mentorship-recording-2026-12-23`).

## 2026-12-21

Fixes from a full code review (Claude, Codex, Gemini). The shared default student password was
left unchanged by the owner's decision.

- Fix: `withAdminRole` returns `'user'` for students; migration `0124_student-role-backfill`
  restores NULL roles, which had broken the first-access password, invite worker and SellBridge
  benefit after any admin edit.
- Fix: the SellBridge progress route no longer recovers the Shopee connection during staff
  visits (blocked rule `recoverShopeeConnectionRoute`) and spends `sellBridgePerUser` first.
  `readJourney` gains `readOnly`, used by `readStoreProgress` and the `loja-pronta` layout during
  visits; `markStoreNoticeSeen` skips visits. `connectShopeeAction` and
  `checkShopeeConnectionAction` are rate-limited (`shopeePerUser`, `sellBridgePerUser`).
- Fix: SellBridge eligibility requires the account not to be banned; accounts paused for lost
  access are re-queued when access returns. A manual `loja-pronta` revoke pauses the pending
  SellBridge account. `pending_cpf` is cleared (and `request_key` rotated) after definitive
  refusals from the 3rd attempt.
- Fix: store approval is bound to `md5(setup_request::text)`. Approve, retry, template change and
  autopilot re-check the staff/admin session inside the transaction and write the audit row
  atomically.
- Fix: `startAutomaticSetup` uses a `setup_claim_id` lease for every post-network write. A 2xx
  with an invalid body is retryable with the same idempotency key. `published` items are final.
  Product events must match the subject's current setupId (503 while the setup answer is not yet
  saved). Retries read published items under the onboarding row lock and clear `notice_seen_at`.
- Fix: SellBridge `terms.url` and `shopUrl` must be https without credentials. Admin store page:
  `requireStaff` before a guarded `decodeURIComponent`; shop link opens in a new tab.
- Perf: `listStoreSetups` selects only needed columns and always includes stores needing staff
  action. Migration `0123_automatic-store-claim-and-indexes` adds `setup_claim_id`,
  `sellbridge_accounts_updated_idx`, `sellbridge_onboarding_stalled_idx` and narrows
  `store_templates_discount_check` to 5, 10, 15, 20, 25, 30. `createSellBridgeCode` no longer
  deletes expired codes per request (`pruneExpiredAuthRows` covers them).
- Fix(admin): an admin email change revokes the target's sessions and staff-started visits; staff
  guards reject sessions with an unverified email. The presence-visibility control keeps its
  designated address and now also requires that email to be verified.
- Fix(errors): separate per-process write budgets for browser (20/min) and server (60/min)
  error reports.
- Fix(hotmart): recoverability ignores the email-changed suffix; older approved events may
  backfill a missing `purchasedAt` only. Hottok: cached HKDF key, 16-byte GCM tag, SHA-256 digest
  comparison.
- Fix: Zod validation of the supplier `SelectionContext`/intent; lead id validated before lookup
  and redirect; store-change images checked by real format and page count; SLL tool material
  downloads revalidate session and access before streaming; WhatsApp fallback redirect uses
  `BETTER_AUTH_URL`; the assistant worker no longer sleeps after processing a store change.
- Security: full CSP (`default-src 'self'`, explicit img/media/frame/connect/font/style/worker
  sources, `object-src 'none'`, `base-uri 'self'`). `script-src` keeps `'unsafe-inline'`
  because nonces would force dynamic rendering.
- Chore: oxlint ignores `tmp/`, `output/`, `.agents/`, `.claude/`; removed unused
  `emailRepliesAction`.

## 2026-12-18

- Add a store discount to store templates (`store_templates.discount_percent`, 5 to 50, `null`
  for none; migration `0122_store-template-discount`). The form offers "Sem promoção" and 5% to
  30%; the automatic setup sends it as `promotion.discountPercent`. SellBridge creates the Shopee
  shop discount (`v2.discount.add_discount`) once the products are live, starting an hour later
  and lasting 179 days. Requires the matching SellBridge release (migration `0159`).
- Send the student's studio logo with the automatic store setup (`profile.logo`). The PNG is
  read from the bucket and re-encoded as a square white-background JPEG that fits the
  SellBridge 24,576-byte limit (`encodeSetupLogo`); an unreadable or oversized logo is left out
  and the store still publishes. `POST /store-setups` now waits up to 30 s instead of 10 s:
  SellBridge asks Shopee and the AI about up to twenty products before answering. Requires the
  SellBridge change that raises the automatic plan from 5 to 20 products and the body limit to
  256 KB; until it is deployed, templates with more than five usable products keep failing with
  `validation_failed`.
- Strip or refuse emojis in product descriptions sent to SellBridge, which refuses them
  (`refuseEmoji` on `listingDescriptionSchema`) and fails the whole store setup. Added
  `hasEmoji` and `removeEmojis` in `src/lib/text.ts`, mirroring the SellBridge rule. Automatic
  setups strip them (supplier titles used as fallback descriptions may carry them); the manual
  review form refuses them with a specific message; AI copy suggestions are stripped before
  validation. The other SellBridge payloads were reviewed: the approval setup and the Loja
  Pronta entry link already send current product IDs, and profile names and descriptions stay
  within the SellBridge limits.
- Fix automatic store setups refused by SellBridge with `validation_failed`. Templates can keep a
  legacy combination ID that SellBridge now resolves to its grouped model; `buildSetupRequest`
  sent the stored ID, and SellBridge refuses any plan whose `requestedId` differs from the
  current product ID. The request now carries the current ID (deduplicated), and leaves out
  products SellBridge would refuse: variations while grouped publishing is off, titles under 10
  characters and descriptions under 20 (title and description are joined first). Refused
  problem `issues[].path` values are now logged with the failure code. Stores already failed
  this way publish after support clicks “Tentar de novo”.

## 2026-12-16

- Hold automatic store setups for support approval before they reach SellBridge. With the
  autopilot off (default), `startAutomaticSetup` builds and saves the setup request, then parks
  it as `awaiting_approval`; approval in `/admin/lojas` (`stores.deliver`) resends the same saved
  request. Support can swap the store template while nothing has been sent. Admins toggle the
  autopilot in `store_setup_settings`; turning it on lets the worker release waiting setups.
  Actions are recorded in `staff_audit_log`. Apply migration 0120. Setups already running are
  unaffected; setups not yet sent will wait for approval after deploy.
- Let support retry a failed automatic store from `/admin/lojas`. `retryFailedSetup` rebuilds
  the request from the current catalog (or reuses the saved one without a template), drops
  every product already published by earlier setups (accumulated in
  `sellbridge_onboarding.published_product_ids`), sends it under a new idempotency key and clears
  the old `setupId` so late events from it cannot touch the new setup. The retry counts as
  approved and is recorded in `staff_audit_log`. The store page now lists each sent product's
  result after the request is cleared. Apply migration 0121.
- Paginate `/admin/lojas` (25 per page, `?pagina=` kept with `?filtro=`; a page past the end
  redirects to the last one). Statuses are computed in the app, so the list is still read whole and
  sliced by `storesPage`; the read cap rises from 300 to 5000 and gains a `userId` tiebreaker so
  stores never move between pages.

## 2026-12-15

- Render the lesson content blocks (links, files, images, extra videos and notes) in the new
  SLL journey lesson, reusing the old player renderer. Before, the journey showed only the
  first video and the description, hiding anything the admin added.
- Apply migration 0119 to add the Shopee website link to the `credenciamento-shopee-vinculacao-escala-shop`
  lesson. It skips lessons that already have a Shopee link.
- Add the redesigned SLL member area behind `SLL_NEW_AREA` (`off` | `preview` | `on`, default
  `preview`). Preview shows it to admins and `SLL_NEW_AREA_PREVIEW_EMAILS` only; the current area
  stays unchanged for everyone else. Set `on` after the owner approves to switch all buyers.
  No migration. Content still comes from the published SLL tracks.
- Carry confirmed account and product costs into the detailed SLL price calculator. Reset both
  simulations together and keep markup and sale margin independent.
- Preserve grapheme clusters in avatar initials, align course action names with their labels
  and focus the first invalid field when multiple required menus are empty.
- Restrict staff account changes to platform owners: editing email, role, block status or
  sessions of a staff account, or creating an admin, now requires `isPlatformOwner`, and an
  owner account can only be changed by itself. Changing a staff email clears `emailVerified`.
  Account edits, blocks and session revocations are written to `staff_audit_log`. With an empty
  `PLATFORM_OWNER_EMAILS`, no one can change staff email, role or unblock staff from the panel.
  Self edits skip the owner check (self-demotion stays refused), and any admin can block or end
  the sessions of a non-owner staff account so a compromised account can be contained.
- Apply migration 0118 to replace the SLL seed copy that promised delivery times and income.
  It only updates rows that still hold the original text, so admin edits are preserved.
- Read clone offers from Shopee with a concurrency limit of 5 instead of sequentially.
- Add `script-src 'self' 'unsafe-inline'` to the CSP (`'unsafe-eval'` only outside production).
  Inline stays allowed because Next and the theme script are inline; nonces would force dynamic
  rendering. Panda video is an iframe and is unaffected.
- Set `statement_timeout` and `idle_in_transaction_session_timeout` to 2 minutes on the app pool.
  Confirm no worker query legitimately runs longer before deploying.
- Bound the worker shutdown wait for background tasks to 20 s (supervisor kills at 30 s) so the
  database pool always closes.
- The /menu Loja Pronta card reads the automatic journey step without side effects
  (`peekJourneyStep`) when the automatic path is on.

## 2026-12-12

- Apply migration 0117 before deploying the updated web application and logo workers.
  It distinguishes a scheduled retry from an active generation lease so the member area
  can stop polling after the last failed attempt without interrupting a paid generation.
- Apply migrations 0115 and 0116 before restarting the application and workers. They add
  a per-brand logo lease and a request key for replacement purchases. Drain older workers first.
  Automatic store retries preserve setup payloads on interrupted reads, reconcile pending
  accounts with SellBridge and protect ownership confirmations. Shutdown drains active work.
  Verify the configured authorization origins before enabling the automatic flow.
- Protect community photos after uncertain writes, reuse the visit transaction for mentorship
  checks and reconcile lesson progress with SLL activity and refund details.
- Check the presentation bundle independently of the retired logo preview, isolate course
  scenarios and keep local scratch files out of the application type check.

- Report dated Sistema Loja Lucrativa orders for Hotmart IDs `8286737` and `8383832` together
  and by sales channel. Count each transaction once across open requests, refunds and
  chargebacks. Keep the existing confirmation-date and student activity views separate.
  This read-only report depends on retained Hotmart notifications. Verify delivery of
  `PURCHASE_PROTEST` for both products before comparing historical totals.

- Reorganize SLL metrics around a period summary, paired daily bars and a separate buyer
  breakdown. Native disclosures keep date selection, daily counts, lesson activity and
  comparison details available without JavaScript. The metrics queries are unchanged by this layout update.

- Add an administrator-only Hotmart reconciliation section to `/admin/metricas`. The inclusive
  Brasília date filter supports up to 92 days. Inventory combines configured numeric IDs, codes,
  stored purchases and observed webhooks. Approvals without a dated purchase are
  reported separately using order time or, if missing, approval time. Historical deliveries cannot verify current provider subscriptions.
- Exclude incompatible refund identities, keep undated orders separate, and show daily
  refunds even with zero sales. Product totals and daily counts use the same transactions.
  Entitlements and webhook processing are unchanged. Production reconciliation remains pending.

- `/admin/metricas` adds "Reembolsos feitos no período": SLL refunds and chargebacks whose
  Hotmart event time falls in the period, from any purchase, split by whether the purchase
  (`hotmart_purchases.purchased_at`, else the earliest event `ordered_at`) came before the
  period. The rate divides them by the period's SLL sales, matching the Hotmart dashboard. The
  daily refunds chart now uses the same count. The cohort tile is relabelled "Compraram e já
  reembolsaram".

- SellBridge `account.linked` accepts `organizationId: null` (sent while a linked account waits
  for its owner to sign in), so the webhook stops answering 400 and SellBridge stops retrying.
  `account.confirmed` now stores its `organizationId` when the account has none. A late
  `account.linked` (a retry landing after `account.confirmed`) keeps the stored organization
  and `ownerConfirmedAt` instead of clearing them.

- Add `/admin/metricas` (admin only, `requireAdmin`), listed as "Métricas do SLL" under Painel.
  Buyers are people with an SLL-granting Hotmart purchase (`hotmart_product_mappings` or
  `hotmart_product_ids` with `access = 'sll'`) whose `purchased_at` falls in the chosen period,
  bounded at midnight America/Sao_Paulo. A person is "refunded" when any of those purchases has a
  `PURCHASE_REFUNDED` or `PURCHASE_CHARGEBACK` event; refund requests still under review never
  reach the webhook, so they count as "stayed". "Watched" means more than 30 seconds of playback
  or a completed lesson (completion resets `last_position_seconds` to 0). "Entered" means a
  `user_presence` row or any lesson progress. Last place comes from `user_presence`, which keeps
  only the latest page per account. Charts are plain HTML bars with token colors and a table view.
- `store.connection_failed` accepts two more SellBridge reasons: `seller_registration` (Shopee
  has not cleared the shop because the seller registration is unfinished) and `shop_banned`.
  The student sees a specific next step for each, and the admin error list names them. Before
  this, an unknown reason made the whole event invalid. SellBridge only starts sending them
  after this change is live.

## 2026-12-11

- Store templates accept up to 20 products (`STORE_TEMPLATE_PRODUCTS`; migration 0114 raises the
  `store_templates_products_count_check` constraint from 5 to 20). The template picker
  reads the SellBridge `/choices` list 100 items per page (the API maximum) and groups items
  the supplier registered as separate products by the title before the last " - ", splitting
  the suffix into colour and size (`template-product-groups.ts`). `readTemplatePickerPage`
  spends up to two extra reads (the previous page's last item and the next page) so a product
  split across pages shows whole on the page where it starts. Each chosen variation is still
  its own SellBridge product and counts toward the 20; the SellBridge `/store-setups` contract
  has not been checked for a product limit above five.

- Add the 2026-12-09 Zé Mauro mentorship live recording to `data/mentorship/content.json`
  with its own one-time release key (`mentorship-recording-2026-12-09`).
- Every Loja Pronta buyer now takes the automatic store path. `readJourney` enrolls a buyer with
  Loja Pronta access and no `sellbridge_accounts` row (pre-launch Hotmart buyers and manual
  grants), using her latest in-term Hotmart purchase or a `manual-grant:<userId>` placeholder.
  A new `loja-pronta/layout.tsx` sends every legacy Loja Pronta page (suppliers, products,
  Shopee connection, conversation) to `/minha-loja` once the journey has an account. Route
  handlers (logo, fonts, SellBridge bridge) are unaffected. The automatic setup profile uses
  the student's confirmed brand name and description when she has one. Requires
  `SELLBRIDGE_AUTOMATIC_SETUP=on` in production; SellBridge must accept the `manual-grant`
  purchase placeholder. Loose size and color products are still published one by one.

## 2026-12-10

- The onboarding counter no longer grows mid-conversation: `stepHeader`/`stepTitle` count only
  the questions everyone answers, and a conditional question (`nome`) takes the number of the
  question that opens it. The step page title no longer reads the session for this.
- The whole brand is now automatic. `finishConversation` calls `confirmAutomaticBrand` in the
  same transaction: it fills the missing name (`automaticBrandName`: the Shopee store name from
  the new conditional `nome` question, the legacy typed name, or the first `nameSuggestions`
  idea) and description (`automaticBrandDescription`), sets `completedAt` and
  `publicationFingerprint`, and moves the store to phase 3 (or 4 for Shopee sellers). The logo
  is drawn by the worker (`processAutomaticBrands`, every 15 s): one `createStudioLogo` call at a
  time, a 5-minute in-memory backoff after a failure, the same 4-generation cap, and an existing
  studio logo is reused without a new generation; the fingerprint is refreshed when the logo
  lands. The worker also confirms half-made legacy brands in phase 2, keeping saved choices.
  Removed the brand editing steps, the logo studio UI and their actions (`saveBrandName`,
  `saveBrandDescription`, `finishBrand`, `createLogo`, `uploadLogo`, `chooseLogo`);
  `/loja-pronta/marca` is now a read-only page and the old step URLs redirect to it. The
  conversation steps now depend on the answers (`stepsFor`, `askedQuestions`). No migration.
- Logo studio is now fully automatic: opening `/loja-pronta/marca/logo` calls `createLogo()`
  (no arguments) with picks derived server-side from the onboarding answers (`autoPicks` over
  `studioSuggestions`; previously saved picks still win). Removed the six choice screens, the
  review, one-tap tweaks (`tweakLogo`), `saveStudioPicks` and the speech transcription route
  (`/loja-pronta/marca/transcrever`). Renaming the store auto-creates a logo with the new name.
  Staff visits do not auto-start (it would spend the student's quota). Same 4-generation cap.

## 2026-12-09

- Store templates: `/admin/modelos-de-loja` (Operação > Modelos de loja) lets anyone with
  `stores.deliver` create, edit and delete Loja Pronta templates (niche, store name, description,
  logo style/colour/feelings, up to five products). Products are picked live from the SellBridge
  API (`/suppliers` and `/suppliers/{id}/choices`, the same grouped catalog members see) and
  re-confirmed on save; the template stores the supplier and product IDs with their titles at
  pick time. Catalog reads use the `sellBridgePerUser` rate limit. New table `store_templates`,
  migration `0110_store-templates`. Templates are staff-only and not linked to the assisted
  delivery flow yet.
- Stop the SLL supplier directory from exhausting the shared SellBridge developer key quota
  (60 requests/minute). A new supplier with 5,786 draft products (290 pages) made the raw
  `/products` availability scan walk page after page until SellBridge answered 429, which put
  the shared cooldown on every supplier page, Loja Pronta included. The scan now asks
  `/choices` (approved products only) first and stops after five pages.
- Prepare and track five-product Shopee setup plans through the SellBridge benefits bridge.
  Keep each approval receipt in the student's account, and enable editable copy suggestions
  when DeepSeek is configured. Production rollout depends on the companion SellBridge API.

## 2026-12-08

- Turn off Turbopack's development filesystem cache when `CI=true`
  (`experimental.turbopackFileSystemCacheForDev` in `next.config.ts`). Each Playwright suite in
  the integration job starts a new `next dev` on top of the previous suite's cache, and later
  suites intermittently crashed with "task is missing in memory or persistent storage" or "failed
  to initiate panic". Local development keeps the cache.
- Move the CI workflow to `actions/checkout@v7`, `actions/setup-node@v6` and `actions/cache@v6`,
  which run on Node 24, removing the Node 20 deprecation warning on every job.

## 2026-12-07

- Integrate the unmerged `fix/codebase-audit` branch (2026-11-13 audit) onto main as 49
  commits, keeping main's behaviour wherever both changed the same area. Highlights: Hotmart
  webhook event locks, credential-version and body/token limits, recorded-refund recovery;
  hashed password-recovery and first-access links with an account email queue
  (`account_email_jobs`) and an explicit `/confirmar-email` step; atomic and audited staff
  visits with worker reconciliation of missing exits; admin rechecks on every write and
  one-snapshot listings; Shopee/Bling callback expiry and refresh claims; storage reads and
  streams with deadlines and `private, no-store` for private media (community photos
  included); per-account SLL progress locks; shared, IPv6-/64-grouped rate limits; bounded
  presence, health and cleanup queries.
- Migrations: the branch's unpublished migrations are regenerated after main's 0098:
  `0099_codebase-audit-checkpoint` (the branch's 11 checkpoint migrations in one file, plus
  the hand-written store-job status fix), then `0100_rate-limit-expiry-index` through
  `0108_bling-refresh-attempt`. All are additive (new tables, columns and indexes) except the
  one `UPDATE` on blocked clone jobs that already have a recorded result.
- A manual course choice (`student_experiences.manual_expert`) now counts only while an active
  manual SLL grant exists.
- SellBridge benefit bridge: `/api/sellbridge/authorize` now uses its own rate-limit scope
  (`sellBridgeAuthorizePerUser`, 6/min) instead of sharing `sellBridgeEntryPerUser` with the
  supplier-selection hand-off. When the limit is hit, the member is sent to
  `/loja-pronta?sellbridge=aguarde` with a wait notice instead of returning to the SellBridge
  callback without a code (which SellBridge read as "no benefit").
- `SELLBRIDGE_BRIDGE_ORIGIN` accepts a trailing slash. A short secret or an origin with a path,
  query or credentials still disables the bridge, but now logs one `[sellbridge]` error per
  process instead of failing silently.
- `/api/sellbridge/benefit` caps the request body at 4 KB.
- The `links:create` scope check is cached per process (not per route bundle); failures are
  cached for 5 s instead of 60 s.
- Operational: the current developer key has read scopes only, so the selection hand-off keeps
  showing the pending state until a key with `links:create` is issued. Key expires 2027-02-23.
- Add `/admin/erros`, an administrator-only error log (migration `0097_app-errors`). Server
  errors are captured by `onRequestError` in `src/instrumentation.ts`; client render errors that
  reach `error.tsx` or `global-error.tsx` without a digest are sent through the
  `reportBrowserError` Server Action (rate limited per IP). Occurrences are grouped by source,
  route type, error name, the first message line without numbers, and the route pattern. Only the
  path is stored, never the query string or the account. Each process writes at most 60
  occurrences per minute, a new occurrence reopens a resolved group, and groups without
  occurrences for 90 days are deleted when the page loads. Errors caught and handled inside
  actions, and client errors outside a React error boundary, are not captured.
- Let Zé-only SLL accounts connect their Shopee store. `/sll/minhas-lojas/conectar` and the
  Shopee connection actions now accept either SLL expert (`requireProduct`/`requireProductAction`
  with a null expert); Zé-only accounts see the page inside the Zé course frame, reached from a
  new "Minha loja na Shopee" menu item (hidden in the admin preview). Before this, those
  accounts were redirected to `/ze-mauro` and had no way to link a store. The Shopee pilot and
  enablement settings still apply. Mentorship-only buyers (no `sll` product) are unchanged.
- Make the Shopee per-account lock (`locked()` in `src/features/shopee/server/connection.ts`) wait
  with a 25 s deadline (above the 20 s image upload timeout) using `pg_try_advisory_lock` and release the pooled connection between
  attempts. Before, every waiter held a pool connection inside an unbounded `pg_advisory_lock`, so
  a few tabs of one student during a publication could exhaust the default 10-connection pool and
  fail every request on the site. A timeout now surfaces as `ShopeeApiError('unavailable')`. Lock
  keys move from 32-bit `hashtext` to 64-bit SHA-256 keys (`shopeeLockKey`); during a rolling
  deploy, old and new processes do not exclude each other for the few seconds they overlap.
- Classify Shopee failures: `ShopeeApiError` now carries `authorization` (`error_auth`,
  `invalid_access_token` and the documented `invalid_acceess_token` spelling, or HTTP 401),
  `retryable` and `retryAfterMs`. The `reason` values are unchanged, so callers that treat
  `rejected` as "definitely not applied" keep working.
- When any API call rejects the current access token, the connection is revoked (only if the
  rejected token is still the stored one), so the student sees the connect button instead of a
  stale "connected" state.
- Retry `readShopeeResource` reads up to three times on 429, 5xx and network errors, following
  `Retry-After` up to 10 s with jittered backoff otherwise. Timeouts, writes, uploads and token
  requests are never retried.
- Refresh the access token 10 minutes before it expires (was 60 s).
- Stop revoking the Shopee connection before a token refresh. Only an explicit refusal from the
  Shopee revokes it now; timeouts, 5xx, 429 and malformed responses keep the stored refresh token
  for the next attempt (reusing an already spent refresh token only earns a refusal, which then
  revokes). If the current access token is still valid, the operation continues with it. Saving
  the new pair is retried three times. The advisory lock still serializes concurrent refreshes.
- Block `continueWithConnectedShopee` during staff visits: it uses the student's connection and
  moves her store from phase 4 to 5.
- Renew Shopee refresh tokens before their 30-day limit (migration
  `0098_shopee-refresh-token-expiry`). `shopee_connections.refresh_token_expires_at` is set on
  authorization and every refresh; existing rows are backfilled from `updated_at + 30 days`. The
  assistant worker runs `renewExpiringShopeeConnections` hourly when `SHOPEE_ENABLED=true`,
  renewing up to 20 active connections that expire within 7 days, one at a time, with a 2 s lock
  wait so a student's open screen never stalls the loop. The due check is repeated under the lock,
  so a connection just renewed elsewhere is skipped. Failures follow the refresh rules: only an
  explicit Shopee refusal revokes.

## 2026-12-04

- Add the 2026-12-02 Zé Mauro mentorship live recording to `data/mentorship/content.json`.
  Recordings added after the first delivery carry their own one-time release key
  (`mentorship-recording-YYYY-MM-DD`), so the deploy inserts only the new recording and never
  restores recordings or lessons an administrator removed or edited.

## 2026-12-03

- Open SLL Resources (Ferramentas Automáticas) to every SLL member again, keeping mentorship
  buyers' access; mentorship lessons and lives still require the mentorship purchase or a review
  account. The mentorship gate copy no longer calls the resources exclusive.
- Unlock every Method stage from the start. Lesson progress is still recorded; e2e specs that
  asserted locked stages and mentorship-only tools were updated.
- Put Comece aqui at the top of the SLL menu and show Meu plano only after the plan intake is
  saved; the plan action revalidates the SLL layout so the menu updates at once.
- Add optional photos to community posts (migration `0096_community-post-photos`). Photos are
  re-encoded with sharp (WebP, max 1600px, metadata stripped), stored at
  `community/<author>/<id>.webp`, served by `/comunidades/foto/[postId]` with the feed's
  visibility rule, and deleted when the post is removed. Upload was verified locally only up to
  the bucket call: the local environment has no working bucket credentials.

## 2026-12-02

- Register Hotmart products 8885750, 8895636 and 9082512 as Zé Mauro mentorship offers.
  Bind each immutable product ucode from authenticated events and provide scoped replay for
  retained events. Production delivery for the Thiago account requires a provider-side check.
- Redesign the community feed cards: relative dates (`postedAgo`, tested), totals inside the
  like and comment actions, an “Equipe” badge and soft-purple bubble for administrator authors
  (`isTeam` from the feed query), the viewer's own profile photo, and a compact composer.
- Provision 14-day Hotmart review accounts for the Zé Mauro mentorship through a maintenance
  command. The account and its grant are created together, purchases and paid resources remain
  independent, and sessions expire by the review deadline.

- Match the pricing lesson's compact calculator cards, margin control, and centered profit.
  Show the final sale price in the promotion row and the discount amount in the instructions.
- Match the Shopee price calculator to Pri's lesson with a guided seller choice, product markup,
  proposed listing and promotion prices, and unit profit. Keep the configured fee schedule and
  the existing detailed calculation behind an advanced options disclosure.
- Remove the seven-day summary and its metrics request from the administrator email page.
- Scope admin email totals and delivery history to the sending domain configured in `EMAIL_FROM`.
- Add `/admin/emails` with Resend account metrics and paginated delivery history. The page uses
  `RESEND_API_KEY` by default, supports a server-only `RESEND_REPORTING_API_KEY` override, and
  requires administrator access.
- Link Complementary Courses to the published TikTok Shop and Mercado Livre sections of the
  separate Zé Mauro course for authorized viewers.
- Show TikTok Shop and Mercado Livre modules within Complementary Courses, with platform
  selection in the URL and a return link from the existing lesson player.
- Require an active Zé Mauro mentorship purchase for `/sll/recursos`, its tools, and its
  downloads. Reuse the existing Hotmart entitlement, including expiration and refunds.
  Mentorship-only members can open Resources from the mentorship page. The platform strip on
  Resources shows Shopee.

## 2026-12-01

- Add the TikTok Shop (stage `tiktok-shop`) and Mercado Livre (stage `mercado-livre`) courses to
  the Zé Mauro catalog: 24 lessons, 17 Panda videos, 7 pending. `importZeCourse` now also adds
  stages whose slug the existing course has never had (archived stages count) and imports lesson
  `link` blocks; existing stages, edits and progress are untouched. Zé lessons render link blocks.
- Migration `0094_mentorship-lesson-materials` adds `mentorship_lessons.materials` (jsonb, default
  `[]`), edited as one "Name: value" line per material. Live recordings accept Panda links.
- Deliver the mentorship lessons 1–6 and the 11/11, 18/11 and 25/11 recordings from
  `data/mentorship/content.json` once, through `learning_content_imports` key
  `mentorship-ze-doc-2026-12-01`, during `migrate-production`. Only empty lesson slots are filled;
  recordings are stored at 12:00 Brasília and displayed by date only.
- Make the community feed private. Members read, like and comment only on their own posts;
  administrators (not during staff visits) read every post and answer. Feed queries and the like
  and comment actions apply the same author-or-moderator rule.
- Add likes and comments to community posts. Migration `0093_community-reactions` creates
  `community_post_likes` (one row per member and post) and `community_comments` (soft removal by
  clearing the body, idempotent submission keys). New per-user rate limits:
  `communityLikePerUser` and `communityCommentPerUser`.
- Render the community feed inside the SLL (`/sll/comunidade`) and Zé Mauro (`/ze-mauro/comunidade`)
  frames. Actions accept only the known community paths as their return address.
- Remove the area switcher. Members with both products switch areas from the side menus.
- Group every SLL sidebar link under Minha operação, Aprender, Comunidade and Outras áreas. Closed
  Method stages render as non-link text with the stage to finish first. Lessons show “Passo N de M”
  and stages show “Etapa N” above the title, matching the welcome recording.
- Hide the calculator's materials link when the materials page is not published (it returned 404).
- Let administrators preview mentorship lessons, live events and recordings from their own
  session. Staff visits continue to use the student's purchase access.
- Open Pri's SLL dashboard from the member home and the brand link when Pri is the preferred
  course, including for members with Loja Pronta access.
- Put Communities in member side navigation and refine the private feed, composer and empty states.
- Match the presentation video's segmented switcher for members with access to Loja Pronta and SLL.
  The store switcher identifies the member's preferred course and links to it directly. Repeated
  module slugs in the Zé Mauro course have distinct anchors while existing links keep working.
- Align the course sidebar controls and make SLL tools accessible from a top-level link.
  Keep the plan active on related store workflows and highlight the current Zé Mauro module.
  Clear the scroll fade while navigating the rail with a keyboard or forced colors.
- Restore the SLL walkthrough layout, light palette, navigation hierarchy, store connection
  action and original course cover fallbacks. Method steps open the appropriate lesson directly.
  Published artwork still takes precedence, and lesson access and progress use the existing rules.
- Restore recognizable Method links and written progress, a native tools disclosure, direct
  ChatGPT actions, the default price calculator link, and the recorded Shopee Ads course title.
  Adjust the dashboard overlay to keep the original banner artwork visible.
- Add a private community feed shared by members with active Loja Pronta or SLL access. The visible
  recent feed refreshes automatically while preserving drafts. Posts support plain text, older
  posts can be browsed, and authors and administrators can remove posts. Apply the community posts
  migration before serving the new page.

## 2026-11-30

- Count up to 25 supplier models in a Loja Pronta selection. Show the available colors and sizes
  together and resolve legacy SKU choices to their current model. The SellBridge supplier choices
  endpoint must be released first. Grouped selections continue to SellBridge when it reports
  that native Shopee variation publishing is enabled.
- Resume the SellBridge benefit link after sign-in or first access with a fresh authorization
  challenge, so a reusable email link works from a signed-out browser.
- Let buyers with an active Loja Pronta purchase activate the SellBridge Essencial plan from
  the dashboard, products page, or relevant lessons. The benefit uses the Hotmart access term
  and a one-time account link. Rollout requires the corresponding SellBridge migration and a
  shared server-side secret. See [deployment configuration](docs/DEPLOY-COOLIFY.md#sellbridge-purchase-benefit).

## 2026-11-26

- Scope SLL playback checkpoints to the published video and discard out-of-order updates.
  Run the browser coverage for SLL welcome and playback in CI.
- Validate the displayed Shopee authorization before disconnecting from any entry point, so
  stale forms cannot remove a replacement store.

- Show the saved Shopee shop and a management link in SLL. Confirm disconnection against the
  displayed authorization and offer a new connection on the same screen.
- Link to Hotmart purchases and technical access support from the account and password recovery
  flows, with purchase support details as a fallback when WhatsApp is unavailable.
- Confirm assisted delivery cancellation against the displayed request, report its outcome, and
  show whether the student must act or wait in the store dashboard.
- Name the SLL Method consistently, surface the study action above mobile banner artwork, and save
  primary SLL lesson playback positions to the student account using Panda player events.

- Require an active learning hierarchy for archive restoration and apply repeated restore
  requests only once.
- Keep mentorship forms open and retain the save confirmation and focus when a live moves between
  schedule groups.
- Add consistent Lucide icons to administrator content states, mentorship and specialist
  shortcuts, and archive categories. Retain text labels and accessible names.
- Rework the nine administrator content screens. Add URL-based resource editing, contextual
  mentorship form feedback, explicit confirmation when reverting a video replacement, and
  restoration feedback for archived learning content, banners, and resources.
- Redesign the SLL plan with a highlighted next task, day-ordered actions, and a responsive
  column for store data and content preferences. Keep plan actions usable without JavaScript.
- Redesign the member profile around an account summary, section shortcuts, and aligned settings
  cards. Refresh the current request's session read after profile name and photo changes.
- Give the store step a single featured card and place the next lesson in a compact row below it.
- Open the next unlocked lesson and available store step directly from the member product picker.
- Redesign the member product picker with aligned card sections, an in-card store status, and a
  single emphasized next action. Keep product links usable with a keyboard and without scripts.
- Reorganize the administrator sidebar into a task menu with six groups. Open the current route's
  group automatically and align accordion controls with the direct navigation rows.
- Standardize panel insets across the admin navigation. Reveal the current item inside the
  scrolling sidebar, clarify disclosures, and link pending Hotmart events directly to purchase
  mapping.
- Redesign Hotmart purchases with section shortcuts, actionable pending rows, an aligned history,
  independent searches and grouped integration settings.
- Redesign the contact directory with equal overview metrics, expandable filters, a responsive
  table and equivalent mobile details. Show both contact channels and use one follow-up status
  rule across layouts. Match formatted WhatsApp numbers in directory searches and CSV filters.
- Extend the admin rail background to the full document while keeping its contents sticky. Align
  the student access controls by row and retain submitted values after validation errors.
- Rework student access around explicit release and removal controls, equally sized editor and
  legacy review cards on wide screens, and a full-width change history.
- Redesign the student access page with a responsive form, conditional deadline fields, legacy
  review pagination, and linked history entries that distinguish deadlines recorded as expired.
- Redesign the administrator account list with sticky table headings, full text and equivalent
  mobile details. Add a search reset and recover links beyond the last results page.
- Match the administrator WhatsApp settings to the dashboard cards. Display saved contact status,
  assigned topics and inline validation while retaining unsaved input after a validation error.
- Add a native search to the administrator updates history and align dated entries with the
  overview card spacing. Search matches titles, descriptions and categories without accents.
- Give the online presence screen aligned device totals and a responsive account list with full
  names, emails and device details. Derive the displayed presence window from its runtime constant.
- Reorganize the administrator overview into a shared metrics card and responsive activity
  panels. Add a shortcut to account creation and keep the existing Hotmart alerts and live refresh.
- Show the main SellBridge photo on member supplier product cards when available. Photos use the
  supplier's organization catalog and require `catalog:read` on the runtime key. Product selection
  remains available when the photo lookup is unavailable.
- Hide SellBridge suppliers without active, approved products in both member directories. Check
  across product pages, share availability checks briefly to respect the provider quota, and return
  stale supplier links to the directory after a live check.

## 2026-11-25

- Show supplier acceptance and dispatch times and save product selections per member and area.
  Link the SLL supplier lessons and the Loja Pronta product step to the catalog. The handoff
  requires `links:create` on the runtime SellBridge key and generates a one-use link on demand.
  Migration `0089_sellbridge-supplier-selection` is required before serving the new catalog.
- Integrate the SellBridge developer API with SLL and Loja Pronta supplier catalogs. Member
  pages recheck supplier eligibility on each request, hide provider test records, and list only
  active, approved products from public, active, approved suppliers.
- Add administrator-only SellBridge views for key status, suppliers, organizations, connected
  stores, catalog, listings, orders and history, financial summaries, and support tickets.
  Set `SELLBRIDGE_DEV_API_KEY` at runtime. Run `bun scripts/check-sellbridge.ts` to verify scopes,
  expiration, and limits. The current key supports read-only operations.
- Preserve SellBridge list filters and pagination when returning from details. Invalid date
  ranges keep the current organization and show accessible field errors without calling the API.
- Share the SellBridge API cooldown across member and administrator requests in each server
  process so navigation respects `Retry-After` after a rate-limit response.
- Show the live Zé Mauro module title alongside a pending rename and expose the publish action
  in the module and lesson lists. Flag published lessons without a playable video in the admin
  catalog and hide the imported placeholder description once a video is published. Use the
  visible action text in the accessible names of the publication controls.

## 2026-11-23

- Restore the owner-requested shared temporary password only for newly created Hotmart student
  accounts. Migration `0088_new-student-default-password` defaults eligibility to false without
  changing existing credentials. Require a personal password before member access and retain the
  alternative first-password email. Password creation, recovery and staff promotion clear the
  exception; legacy shared credentials remain denied. Production rollout requires a new deployment.
- Upgrade Next.js from 16.4.1 to 16.4.6 to apply the upstream security fixes. The fixes take
  effect when the new application build is deployed.
- Migration `0085_sll-representative-chat` adds authenticated representative conversations backed
  by the OpenAI Responses API. It retains the latest 30 turns per account and representative.
  Native chat requires `OPENAI_API_KEY`.
- Migration `0086_archive-sll-category-test-lesson` archives the SLL category test lesson and
  preserves student completion records. Fresh imports omit the lesson.
- Migration `0087_replace-envio-velox-with-sellbridge` replaces the featured supplier resource
  and preserves an existing SellBridge entry.
- Use the purchased course for course access and sign-in routing, including after password
  recovery, when an account also has an unassigned legacy SLL grant. Preserve explicit course
  assignments and access to both courses when both were purchased.
- Send the Hotmart first-access invitation when a new purchase unlocks an eligible passwordless
  account. Add a direct link in the HTML email and allow 24 hours to create the first password.
  Keep the original one-hour lifetime and message body for invitations already in flight.

## 2026-11-17

- Add an optional supplier catalog and publication pilot scoped to one Escala Shop account and
  one Shopee shop. See `docs/ASSISTENTE-SLL-OPERACAO.md` for setup and rollout verification.
- Show Michael and the updated WhatsApp number in the Zé Mauro course support card.

## 2026-11-16

- Add a direct WhatsApp support link to Zé Mauro's course navigation on desktop and mobile.
  The course-specific number is configured in `src/config/support.ts` and is separate from Pri's
  existing profile contacts.

## 2026-11-13

### Hotmart second account

- Accept two independently encrypted verification tokens on the existing webhook. Add the
  second token in `/admin/hotmart` and leave the primary token field blank to preserve it.
- Register numeric Hotmart products `8954689` (Loja Pronta) and `8954196` (SLL, Pri).
  Authenticated notifications bind the numeric IDs to their provider ucodes. Search the admin
  history by numeric ID and confirm original purchase notifications after activation.

### SLL mentorship

- Add the SLL mentorship page and administrator editor for seven lesson slots, live dates in
  Brasília time, and recording links. Unpublished lessons show a coming-soon state.
- Migration `0083_sll-mentorship` creates the content tables. An active purchase of the exact
  configured mentorship product unlocks the content. Buyers can enter with their purchase email
  even if they have no SLL course purchase.
- Search authenticated Hotmart notices by product name, product ucode or transaction in
  `/admin/hotmart`. Set `HOTMART_MENTORSHIP_PRODUCT_UCODE` to the ucode confirmed for a
  standalone mentorship product, then use the pending purchase recovery action for notices
  already received with complete original data. The configured code must be distinct from any
  existing SLL or Loja Pronta product. An unset ucode keeps student content locked. Refunds
  still update existing purchases while a product is unconfigured, and pending refunds block
  mentorship access until reconciliation. Pending refunds for a conflicting product ID do not
  block approvals, and events that omit the ID preserve the known purchase identity.
- Recheck the initiating administrator session inside mentorship writes and report database
  failures or a live session removed by another administrator.

## 2026-11-12

### Audit fixes

- Bind Shopee brand and listing jobs to their original authorization and recheck access before
  dispatch. Reject old pending jobs without an authorization, preserve read-only reconciliation
  of uncertain writes and allow a fresh preparation for the currently approved brand.
- Recheck banner kit exports against the live session, grant, brand and approval after rendering.
  Bound logo reads, cap queued renders per account and preserve the original approval timestamp.
- Keep Shopee member credentials out of delivery pages and queue reads. Reveal them through
  an audited POST for the current assignee and recheck staff authorization before writes and downloads.
- Bound assisted-delivery template downloads, ZIP expansion and XML traversal. Validate the
  workbook outside the publication lock and recheck selected offers and eligibility before saving.
  Bind operator confirmation and recovery forms to the current assignment.
- Serve profile photos and store logo previews with fresh private URLs and bounded reads.
  Validate stored logo ownership and gallery references. Recheck photo writers' sessions before
  committing and retain new images when the database commit outcome is uncertain. Refresh the
  request's session after changes to a profile photo or display name.
- Include Sharp's installed platform libraries in the standalone server trace.
- Require current Loja Pronta access for video and caption requests, issue fresh private media
  URLs, normalize single byte ranges, and bound caption reads. Publish video and caption changes
  together and serialize slot replacement and selection of displaced files.
- Serialize bundled SLL file publication across startup processes sharing a database. Verify
  the uploaded bytes and bound the time and memory spent reading stored files. Check live
  publication before serving downloads and return a controlled response on storage failure.
- Pin Shopee-related HTTPS downloads to a validated address and its IP family on a fresh socket.
  Close rejected responses immediately instead of continuing to read their bodies.
- Enforce the recovered listing attribute budget across siblings and descendants. Skip empty
  child lists without allocating a new dependency path.
- End staff impersonation when the clock or calculated expiry is invalid.
- Stop rewriting saturated rate-limit counters and bound expired-counter cleanup per process.
- Batch supplier catalog upserts, preserve newer offers and reuse the owned import already loaded
  inside recovered listing transactions.
- Check live entitlements before claiming Hotmart invitations and scope queue cleanup to the
  current send attempt.
- Share one storage health check among concurrent requests and handle missing provider error metadata.
- Retry interrupted historical support retention within the same day and serialize workers across
  replicas. Clear names and keys of deleted attachments, redact expired ticket comments and
  requester links, and revisit records processed by the previous worker. Keep retention from
  blocking the main marketplace and assistant worker loop.
- Apply Brasília midnight exactly to manual purchase dates, reject invalid reference times and
  normalize pagination at the recovered catalog query boundary.
- Count arbitrary historical report labels without looking up inherited object properties.
- Treat partial S3 bulk deletion as a failure and validate prefix boundaries and pagination.
- Validate trusted proxy addresses and normalize IPv6 for authentication rate limiting.
- Report assistant lease renewal failures with the job and attempt identifiers.
- Commit admin-created accounts, credentials and manual grants together before requesting an invitation.
- Lock the account when issuing recovery links. Consume the link, update the credential and revoke
  sessions and other recovery links in one transaction. Invalidate earlier links on password
  changes or administrative email updates.
- Bind email confirmation to the issuing account, store only a token digest and invalidate earlier
  links when the account email changes. Old address-only confirmation links prompt a fresh sign-in.
- Bound support WhatsApp click recording per process and trusted IP, skip speculative requests,
  and record eligible navigations after the redirect. Cache and atomically update contact settings.
- Apply administrative access revocations to the underlying grants even when membership is missing.
  Recheck the account email under lock and reconcile existing Hotmart buyers in one set-based
  statement using the same entitlement predicate as member access.
- Apply manual expert preferences only while a manual SLL grant is active.
- Require fresh authorization for SLL images and downloads, rotate generated image URLs away from
  earlier browser cache entries, and stream covers and banners without buffering the entire object.
- Keep keyboard focus visible in scrollable sidebars, reserve space for outlines and suppress
  the fade in forced-colors mode. Reveal focused links immediately when a sidebar group opens.
- Validate stored presence lesson IDs before querying UUID columns, skip invalid device text, and
  cap heartbeats per account and process. Keep older database timestamps from replacing newer rows.
- Serialize SLL progress per student and track, read stage availability inside the write transaction,
  and preserve JSON authorization errors for students without access to the requested expert.
- Read previous versions of lessons, containers, banners and resources under their publication
  lock before swapping them. Load only history identifiers for the editor and sibling drafts
  for lesson previews. Require a positive safe integer for stored material sizes.
- Serialize learning collection membership and ordering changes, derive the track kind for move
  buttons and apply the new order with one parameterized update. Serialize course highlight toggles.
- Serialize banner and resource ordering with archive and restore, including resource group
  publication. Save newly created resources with their draft lesson links in one transaction.
- Serialize production schema migrations and coordinate catalog imports with administrative writes.
  Batch new tool links, limit starter lesson references to the Pri catalog, and reject ambiguous
  inventory references and out-of-range lesson durations before opening the write transaction.
- Batch lead imports with their activity records and query only the columns used by CSV exports.
- Create accounts for historical sales in a single set-based statement, with deterministic ties.
- Serialize Hotmart deliveries by event ID and preserve purchase identity on retry. Apply delayed
  refunds and chargebacks, and let administrators retry previously ignored terminal events.
- Reject missing or oversized Hotmart tokens before opening a database connection. Keep a
  committed event successful when administrative cache invalidation fails.

### Recovered Shopee connection and publication

- Embed a unique deployment ID in each Next.js production build. A stalled in-app navigation
  restores the previous page and offers a direct link to reload the destination.
- Allow the recovered catalog's native authorization form to follow its redirect to Shopee.
- Read independent marketplace metadata concurrently and cancel the interactive lookup after
  25 seconds. Show progress and retry messages, and log only the failed stage, reason, and timing.
- Serialize recovered listing writes with disconnect and check the exact connection authorization
  before sending each write. A listing with an uncertain result still requires reconciliation.
- Bind each recovered listing review and confirmation to the active Shopee authorization. The
  worker rejects older approvals after reconnecting the same store. Migration
  `0082_shopee-recovered-authorization` blocks pending and preparing rows without that binding.

### Student account recovery

- Let administrators generate an individual temporary password for active student accounts with
  verified email addresses. Issuing it revokes previous credentials, sessions, and reset links.
  The student must create a new password before entering the member area.

### Hotmart first access

- Queue one password-creation email when an approved Hotmart purchase creates a new student account
  and grants access. The existing worker delivers it through Resend with bounded retries.
- Migration `0081_hotmart-first-access-email` adds the pending email table. No earlier purchases are
  backfilled. The rollout requires the existing authentication email configuration and worker.

## 2026-11-11

### Shopee connection lifecycle

- Connection status reads local state. Token refresh remains part of operations that use the API.
- Assistant publication and listing-change requests recheck the exact authorization under the
  same lock used for disconnection. A partially created listing requires reconciliation.
- Recovered products provide a disconnect action before setup is complete. Superseded authorization
  attempts retain their return destination while refusing another token exchange.
- Migration `0080_shopee-connection-scope` preserves existing tokens and keys connections by
  account and application. Each application ID includes the environment. A new authorization ID
  distinguishes reconnecting from refreshing tokens within the same connection.

## 2026-11-10

### Assisted delivery member access

- Replace the `SHOPEE_ASSISTED_SUBACCOUNT` instruction with Shopee's official sub-account flow
  (main account, shop authorization, member with the Merchandiser role). The customer submits
  the member login ID and password with the first approval; review-only resubmissions do not
  ask again.
- Store the password in `assisted_deliveries.member_password` with AES-256-GCM, a key derived
  from `BETTER_AUTH_SECRET` (HKDF info `assisted-delivery-member-v1`) and the user and shop as
  associated data. Migration `0079_assisted-delivery-member-access` adds the two columns.
- `/admin/entregas/[id]` shows the access while the delivery is open and unclaimed or claimed by
  the viewer; completion clears the password and keeps the login ID for the record.
- `SHOPEE_ASSISTED_SUBACCOUNT` is no longer read and can be removed from the runtime.

### Performance and cleanup

- Cache versioned private images (SLL banners, course covers, lesson images) in the browser with
  `private, max-age=31536000, immutable` when the `?v=` storage version matches; a stale or missing
  version keeps the previous short or no-store answer. The profile photo is cached for one day
  only, since it can stay on a shared device after sign-out.
- Add indexes for `store_automation_jobs (user_id, kind, created_at)`,
  `assistant_publication_items (batch_id)` and `assistant_category_experiments (user_id,
created_at)` in migration `0078_performance-indexes`.
- Read store observations once per request and skip the write-only `traffic_report` column.
- Skip presence upserts for the same page within 55 seconds, comparing against the database clock,
  and widen the online window from 90 to 120 seconds so two lost heartbeats are still tolerated.
- Prune sessions and verifications expired for over a week from the assistant worker, hourly.
- Remove the retired ticket system code (about 7,600 lines): pages, actions, queries,
  notifications, desk and admin components and their tests. Redirects, the 410 API routes,
  WhatsApp help, retention and the historical tables stay. Staff roles and student visits move to
  `src/features/staff/`. `src/server/email/send.ts` is removed; account emails keep using
  `src/server/auth/emails.ts`.

## 2026-11-09

### Credential security and assisted delivery recovery

- Retire the shared student credential across Hotmart, historical imports and administrative
  password recovery. New buyers create their first password through email recovery. The production
  migrator selectively revokes existing matching credentials, sessions and reset links.
- Revoke credentials, sessions and old reset links when promoting an account to administrator.
  Require a new password via email. Reject sign-ins overlapping the credential change.
- Let administrators reassign an assisted delivery or obtain renewed approval for unconfirmed
  products after reconciling Shopee. Preserve the approved brand and confirmed listing IDs.
- Upgrade Zod to 4.6.6 for GHSA-mrhx-c7xc-m3w5 and verify the runtime supervisor test on Windows.
- Apply migration `0077_credential-security-and-delivery-review` during a coordinated rollout.
  Production rollout and Seller Centre acceptance are pending.

### Logo generation and banner exports

- Use GPT Image 2.6 Flare for square PNG logos. Confirm access in the production OpenAI project
  before rollout.
- Mark generation as coming soon without an OpenAI key and preserve the student's quota.
- Wrap banner text by rendered glyph width and keep it inside both PNG layouts.
- Run the isolated logo failure and request contract tests in CI.

## 2026-11-08

### Assisted delivery pilot access

- Require a designated Escala Shop account and Brazilian Shopee shop for new assisted requests.
  Validate the account and shop on submission and prefill the configured public shop URL.
  Live rollout and Seller Centre acceptance are pending.

## 2026-11-07

### Assisted Loja Pronta delivery

- Keep brand customization and approval with the customer. Let support claim the delivery,
  download the approved logo and bulk-add workbook, and record active Shopee listing IDs.
- Refresh the selected supplier catalog independently of a Shopee connection. Resume partial
  deliveries with a workbook containing only the unconfirmed products.
- Add migration `0076_assisted-store-deliveries`. Intake is disabled by default pending an
  official workbook and a live-store pilot.

## 2026-11-03

### Support responsibilities

- Assign lessons, ombudsman, refunds, and Reclame Aqui to Dani. Assign access, errors, and
  Envio Velox to Mylena. Add subject links for refunds and Reclame Aqui that open Dani's WhatsApp.
- Preserve existing support URLs and use the configured numbers without a database migration.

### Support contact reassignment

- Route lesson questions to Mylena's existing technical contact and Envio Velox questions to
  Dani's existing ombudsman contact, preserving the four student-facing subjects and legacy URLs.
- Configure one WhatsApp number per current contact. Ignore retired lessons/shipping phone rows
  on reads and submissions; missing current numbers retain the coming-soon state.
- No schema migration or production contact change is required. Production rollout is unverified.

### Next.js security update

- Upgrade Next.js to 16.4.1 to address GHSA-673q-mjm6-r5xr, GHSA-2464-fhr4-w9xw, and
  GHSA-p3m5-59mp-jv5r. The fixes take effect when the new application build is deployed.

## 2026-10-29

### Dated administrative access

- Require a purchase anniversary or an explicit final Brasília calendar date for every new
  administrative grant, including each product selected during account creation.
- Audit the stored deadline, allow corrections to existing manual terms, and enforce expiry
  in membership reads, Hotmart reconciliation, expert selection and profile validity.
- Add migration `0075_manual-access-expiry` and an admin-only paginated review of old undated
  grants. Preserve unknown legacy terms until verified; do not infer purchase dates.
- Ship `reconcile-manual-access.mjs`: preview by default, explicit application updates only
  undated grants backed by dated, active, non-revoked purchases and records an audit event.
  Expired evidence restores the original expired deadline; reruns never renew dated access.
- Stop the legacy store importer from creating undated entitlements from store references.
  Production migration, reconciliation and rollout must be performed separately.

### Purchase ownership and Shopee reconciliation

- Preserve an existing Hotmart purchase owner across platform email changes and reuse of the old
  email address. Later purchase events no longer create or grant access to another account.
- Require a remote `NORMAL` status when reconciling simple listings as well as variations, before
  confirming publication, advancing store setup or starting the observation period.
- Scope unresolved brand-publication guards to the current shop and application in both direct
  queueing and automatic scanning. Preserve uncertain results for previous destinations without
  retrying their writes; the current destination still prevents duplicate unresolved sends.
- Cover email reuse, refunds, live/unlisted/banned reconciliation and destination changes with
  isolated database regression tests. Production rollout and real Shopee writes remain unverified.

## 2026-10-28

### Privacy contact on WhatsApp

- Replace both privacy-policy email links with the configured technical WhatsApp contact and
  a privacy-request message. Update the policy revision date and remove unused email constants.
- Preserve public access and existing privacy rights/response periods. Missing or unavailable
  contact configuration shows a coming-soon state without an email fallback.

### WhatsApp-only profile support

- Remove the profile support email row and email-change fallback. Expiring-access help uses the
  configured technical WhatsApp contact instead of a separate hardcoded number and email fallback.
- Preserve the privacy-policy link and coming-soon states for unconfigured WhatsApp contacts.

### Consolidate support on WhatsApp

- Retire member and public ticket forms, conversations, staff queues, reports and team screens.
  Old page links lead to WhatsApp help; ticket APIs return HTTP 410 and stale actions cannot write.
- Keep subject-specific WhatsApp contacts and administrator contact settings. Remove ticket
  counters, dashboard queries and ticket links from the profile, courses and store journey.
- Stop deadline and auto-close jobs; retain the established historical retention policy.
  No database migration or immediate record deletion is included. Production rollout is unverified.

### CPU and memory resource fixes

- Index support resolutions by ticket and repeat subject, preserving stable timestamp ties,
  rating windows and seven-day returns. Reuse calculated facts within each report render.
- Cache banner PNGs by account, brand fingerprint, revision and variant for five minutes.
  Cap cached output at 8 MiB/64 entries and generation at two active jobs/16 pending keys.
  Every request still checks ownership, current revision and download approval before reuse.
- Skip saturated in-memory rate-limit scans until an existing entry can expire. Weakly held
  expiry metadata does not retain otherwise unused limiter maps.
- Release decoded bitmaps and canvas backing storage on success and all failure paths.
- Local synthetic Node measurements reduced the 10,000-ticket resolution calculation from
  about 2,628 ms to 10 ms and 20,000 saturated limiter checks from about 659 ms to 3 ms.
  These are development-machine measurements, not production latency or capacity guarantees.

### Review fixes and course performance

- Reuse the current transaction for support settings and holiday reads, avoiding nested pool
  acquisition while holding ticket locks.
- Serialize the open-ticket limit and insertion per account, preserving submission idempotency.
- Separate committed support tickets and attachments from public-link delivery failures; retries
  resend the access link without creating another ticket or removing committed files.
- Require matching, present variation stock before activating or reconciling Shopee listings.
- Cache the published Zé Mauro navigation and video availability with the shared content tag;
  load full blocks only for the selected lesson. Access and progress remain private and uncached.
- Refresh private completion state without invalidating shared published course content.
- Always release supplier lock connections and discard connections whose unlock failed.
- Production rollout and real Shopee publication remain unverified by these local changes.

## 2026-10-26

### Escala Shop identity and member access

- Adopted **Escala Shop** as the platform name and
  **https://membros.escalashop.com.br** as the canonical member address.
- Preserved existing accounts, purchases, student progress, storage and the established design.
- Redirected old browser links while preserving their paths and query parameters. Existing
  Hotmart webhook endpoints and Shopee/Bling callback bridges remain supported.
- Preserved security headers on domain redirects and protected authentication/callback links.
- References: [#159](https://github.com/HanielCota/loja-pronta-prime/pull/159),
  [#160](https://github.com/HanielCota/loja-pronta-prime/pull/160).

### Recovered legacy product catalog

- Recovered **27,972 product records** for customer reimport, preserving the **52,964 original
  legacy product records**.
- Added private customer lists with product selection, photos, recovered variation combinations,
  and editable names, descriptions and sale prices.
- Made imports repeatable without duplicates or loss of previously saved edits. Access to
  products and archived images is checked against the current owner and audited source.
- Kept ambiguous, incomplete and protected records outside the importable recovered selection.
  Further source-shop recovery was intentionally stopped at the owner's request.
- Importing saves a draft for review; it does not publish a Shopee listing.
- Reference: [#162](https://github.com/HanielCota/loja-pronta-prime/pull/162).

### Reviewed and confirmed Shopee publication

- Added a separate connection path for recovered products without advancing new-store setup.
- Added review of the destination shop, photos, variations, current seller-entered costs and
  stock, sale prices, packaging, category requirements, barcodes and shipping options.
- Required a separate, explicit confirmation tied to the reviewed snapshot. Reviews expire
  after 15 minutes; changes to the draft, ownership or destination invalidate authorization.
- Added a durable publication queue. Listings are created hidden, their data and variations
  are checked, and activation is requested only after verification. Uncertain listing writes
  are not automatically repeated.
- Restricted this flow to Brazilian shops in normal standing, with the existing Shopee pilot
  eligibility preserved. General release and the first real seller-confirmed listing remain
  pending; no real listing was created during development or verification.
- Verified the deployed routes, healthy worker and preserved recovered catalog. Browser checks
  covered desktop/mobile layouts, both themes, required consent and edit freezing.
- References: [#166](https://github.com/HanielCota/loja-pronta-prime/pull/166),
  [#168](https://github.com/HanielCota/loja-pronta-prime/pull/168).

### Independent Zé Mauro course

- Published a separate course area at `/ze-mauro`, with **14 modules and 57 available videos**,
  lesson navigation and individual progress.
- Kept access and progress separate from Pri's course. The 16 shared videos excluded by the
  owner were not imported into Zé's catalog.
- Marked the eight entries without supplied recordings as coming soon, without playback or
  completion controls.
- Added a read-only administrator preview and a shortcut in expert administration. Previewing
  does not change purchases, grants or student progress.
- Prepared five course screenshots and a ZIP for the owner to share with the course manager.
- References: [#163](https://github.com/HanielCota/loja-pronta-prime/pull/163),
  [#164](https://github.com/HanielCota/loja-pronta-prime/pull/164).

### Banner rendering

- Bundled and registered the production fonts before rendering banner exports, fixing missing
  glyphs and square characters in text and accented letters.
- Verified font availability and rendering on the production server. Affected customers can
  reopen the banner page and download newly rendered files.
- Reference: [#165](https://github.com/HanielCota/loja-pronta-prime/pull/165).

### Hotmart purchase recovery and administration

- Integrated retention of validated original metadata for unresolved purchase events, without
  storing the raw checkout payload or payment details.
- Added administrator warnings, searchable pending events, explicit product/expert configuration
  links and bounded recovery batches for eligible events.
- Preserved identity, expiry, refund and duplicate-event checks. Unknown products do not grant
  access automatically; older events without sufficient original metadata still require a
  resend from Hotmart.
- Deployed the correction to a healthy production version and verified the pending-event panel.
  Final migration verification was still in progress when this entry was updated. Individual
  access cases requiring product identification or missing original notifications were not
  recorded as resolved.
- Reference: [#167](https://github.com/HanielCota/loja-pronta-prime/pull/167).

### Verification notes

- Feature work included type checking, linting, source/database tests and browser checks as
  applicable. Documentation-only changes do not alter application behavior.
- Recovered-publication verification included 618 source tests, a full 121-test database suite,
  and six final focused database scenarios covering publication, connection and shop eligibility.
- Deployment success is not evidence of Shopee approval or of a completed real listing. The
  existing pilot boundary remains in effect until live seller validation is completed.
