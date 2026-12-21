/**
 * A política de conteúdo do site, montada uma vez no `next.config.ts`. Tudo começa fechado
 * (`default-src 'self'`) e cada tipo de recurso abre só o que a plataforma usa de verdade:
 * - script: o inline segue liberado porque o Next e o script do tema usam scripts inline (nonce
 *   exigiria renderizar toda página sob demanda). Em dev, o React usa eval;
 * - estilo: o Next e os componentes escrevem `style` inline;
 * - imagem: as fotos dos produtos dos fornecedores vêm de servidores da SellBridge e dos próprios
 *   fornecedores, sem lista fixa, sempre por https. `blob:` e `data:` são as prévias de upload;
 * - vídeo e áudio: os arquivos passam pelas rotas do próprio site; `blob:` grava a voz no chat;
 * - iframe: só o player da Panda (`PANDA_PLAYER_ORIGIN`), o único vídeo embutido;
 * - formulário: o próprio site, mais os destinos de cada tela (Shopee, Bling, SellBridge).
 */
export function contentSecurityPolicy(options: {
  production: boolean;
  frameOrigins: readonly string[];
  formActionOrigins?: readonly string[];
}): string {
  const { production, frameOrigins, formActionOrigins = [] } = options;
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${production ? '' : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    // Em dev, o recarregamento automático do Next conversa por websocket.
    `connect-src 'self'${production ? '' : ' ws: wss:'}`,
    `frame-src ${frameOrigins.length ? frameOrigins.join(' ') : "'none'"}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    ["form-action 'self'", ...formActionOrigins].join(' '),
  ];
  return directives.join('; ');
}
