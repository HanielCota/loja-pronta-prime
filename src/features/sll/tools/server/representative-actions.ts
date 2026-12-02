'use server';

import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { env } from '@/config/env';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { consumeAttempts } from '@/server/auth/rate-limit';
import {
  MAX_REPRESENTATIVE_IMAGE_BYTES,
  MAX_REPRESENTATIVE_MESSAGE_LENGTH,
  representativeInstructions,
  type RepresentativeChatState,
} from '../representative-chat';
import {
  answerRepresentativeTurn,
  normalizeRepresentativeImage,
  saveRepresentativeTurn,
} from './representative-chat';

export async function sendRepresentativeMessage(
  representative: string,
  _previous: RepresentativeChatState,
  form: FormData,
): Promise<RepresentativeChatState> {
  return runAsStudent('sendRepresentativeMessage', async () => {
    const { session } = await requireSllResourceAccess();
    const userId = session.user.id;

    if (!Object.hasOwn(representativeInstructions, representative)) {
      notFound();
    }

    const resources = await getSllPublishedResources();
    if (!resources.some((resource) => resource.slug === representative && resource.destination)) {
      notFound();
    }

    const requestId = z.uuid().safeParse(form.get('requestId'));
    const value = form.get('message');
    const message =
      typeof value === 'string' ? value.trim().slice(0, MAX_REPRESENTATIVE_MESSAGE_LENGTH + 1) : '';
    const selected = form.get('image');
    const file = selected instanceof File && selected.size ? selected : null;
    const retry = {
      requestId: crypto.randomUUID(),
      message: message.slice(0, MAX_REPRESENTATIVE_MESSAGE_LENGTH),
    };
    if (
      !requestId.success ||
      message.length > MAX_REPRESENTATIVE_MESSAGE_LENGTH ||
      (!message && !file)
    ) {
      return { ...retry, error: 'Escreva uma mensagem de até 2.000 caracteres ou envie um print.' };
    }

    if (!env.OPENAI_API_KEY) {
      return { ...retry, error: 'A conversa está indisponível agora. Tente de novo mais tarde.' };
    }

    if (file && file.size > MAX_REPRESENTATIVE_IMAGE_BYTES) {
      return { ...retry, error: 'Escolha uma imagem de até 5 MB.' };
    }

    const limited = await consumeAttempts([
      ['representativePerUser', userId],
      ['representativePerUserPerDay', userId],
    ]);
    if (limited) {
      return {
        ...retry,
        error:
          limited === 'representativePerUser'
            ? 'Espere um minuto para enviar outra mensagem.'
            : 'Você atingiu o limite diário de mensagens. Tente de novo amanhã.',
      };
    }

    const image = file ? await normalizeRepresentativeImage(file) : null;
    if (file && !image) {
      return { ...retry, error: 'Não consegui abrir a imagem. Envie um arquivo PNG, JPG ou WebP.' };
    }

    const saved = await saveRepresentativeTurn({
      id: requestId.data,
      userId,
      representative,
      message,
      image,
    });
    if (saved === 'pending') {
      return {
        ...retry,
        error: 'Uma mensagem ainda está sendo respondida. Aguarde e tente de novo.',
      };
    }

    const answered =
      saved === 'ready' ||
      (saved === 'inserted' &&
        (await answerRepresentativeTurn(
          userId,
          representative,
          requestId.data,
          representativeInstructions[representative]!,
        )));
    const path = `/sll/recursos/assistentes/${representative}`;
    revalidatePath(path);
    if (answered) {
      redirect(`${path}#representative-latest-answer`);
    }

    redirect(`${path}?resultado=sem-resposta#representative-conversation`);
  });
}
