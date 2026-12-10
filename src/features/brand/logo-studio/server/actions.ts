'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { redirect } from 'next/navigation';
import { env } from '@/config/env';
import { AiUnavailableError } from '@/server/ai/errors';
import { errorMetadata } from '@/lib/error-metadata';
import { requireBrandAction } from '../../server/brand';
import { saveBrand } from '../../server/brand-store';
import { brandStepPath } from '../../steps';
import {
  GENERATION_COMING_SOON,
  MAX_GENERATIONS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS,
  type LogoBrief,
  type LogoStudio,
} from '../model';
import { autoPicks, briefFromPicks, studioSuggestions } from '../picks';
import type { StudioView } from '../view';
import { drawLogo, logoImageKey, normalizeUploadedLogo, storeLogoImage } from './logo-images';
import { view } from './load';
import {
  addLogo,
  getLogoStudio,
  releaseGeneration,
  releaseUpload,
  reserveGeneration,
  reserveUpload,
  saveLogoPicks,
} from './studio-store';

/**
 * O estúdio do logo: criar o logo sozinha (ou um ajuste dele), mandar o próprio
 * logo e escolher um. Cada action confere o acesso, reserva o que custa, chama quem desenha,
 * guarda (os logos sempre acrescentando, nunca regravando) e devolve a tela pronta.
 */

export type StudioResult = {
  studio: StudioView;
  error?: string;
  /** Escolheu o logo: a tela vai pra cá (sem redirect na action, que a tela leria como erro). */
  next?: string;
};

async function studioContext() {
  const access = await requireBrandAction({ logo: true });
  // O logo vem depois do nome (a página já leva pra lá; aqui, por quem chama a action direto).
  if (!access.brand.name) redirect(brandStepPath('nome'));
  return { ...access, storeName: access.brand.name };
}

/**
 * Desenha um logo com `brief` (dentro do limite de criações) e guarda no fim da lista.
 */
async function draw(
  userId: string,
  storeName: string,
  studio: LogoStudio,
  brief: LogoBrief,
): Promise<StudioResult> {
  if (!env.OPENAI_API_KEY) {
    return { studio: view(studio), error: GENERATION_COMING_SOON };
  }
  if (!(await reserveGeneration(userId, MAX_GENERATIONS))) {
    return {
      studio: view(studio),
      error: `Você já criou ${MAX_GENERATIONS} logos. Escolha um deles pra seguir.`,
    };
  }
  let png: Uint8Array;
  try {
    png = await drawLogo(brief, storeName);
  } catch (error) {
    // A criação só volta pra ela quando com certeza nada foi pago. Num tempo esgotado a OpenAI
    // pode ter cobrado a imagem: devolver ali deixava gerar imagens pagas sem limite.
    const billed = error instanceof AiUnavailableError && error.mayHaveBilled;
    if (!billed) await releaseGeneration(userId);
    if (!(error instanceof AiUnavailableError)) throw error;
    console.error('[logo] Could not generate an image.', {
      ...errorMetadata(error.cause ?? error),
      mayHaveBilled: billed,
    });
    return {
      studio: view(await getLogoStudio(userId)),
      error: billed
        ? 'Não consegui criar o logo agora. Esta tentativa contou como uma criação. Tente de novo daqui a pouco.'
        : 'Não consegui criar o logo agora. Tente de novo daqui a pouco.',
    };
  }
  // Daqui pra frente a imagem já foi paga: uma falha ao guardar não devolve a criação.
  // Devolve o saldo real e explica a falha do serviço, sem culpar a internet da aluna.
  try {
    const key = await storeLogoImage(userId, png);
    return { studio: view(await addLogo(userId, { key, brief })) };
  } catch (error) {
    console.error('[logo-save] Could not store the generated image.', errorMetadata(error));
    return {
      studio: view(await getLogoStudio(userId)),
      error:
        'O logo foi desenhado, mas não consegui salvar agora. Esta tentativa contou como uma criação. Tente de novo daqui a pouco.',
    };
  }
}

/**
 * Cria o logo sozinha, sem perguntar nada: as escolhas saem do que ela contou na conversa (cor,
 * estilo, o que vende, o que quer passar) e a IA desenha. A tela chama ao abrir o passo.
 */
export async function createLogo(): Promise<StudioResult> {
  return runAsStudent('createLogo', async () => {
    const { userId, storeName, answers } = await studioContext();
    const current = await getLogoStudio(userId);
    const picks = autoPicks(current.picks, studioSuggestions(answers));
    const brief = briefFromPicks(picks, answers);
    if (!brief) {
      return {
        studio: view(current),
        error: 'Não consegui preparar o seu logo agora. Tente de novo daqui a pouco.',
      };
    }
    const studio = await saveLogoPicks(userId, picks);
    return draw(userId, storeName, studio, brief);
  });
}

/**
 * "Já tenho um logo": ela manda a imagem dela, que entra na lista pra ela escolher, como um logo
 * criado (sem gastar criação).
 */
export async function uploadLogo(form: FormData): Promise<StudioResult> {
  return runAsStudent('uploadLogo', async () => {
    const { userId } = await studioContext();
    const studio = await getLogoStudio(userId);
    const file = form.get('logo');
    if (!(file instanceof File) || file.size === 0) {
      return { studio: view(studio), error: 'Escolha a imagem do seu logo.' };
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return { studio: view(studio), error: 'Essa imagem é grande demais. Tente outra.' };
    }
    // A vaga vem antes de abrir a imagem: abrir até 40 megapixels custa CPU, e quem já usou todas
    // as vagas podia mandar imagens sem parar só pra serem abertas e recusadas.
    if (!(await reserveUpload(userId, MAX_UPLOADS))) {
      return {
        studio: view(studio),
        error: 'Você já mandou muitas imagens. Escolha uma das que estão aqui.',
      };
    }
    const png = await normalizeUploadedLogo(new Uint8Array(await file.arrayBuffer()));
    if (!png) {
      await releaseUpload(userId);
      return {
        studio: view(studio),
        error: 'Não consegui abrir essa imagem. Mande uma foto ou imagem (PNG ou JPG).',
      };
    }
    let key: string;
    try {
      key = await storeLogoImage(userId, png);
    } catch (error) {
      // A vaga só é consumida quando a imagem chega ao bucket. Registra apenas metadados seguros.
      try {
        await releaseUpload(userId);
      } catch (releaseError) {
        console.error(
          '[logo-upload] Could not release the reserved upload.',
          errorMetadata(releaseError),
        );
      }
      console.error('[logo-upload] Could not store the uploaded image.', errorMetadata(error));
      return {
        studio: view(await getLogoStudio(userId)),
        error: 'Não consegui salvar essa imagem agora. Tente de novo daqui a pouco.',
      };
    }
    return { studio: view(await addLogo(userId, { key, uploaded: true })) };
  });
}

/** A chave de um logo dela pelo id (id inválido: `null`). */
function keyOf(userId: string, imageId: string): string | null {
  try {
    return logoImageKey(userId, imageId);
  } catch {
    return null;
  }
}

/** Escolhe um logo do estúdio: vira o logo da loja e ela segue (ou volta pra revisão). */
export async function chooseLogo(imageId: string, editing: boolean): Promise<StudioResult> {
  return runAsStudent('chooseLogo', async () => {
    const { userId, revising, logoOnly } = await studioContext();
    const studio = await getLogoStudio(userId);
    const key = keyOf(userId, imageId);
    // Só um logo que está no estúdio dela (nada de chave inventada).
    if (!key || !studio.logos.some((logo) => logo.key === key)) {
      return { studio: view(studio), error: 'Esse logo não está mais aqui. Escolha outro.' };
    }
    await saveBrand(userId, { logoImage: key });
    const next = logoOnly
      ? '/loja-pronta'
      : brandStepPath(editing || revising ? 'revisao' : 'descricao');
    return { studio: view(studio), next };
  });
}
