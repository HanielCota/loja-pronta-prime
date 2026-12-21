import { describe, expect, test } from 'bun:test';
import {
  accountRequestDecision,
  allowedAuthorizationUrl,
  STORE_AUTHORIZATION_ORIGINS,
  drawTemplate,
  journeyStep,
  keepPendingCpf,
  ownerConfirmedFromAnswer,
  progressSummary,
  setupClaimAllowed,
  shopeeFailureMessage,
  type JourneyState,
} from './journey';

const ready: JourneyState = {
  account: 'created',
  ownerConfirmed: false,
  termsAcceptedAt: new Date('2026-12-10T07:10:00Z'),
  publishAuthorizedAt: new Date('2026-12-10T07:10:00Z'),
  connectionStatus: null,
  setupStatus: null,
};

describe('journeyStep', () => {
  test('conta que já existia no SellBridge pede para a aluna entrar uma vez antes de tudo', () => {
    const fresh = { ...ready, termsAcceptedAt: null, publishAuthorizedAt: null };

    for (const account of ['linked_by_email', 'linked_by_cpf'] as const) {
      expect(journeyStep({ ...fresh, account })).toBe('confirm_owner');
      expect(journeyStep({ ...ready, account })).toBe('confirm_owner');
    }
  });

  test('depois de confirmar, a conta ligada segue o caminho normal', () => {
    expect(journeyStep({ ...ready, account: 'linked_by_email', ownerConfirmed: true })).toBe(
      'shopee',
    );
  });

  test('aluna nova não vê o passo de confirmar a conta', () => {
    expect(journeyStep({ ...ready, account: 'created', ownerConfirmed: false })).toBe('shopee');
  });

  test('blocks everything when the account went to support', () => {
    expect(journeyStep({ ...ready, account: 'needs_support' })).toBe('needs_support');
  });

  test('waits while the account is not answered yet', () => {
    expect(journeyStep({ ...ready, account: 'pending' })).toBe('preparing');
    expect(journeyStep({ ...ready, account: null })).toBe('preparing');
  });

  test('asks for terms, then goes straight to the Shopee connection (no store type to pick)', () => {
    expect(journeyStep({ ...ready, publishAuthorizedAt: null })).toBe('terms');
    expect(journeyStep(ready)).toBe('shopee');
    expect(journeyStep({ ...ready, connectionStatus: 'failed' })).toBe('shopee');
  });

  test('follows the setup to the end', () => {
    expect(journeyStep({ ...ready, connectionStatus: 'connected' })).toBe('building');
    expect(journeyStep({ ...ready, setupStatus: 'running' })).toBe('building');
    expect(journeyStep({ ...ready, setupStatus: 'completed' })).toBe('live');
    expect(journeyStep({ ...ready, setupStatus: 'failed' })).toBe('failed');
  });
});

describe('progressSummary', () => {
  test('counts published products and leaves skipped ones out of the total', () => {
    const summary = progressSummary([
      { productId: 'a', title: 'Copo', status: 'published', code: null },
      { productId: 'b', title: 'Prato', status: 'queued', code: null },
      { productId: 'c', title: 'Garfo', status: 'skipped', code: 'no_stock' },
      { productId: 'd', title: 'Faca', status: 'failed', code: 'image_rejected' },
    ]);

    expect(summary.headline).toBe('Montando sua loja: 1 de 3 produtos publicados');
    expect(summary.lines.map((line) => line.text)).toEqual([
      'Publicado',
      'Publicando...',
      'Sem estoque no fornecedor',
      'A Shopee não aceitou a foto',
    ]);
  });

  test('uses the singular for one product', () => {
    const summary = progressSummary([
      { productId: 'a', title: 'Copo', status: 'queued', code: null },
    ]);

    expect(summary.headline).toBe('Montando sua loja: 0 de 1 produto publicado');
  });
});

describe('drawTemplate', () => {
  const templates = [
    { id: 't1', niche: 'Casa', productCount: 5 },
    { id: 't2', niche: 'Casa', productCount: 3 },
    { id: 't3', niche: 'Pet', productCount: 5 },
    { id: 't4', niche: 'Pet', productCount: 0 },
  ];

  test('draws among every template with products when she never picked a niche', () => {
    expect(drawTemplate(templates, null, () => 2)).toBe('t3');
    expect(drawTemplate(templates, null, (count) => count - 1)).toBe('t3');
  });

  test('keeps the niche picked back when that screen existed', () => {
    expect(drawTemplate(templates, 'Casa', () => 1)).toBe('t2');
    expect(drawTemplate(templates, 'Pet', () => 0)).toBe('t3');
  });

  test('falls back to any template with products when the niche became empty', () => {
    expect(drawTemplate(templates, 'Moda', (count) => count - 1)).toBe('t3');
  });

  test('returns null when no template has products', () => {
    expect(drawTemplate([{ id: 'x', niche: 'Casa', productCount: 0 }], 'Casa', () => 0)).toBeNull();
  });

  test('throws when the random source answers out of range', () => {
    expect(() => drawTemplate(templates, 'Casa', () => 2)).toThrow(RangeError);
  });
});

describe('shopeeFailureMessage', () => {
  test('explains a refusal and falls back for unknown reasons', () => {
    expect(shopeeFailureMessage('denied')).toContain('Recusar');
    expect(shopeeFailureMessage('weird')).toContain('tentar de novo');
    expect(shopeeFailureMessage(null)).toContain('tentar de novo');
  });

  test('tells the student to finish the Shopee seller registration', () => {
    expect(shopeeFailureMessage('seller_registration')).toContain('cadastro de vendedor');
  });

  test('tells the student that a banned shop cannot be linked', () => {
    expect(shopeeFailureMessage('shop_banned')).toContain('bloqueada pela Shopee');
  });
});

describe('compra reembolsada ou revogada', () => {
  test('conta pendente sem acesso à Loja Pronta é pausada e não vai ao SellBridge', () => {
    expect(accountRequestDecision({ outcome: 'pending', hasLojaProntaAccess: false })).toBe(
      'pause',
    );
  });

  test('conta pendente com acesso ativo é enviada', () => {
    expect(accountRequestDecision({ outcome: 'pending', hasLojaProntaAccess: true })).toBe('send');
  });

  test('conta já resolvida não é enviada de novo', () => {
    expect(accountRequestDecision({ outcome: 'created', hasLojaProntaAccess: true })).toBe('skip');
  });

  test('loja ligada sem acesso à Loja Pronta não pede a montagem', () => {
    const connected = {
      connectionStatus: 'connected',
      setupStatus: null,
    } as const;

    expect(setupClaimAllowed({ ...connected, hasLojaProntaAccess: false })).toBe(false);
    expect(setupClaimAllowed({ ...connected, hasLojaProntaAccess: true })).toBe(true);
  });

  test('montagem em andamento, pronta ou que falhou não é pedida de novo', () => {
    for (const setupStatus of ['running', 'completed', 'failed'] as const) {
      expect(
        setupClaimAllowed({
          hasLojaProntaAccess: true,
          connectionStatus: 'connected',
          setupStatus,
        }),
      ).toBe(false);
    }
  });
});

describe('ownerConfirmedFromAnswer', () => {
  test('conta nova nasce confirmada e conta ligada espera a dona', () => {
    expect(ownerConfirmedFromAnswer('created')).toBe(true);
    expect(ownerConfirmedFromAnswer('linked_by_email')).toBe(false);
    expect(ownerConfirmedFromAnswer('linked_by_cpf')).toBe(false);
  });

  test('vale o que o SellBridge responde quando o campo vem', () => {
    expect(ownerConfirmedFromAnswer('linked_by_email', true)).toBe(true);
    expect(ownerConfirmedFromAnswer('created', false)).toBe(false);
  });
});

test('a autorização aceita somente as origens do formulário da loja', () => {
  for (const origin of STORE_AUTHORIZATION_ORIGINS) {
    expect(allowedAuthorizationUrl(origin + '/auth?state=test')).toBe(true);
  }
  for (const url of [
    'https://example.invalid/auth',
    'https://open.shopee.com.example.invalid',
    'https://user@open.shopee.com',
    'http://open.shopee.com',
    '/auth',
  ]) {
    expect(allowedAuthorizationUrl(url)).toBe(false);
  }
});

describe('keepPendingCpf', () => {
  test('falha passageira guarda o CPF; recusas definitivas repetidas o apagam', () => {
    expect(keepPendingCpf({ attempt: 9, retryable: true })).toBe(true);
    expect(keepPendingCpf({ attempt: 1, retryable: false })).toBe(true);
    expect(keepPendingCpf({ attempt: 2, retryable: false })).toBe(true);
    expect(keepPendingCpf({ attempt: 3, retryable: false })).toBe(false);
    expect(keepPendingCpf({ attempt: 4, retryable: false })).toBe(false);
  });
});
