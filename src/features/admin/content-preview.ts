import { readBlockData } from '@/lib/learning-block-data';
import { storageKeyVersion } from '@/lib/storage-version';
import { toSafeWebUrl } from '@/lib/urls';

export type ContentPreviewKind = 'text' | 'video' | 'link' | 'file' | 'image';

/** Entrega à tela de leitura só os campos que ela precisa mostrar, sem chaves internas do arquivo. */
export function contentPreviewData(
  kind: ContentPreviewKind,
  data: unknown,
): Record<string, string> {
  const block = readBlockData(kind, data);
  if (!block) return {};

  const fields = {
    text: ['text'],
    video: ['provider', 'videoId', 'note'],
    link: ['url', 'label', 'note'],
    file: ['fileName', 'contentType', 'attachedTo'],
    image: ['alt'],
  } satisfies Record<ContentPreviewKind, string[]>;

  const values: Record<string, unknown> = block;
  const preview: Record<string, string> = {};

  for (const field of fields[kind]) {
    const value = values[field];
    if (typeof value !== 'string') continue;
    if (field === 'url') {
      const safeUrl = toSafeWebUrl(value);
      if (safeUrl) preview.url = safeUrl;
      continue;
    }
    preview[field] = value;
  }
  // Só o nome final do arquivo, nunca a chave inteira: muda a URL quando a imagem é trocada.
  if (kind === 'image' && typeof values.storageKey === 'string')
    preview.version = storageKeyVersion(values.storageKey);

  return preview;
}
