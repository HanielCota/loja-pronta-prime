import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { mediaNotFound, streamLearningMedia } from '@/features/sll/server/media-response';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { TOOL_MATERIALS, TOOL_MATERIALS_RESOURCE_SLUG } from '@/features/sll/tools/catalog';
import { isSafeContentDestination } from '@/lib/urls';
import { storage } from '@/server/storage';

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
  const stored = await storage()
    .stream(material.storageKey, undefined, request.signal)
    .catch((error: unknown) => {
      console.error('[sll] Could not open tool material.', {
        material: material.slug,
        errorKind: error instanceof Error ? error.name : typeof error,
      });
      return null;
    });
  if (!stored) {
    return new Response('Este material não está disponível. Tente novamente mais tarde.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  return streamLearningMedia(stored, material.contentType, material.fileName);
}
