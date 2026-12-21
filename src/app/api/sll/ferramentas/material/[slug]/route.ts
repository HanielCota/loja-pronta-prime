import { and, eq, isNull } from 'drizzle-orm';
import {
  confirmLearningMedia,
  mediaNotFound,
  mediaUnavailable,
  openLearningMedia,
  streamLearningMedia,
} from '@/features/sll/server/media-response';
import { readMediaPermissions } from '@/features/sll/server/media-access';
import {
  readLiveSllResourceAccess,
  requireSllResourceAccess,
} from '@/features/sll/server/resource-access';
import { TOOL_MATERIALS, TOOL_MATERIALS_RESOURCE_SLUG } from '@/features/sll/tools/catalog';
import { isSafeContentDestination } from '@/lib/urls';
import { db } from '@/server/db';
import { learningResources } from '@/server/db/schema';

/**
 * Lê direto do banco, sem o cache da lista de recursos: o arquivo só sai enquanto a página de
 * materiais estiver publicada agora, inclusive se ela for arquivada durante a abertura.
 */
async function toolMaterialsPublished() {
  const [resource] = await db
    .select({ destination: learningResources.destination })
    .from(learningResources)
    .where(
      and(
        eq(learningResources.slug, TOOL_MATERIALS_RESOURCE_SLUG),
        eq(learningResources.status, 'published'),
        isNull(learningResources.archivedAt),
      ),
    )
    .limit(1);
  return Boolean(resource?.destination && isSafeContentDestination(resource.destination));
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { session } = await requireSllResourceAccess('/sll/recursos/materiais');
  const viewer = { userId: session.user.id, sessionId: session.session.id };
  const material = TOOL_MATERIALS.find((item) => item.slug === slug);
  if (!material || !(await toolMaterialsPublished())) {
    return mediaNotFound();
  }

  // Se a aluna cancelar o download, o pedido ao bucket também para.
  const result = await openLearningMedia(
    material.storageKey,
    request.signal,
    'tool',
    material.slug,
  );
  if ('response' in result) {
    return result.response;
  }

  const { stored } = result;
  if (!stored) {
    return mediaUnavailable();
  }

  // A abertura do arquivo pode demorar: confere de novo (sessão, acesso ao SLL e página publicada)
  // no banco antes de mandar o primeiro byte, como no material das aulas.
  const allowed = async () =>
    Boolean(await readMediaPermissions(viewer)) &&
    (await readLiveSllResourceAccess(viewer.userId)) &&
    (await toolMaterialsPublished());
  if (!(await confirmLearningMedia(stored, allowed))) {
    return mediaNotFound();
  }

  return streamLearningMedia(stored, material.contentType, request.signal, material.fileName);
}
