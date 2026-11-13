import { getSllPublishedResources } from '@/features/sll/server/catalog';
import {
  mediaNotFound,
  mediaUnavailable,
  openLearningMedia,
  streamLearningMedia,
} from '@/features/sll/server/media-response';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { TOOL_MATERIALS, TOOL_MATERIALS_RESOURCE_SLUG } from '@/features/sll/tools/catalog';
import { isSafeContentDestination } from '@/lib/urls';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireSllResourceAccess('/sll/recursos/materiais');
  const material = TOOL_MATERIALS.find((item) => item.slug === slug);
  if (!material) {
    return mediaNotFound();
  }

  const resources = await getSllPublishedResources();
  if (
    !resources.some(
      (resource) =>
        resource.slug === TOOL_MATERIALS_RESOURCE_SLUG &&
        resource.destination &&
        isSafeContentDestination(resource.destination),
    )
  ) {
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

  return streamLearningMedia(stored, material.contentType, request.signal, material.fileName);
}
