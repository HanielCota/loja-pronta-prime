# Independent Zé Mauro course

The October 26, 2026 request establishes a separate course area inside the existing platform,
using the current SLL visual shell. Buying Zé's offer does not grant access to Pri's course.
The owner explicitly excluded the 16 shared welcome and store-setup videos in the final block
of the supplied lesson list. Only the recordings in the Zé Mauro block are imported.

## Catalog

The inventory in `data/ze-mauro/course.json` contains 14 modules, 65 lesson entries and 57
distinct Panda videos. The source's module numbering, advanced modules and bonuses are
preserved. Separate recordings with repeated titles remain separate lessons. The repeated
module-4 video link is imported only once.

Eight entries have no supplied video: the grouped cover-photo lessons, listing photos two
through four, chat broadcast, Shopee updates, affiliate updates and cash-flow explanation.
They appear as coming soon, without playable links or completion controls, and are excluded
from the progress total. Video durations are left empty because the source does not provide them.

On December 1, 2026 the owner added two more courses from the same course document, as new
stages of Zé's course with the same access: **Curso TikTok Shop** (`tiktok-shop`, 5 modules,
18 lessons, 11 videos) and **Curso Mercado Livre** (`mercado-livre`, 1 module, 6 lessons, all
with video). Seven TikTok lessons have no video yet and appear as coming soon. The first TikTok
lesson carries four support links as `link` blocks. Module titles are prefixed with the course
name because the side menu lists modules without their stage. In total the inventory now has
89 lessons, 74 distinct videos and 15 pending entries.

The member area is `/ze-mauro`; lessons use `/ze-mauro/aula/<lesson-id>`. Navigation,
completion and completion reversal work without JavaScript. Progress belongs to each account
and each lesson; Zé's course uses its own lesson IDs. The course offers the first available
unfinished lesson when resuming.

## Access

The existing `sll` commercial entitlement is retained. Its immutable purchase expert and
current eligibility determine which course areas may be opened. `learning_tracks.expert`
defaults existing tracks to `pri`; the imported course is owned by `ze`.

- Zé-only accounts enter `/ze-mauro` and cannot open Pri's pages, actions or materials. The
  exception is the Shopee store connection (`/sll/minhas-lojas/conectar` and its actions): it
  accepts either SLL expert, is linked from the Zé course menu as "Minha loja na Shopee" and is
  drawn inside the Zé course frame for Zé-only accounts (December 7, 2026).
- Pri-only accounts cannot open Zé's course or complete its lessons.
- Accounts entitled to both experts may open both areas, with separate progress.
- Explicit manual course assignments remain available alongside active purchases. An unassigned
  manual SLL grant defaults to Pri only when no other source identifies the course.
- Expired or revoked underlying entitlements do not become valid through a remembered preference.
- Active administrators can open the course and its lessons through a read-only preview,
  even without a Zé student entitlement. The preview neither reads nor writes lesson progress
  and never changes the account's purchases or grants. Student action guards remain enforced.

Checks run on the server, including direct action calls and material/cover downloads. Pri's
published catalog excludes Zé's tracks. Shared caches contain no account progress or access
decisions. No fallback imports Pri's videos into the Zé catalog.

## Administration and deployment

Edit the existing course in the normal content editor. Changes saved on a published module or
lesson are drafts. Use **Publicar alterações** in the module or lesson list to make those edits
visible to students. The module list shows the title students still see while a rename is pending.
A published lesson marked **Vídeo em breve** still needs a valid Panda block in its published
version. Once the block is published, the lesson becomes playable and enters the available-lesson
progress total unless explicitly made optional in the editor. The expert administration screen maps real Hotmart
offer codes to the corresponding expert and supports manual expert assignments. Its legacy
video replacement controls now apply only to Pri's content; edit Zé's videos in his own course.
The expert administration screen links directly to the administrator preview at `/ze-mauro`.

Migration `0069_course-expert-isolation.sql` adds and validates track ownership. The normal
production migration command imports the course before starting the server. Importing uses
a transaction and an advisory lock. It creates an absent course and, on an existing course, adds
only stages whose slug the course has never had (archived stages count, so an archived stage is
not restored). Existing stages, administrator edits and student progress are preserved. It never
copies local account IDs.

## Mentorship (`/sll/mentoria`)

The mentorship page is separate from the course and keeps its own access (mentorship purchase).
The member catalog and admin editor use the original six numbered slots, beginning with
**Aula 1 – Introdução**. The former welcome slot is excluded from the lesson catalog.
Lessons 1–6, their materials and the recordings of the 11/11, 18/11 and 25/11 live sessions come
from `data/mentorship/content.json` and are delivered once by `importMentorshipContent` during the
production migration (`learning_content_imports` key `mentorship-ze-doc-2026-12-01`). Only lesson
slots without video and materials are filled, and a removed recording is never restored. Old
recordings have no known time, so they are stored at 12:00 Brasília and the page shows the date
only. The "Grupo de Suporte" entry in the source said "CRIAR GRUPO" and was left out until a real
link exists. Administrators edit everything afterwards at `/admin/mentoria`.

For Hotmart review, run the maintenance command in the published application container:

```sh
cd /app/build/runtime
node create-mentorship-review-account.mjs review@example.com
```

Use a new email controlled by the platform. Send the credentials and the public mentorship URL
privately. The command prints the generated password once. The account expires after 14 days and
opens the mentorship lessons and recordings. SLL, the Zé Mauro course, Loja Pronta, administration,
and the separate Resources area still require their ordinary permissions. To end access early,
block the review account from the admin account page.

```bash
bun --env-file=.env.local scripts/import-ze-mauro.ts --check
bun --env-file=.env.local scripts/import-ze-mauro.ts
```

The check command rolls back its transaction. The local development database has been migrated
and seeded. Production publication is a separate deployment step.

## Verification

Unit tests cover inventory validation and unavailable players. Integration tests cover import
rollback/idempotency, manual assignments, access in both directions, private completion and
cross-course material downloads. Browser tests cover desktop/mobile layouts in light/dark
themes, accessibility, direct links, completion without JavaScript and unavailable lessons.
The browser checks load the supplied Panda player and verify playback of the first recording
through its play control. They do not establish playback availability for all 57 external recordings.
Test-only cache/IP headers are disabled for the external player to avoid artificial CORS failures.
