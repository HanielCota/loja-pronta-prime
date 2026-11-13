import { DatabaseError, Pool } from 'pg';
import { applyProductionMigrations } from './apply-production-migrations';
import pandaCatalog from '../data/sll/panda-videos.json';
import { importInitialSllContent } from '../src/features/sll/server/import-initial-content';
import { importZeCourse } from '../src/features/ze-mauro/server/import-course';
import { importMentorshipContent } from '../src/features/sll/server/import-mentorship';
import { importSllTools } from '../src/features/sll/tools/server/import-tools';
import { publishToolMaterials } from '../src/features/sll/tools/server/publish-materials';
import { ensureInitialAssistantPlaybooks } from '../src/features/assistant/server/initial-playbooks';
import { db } from '../src/server/db';
import { revokeRetiredPasswords } from '../src/server/auth/revoke-retired-passwords';

let step = 'configuration';
async function applyMigrations(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is required.');
  }

  const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 10_000 });
  try {
    step = 'schema migrations';
    await applyProductionMigrations(url, './drizzle');
    console.info('Database migrations applied.');
    step = 'retired credential cleanup';
    const { revoked } = await revokeRetiredPasswords(db, true);
    console.info(`Retired credentials revoked: ${revoked}.`);
    // Install the catalog shipped with this release.
    step = 'Pri catalog import';
    const imported = await importInitialSllContent(pool);
    step = 'Zé Mauro catalog import';
    const ze = await importZeCourse(pool);
    console.log(
      `Zé Mauro course imported: ${ze.tracks} tracks, ${ze.lessons} lessons, ${ze.videos} videos, ${ze.pending} pending.`,
    );
    const mentorship = await importMentorshipContent(pool);
    console.log(
      `Mentorship content: ${mentorship.applied ? 'applied' : 'already applied'}, ${mentorship.lessons} lessons, ${mentorship.recordings} recordings.`,
    );
    console.log(
      `SLL content imported: ${imported.tracks} tracks, ${imported.lessons} lessons, ${imported.videos} videos and ${imported.resources} resources.`,
    );
    step = 'tool materials storage';
    await publishToolMaterials(pool);
    step = 'tool links import';
    const tools = await importSllTools(pool);
    step = 'assistant playbook import';
    await ensureInitialAssistantPlaybooks();
    console.info('Initial assistant playbooks are available.');
    console.log(
      `SLL tools: ${tools.applied ? 'release applied' : 'release already applied'}, ${tools.resources} resources and ${tools.links} links. Storage materials verified.`,
    );
    // Report only the number of linked lessons.
    step = 'catalog verification';
    const videoIds = pandaCatalog.sections.flatMap((section) =>
      section.groups.flatMap((group) => group.lessons.map((lesson) => lesson.videoId)),
    );
    const videos = await pool.query<{ lessons: number }>(
      `SELECT count(DISTINCT lesson.id)::integer AS lessons
       FROM learning_content_blocks AS block
       JOIN learning_lessons AS lesson ON lesson.id = block.lesson_id
       JOIN learning_modules AS module ON module.id = lesson.module_id
       JOIN learning_stages AS stage ON stage.id = module.stage_id
       JOIN learning_tracks AS track ON track.id = stage.track_id
       WHERE block.kind = 'video' AND block.data->>'provider' = 'pandavideo'
         AND block.data->>'videoId' = ANY($1::text[])
         AND lesson.archived_at IS NULL AND module.archived_at IS NULL
         AND stage.archived_at IS NULL AND track.archived_at IS NULL`,
      [videoIds],
    );
    console.info(`Panda videos linked to ${videos.rows[0]?.lessons ?? 0} existing SLL lessons.`);
  } finally {
    await Promise.all([pool.end(), db.$client.end()]);
  }
}

// A failure prevents the supervisor from starting the web server and worker.
applyMigrations().catch((error: unknown) => {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  console.error('[migration] Production initialization failed.', {
    step,
    errorKind: error instanceof Error ? error.name : typeof error,
    databaseCode: cause instanceof DatabaseError ? cause.code : undefined,
  });
  process.exitCode = 1;
});
