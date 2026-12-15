import { z } from 'zod';

/**
 * Leitura tipada do campo `data` dos materiais da aula (`learning_content_blocks.data` e os
 * blocos dos rascunhos). O banco guarda JSON solto: um bloco antigo ou editado à mão pode ter um
 * campo faltando ou com outro tipo. Por isso cada campo é opcional e, se vier com o tipo errado,
 * vira `undefined` em vez de derrubar a leitura do bloco inteiro. Quem chama continua decidindo
 * quais campos são obrigatórios, como antes.
 */
const text = z.string().optional().catch(undefined);
const number = z.number().optional().catch(undefined);

const blockSchemas = {
  text: z.object({ text }),
  video: z.object({ provider: text, videoId: text, note: text }),
  link: z.object({ url: text, label: text, note: text, provider: text }),
  file: z.object({
    storageKey: text,
    fileName: text,
    contentType: text,
    size: number,
    attachedTo: text,
  }),
  image: z.object({ storageKey: text, alt: text, contentType: text, size: number }),
};

export type LearningBlockKind = keyof typeof blockSchemas;

export type LearningBlockData = {
  [K in LearningBlockKind]: { kind: K } & z.infer<(typeof blockSchemas)[K]>;
}[LearningBlockKind];

function isBlockKind(kind: string): kind is LearningBlockKind {
  return Object.hasOwn(blockSchemas, kind);
}

/**
 * Lê os campos conhecidos do bloco conforme o tipo dele. Devolve `null` quando o tipo é
 * desconhecido ou quando `data` não é um objeto (o jsonb NOT NULL ainda aceita o JSON `null`).
 * Uma lista conta como objeto sem campos, como acontecia com o acesso direto aos campos.
 */
export function readBlockData(kind: string, data: unknown): LearningBlockData | null {
  if (!isBlockKind(kind) || typeof data !== 'object' || data === null) return null;
  const parsed = blockSchemas[kind].safeParse(Array.isArray(data) ? {} : data);
  // Com todos os campos opcionais e tolerantes, só um objeto estranho (ex.: com getter que lança)
  // falharia aqui; nesse caso o bloco é lido como vazio.
  return { kind, ...(parsed.success ? parsed.data : {}) } as LearningBlockData;
}
