import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  AUTOMATIC_STORE_PATH,
  STORE_AUTHORIZATION_ORIGINS,
} from './src/features/automatic-store/journey';
import type { NextConfig } from 'next';
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from 'next/constants';
import {
  LOJA_PRONTA_SUPPLIERS_PATH,
  SELLBRIDGE_ENTRY_ORIGINS,
  SLL_SUPPLIERS_PATH,
} from './src/features/sellbridge/catalog-links';

// Só scripts do próprio site: um <script src> injetado de outro domínio não roda. O inline segue
// liberado porque o Next e o script do tema usam scripts inline (nonce exigiria renderizar toda
// página sob demanda). O vídeo da Panda é um iframe e não depende disto. Em dev, o React usa eval.
const scriptPolicy = `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'production' ? '' : " 'unsafe-eval'"}`;
const contentPolicy = `frame-ancestors 'none'; object-src 'none'; base-uri 'self'; ${scriptPolicy}`;

const nextConfig: NextConfig = {
  // A imagem leva só os arquivos usados pelo servidor, sem as ferramentas de desenvolvimento.
  output: 'standalone',
  // Sharp loads its platform libraries at runtime, beyond the traced JavaScript imports.
  outputFileTracingIncludes: {
    '/*': ['./node_modules/@img/sharp-*/lib/**/*', './node_modules/@img/sharp-libvips-*/**/*'],
  },
  reactStrictMode: true,
  // Sem o cabeçalho "X-Powered-By: Next.js" (não conta pra ninguém com o que o site é feito).
  poweredByHeader: false,
  agentRules: false,

  // Em dev o Next registra as URLs das requisições e os argumentos das Server Actions no terminal;
  // desligado pra nunca expor tokens dos links, email ou senha digitados no login.
  logging: {
    incomingRequests: false,
    serverFunctions: false,
  },

  experimental: {
    agentUpgrade: 'security',
    // No CI, cada suíte do Playwright sobe um `next dev` novo em cima do cache em disco da suíte
    // anterior, e o Turbopack às vezes quebrava com "task is missing in memory or persistent
    // storage" ou "failed to initiate panic". Sem o cache em disco, cada servidor começa limpo.
    // Na máquina de quem desenvolve o cache continua ligado (o primeiro carregamento é mais rápido).
    turbopackFileSystemCacheForDev: process.env.CI !== 'true',
    serverActions: {
      // O logo já aceita até 5 MB; reserva mais 1 MB pro formulário que leva a imagem.
      bodySizeLimit: '6mb',
    },
  },

  images: {
    // 100: qualidade máxima pro mascote (a arte é pequena na tela; o padrão 75 borra os detalhes).
    qualities: [75, 100],
  },

  async redirects() {
    return [
      // A tela da etapa da aluna se chamava /journey; links salvos continuam funcionando.
      {
        source: '/admin/contas/:id/journey',
        destination: '/admin/contas/:id/etapa',
        permanent: true,
      },
    ];
  },

  async rewrites() {
    return {
      // Antes dos arquivos: a página inicial já existe para as alunas no domínio principal.
      beforeFiles: [
        {
          source: '/',
          has: [{ type: 'host', value: 'leads\\.lojaprontaprime\\.com' }],
          destination: '/leads',
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Ninguém embute as telas em outro site (protege o login contra clickjacking).
          {
            key: 'Content-Security-Policy',
            value: `${contentPolicy}; form-action 'self'`,
          },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // O microfone só pra este site (falar em vez de escrever, no chat do logo).
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
          // Depois da primeira visita, o navegador só abre o site por https (os navegadores
          // ignoram esse cabeçalho em http, então o dev local não muda).
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        ],
      },
      // Place route-specific rules last because Next overrides headers from Route Handlers.
      // Keep authorization codes and email tokens out of the destination's Referer header.
      ...[
        '/api/shopee/callback',
        '/api/bling/callback',
        '/api/auth/verify-email',
        '/api/auth/reset-password/:token',
      ].map((source) => ({
        source,
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      })),
      ...['/confirmar-email', '/redefinir-senha'].map((source) => ({
        source,
        headers: [
          // Keep the token out of the Referer and retain Origin for native Server Action posts.
          { key: 'Referrer-Policy', value: 'strict-origin' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      })),
      {
        source: '/api/auth/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
      {
        source: '/admin/entregas/:id',
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      },
      // Native form submissions follow the 303 to Shopee when JavaScript is unavailable.
      ...[
        '/loja-pronta/shopee/conectar',
        '/loja-pronta/produtos/recovered/connect',
        '/sll/minhas-lojas/conectar',
      ].map((source) => ({
        source,
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `${contentPolicy}; form-action 'self' https://open.shopee.com https://open.sandbox.test-stable.shopee.com`,
          },
        ],
      })),
      {
        source: AUTOMATIC_STORE_PATH,
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `${contentPolicy}; form-action 'self' ${STORE_AUTHORIZATION_ORIGINS.join(' ')}`,
          },
        ],
      },
      // Allow the 303 from a native selection form to the partner's one-time URL.
      ...[LOJA_PRONTA_SUPPLIERS_PATH, SLL_SUPPLIERS_PATH].map((source) => ({
        source,
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `${contentPolicy}; form-action 'self' ${SELLBRIDGE_ENTRY_ORIGINS.join(' ')}`,
          },
        ],
      })),
      {
        source: '/admin/bling',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `${contentPolicy}; form-action 'self' https://www.bling.com.br`,
          },
        ],
      },
    ];
  },
};

export default function configForPhase(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) {
    const deploymentId = process.env.NEXT_DEPLOYMENT_ID || randomUUID();
    return { ...nextConfig, deploymentId, generateBuildId: async () => deploymentId };
  }

  // The standalone server embeds the build config. `next start` reads the same ID from disk.
  if (phase === PHASE_PRODUCTION_SERVER && existsSync('.next/BUILD_ID')) {
    return { ...nextConfig, deploymentId: readFileSync('.next/BUILD_ID', 'utf8').trim() };
  }

  return nextConfig;
}
