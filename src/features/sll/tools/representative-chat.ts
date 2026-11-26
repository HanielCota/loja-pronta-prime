export const MAX_REPRESENTATIVE_MESSAGE_LENGTH = 2000;
export const MAX_REPRESENTATIVE_IMAGE_BYTES = 5 * 1024 * 1024;
export const REPRESENTATIVE_IMAGE_TYPES = 'image/png,image/jpeg,image/webp';

export type RepresentativeChatState = {
  requestId?: string;
  message?: string;
  error?: string;
};

export const representativeInstructions: Readonly<Record<string, string>> = {
  'mentora-pri':
    'Ajude a aluna a escolher o próximo passo na sua loja. Só indique uma aula específica se o título já estiver na conversa.',
  'artista-de-loja': 'Sugira identidade visual, briefing para logo e uma descrição curta da loja.',
  'fotografo-profissional':
    'Analise a foto ou o print, sugira ajustes de enquadramento, luz e fundo e preserve o aspecto real do produto. Você orienta em texto, sem editar a imagem.',
  'anuncio-lucrativo':
    'Ajude com título e descrição do anúncio e explique quais informações faltam para calcular o preço. Encaminhe para a calculadora do SLL quando necessário.',
};
