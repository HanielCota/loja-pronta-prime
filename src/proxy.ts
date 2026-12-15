import { NextResponse, type NextRequest } from 'next/server';

const LEGACY_HOSTS = new Set(['lojaprontaprime.com', 'www.lojaprontaprime.com']);
const OAUTH_CALLBACKS = new Set(['/api/shopee/callback', '/api/bling/callback']);

export function proxy(request: NextRequest) {
  const host = (request.headers.get('host') ?? request.nextUrl.host)
    .toLowerCase()
    .replace(/:\d+$/, '');
  if (!LEGACY_HOSTS.has(host)) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const authentication = pathname === '/api/auth' || pathname.startsWith('/api/auth/');
  const callback = OAUTH_CALLBACKS.has(pathname);
  const api = pathname === '/api' || pathname.startsWith('/api/');
  // A Hotmart e outros clientes automáticos seguem chamando os endereços que já usam.
  if (api && !authentication && !callback) return NextResponse.next();

  const destination = new URL('https://membros.escalashop.com.br');
  destination.pathname = pathname;
  destination.search = search;
  const response = NextResponse.redirect(destination, authentication || callback ? 307 : 308);
  // Cabeçalhos na própria resposta: o redirecionamento do next.config pode deixá-los de fora.
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

// Arquivos estáticos do build e ícones nunca chegam por outro endereço: a página que os pede já
// passou por aqui. Pular o proxy neles tira um passo de cada arquivo carregado.
export const config = {
  matcher:
    '/((?!_next/static/|_next/image(?:/|$)|(?:favicon\\.ico|icon\\.png|apple-icon\\.png)$).*)',
};
