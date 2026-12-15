import { describe, expect, test } from 'bun:test';
import { STORE_PHASES } from '@/config/store-phases';
import { automaticStoreChooserCard, storeChooserCard } from './store-card';

describe('storeChooserCard', () => {
  test('a stopped logo points to support instead of promising automatic creation', () => {
    expect(storeChooserCard(2, { logoExhausted: true })).toMatchObject({
      status: { href: '/perfil#suporte' },
      inPreparation: false,
      waitsOnStudent: true,
    });
  });
  test('fase 1: depende dela, com a etapa, o nome e o que acontece', () => {
    const card = storeChooserCard(1);
    expect(card.waitsOnStudent).toBe(true);
    expect(card.status).toEqual({
      caption: 'Etapa 1 de 3',
      label: 'Conte sobre você e sua loja',
      detail: STORE_PHASES[0]?.detail,
      cta: 'Começar a conversa',
      href: '/loja-pronta/conversa',
    });
  });

  test('conta na Shopee depende dela; a marca sai sozinha e as fases fechadas, não', () => {
    expect(storeChooserCard(2).waitsOnStudent).toBe(false);
    expect(storeChooserCard(2).status.secondaryAction).toEqual({
      href: '/loja-pronta/conversa',
      label: 'Voltar à etapa 1: Conte sobre você e sua loja',
    });
    expect(storeChooserCard(3).waitsOnStudent).toBe(true);
    expect(storeChooserCard(3).status.secondaryAction).toBeUndefined();
    expect(storeChooserCard(4).waitsOnStudent).toBe(false);
    expect(storeChooserCard(5).status.caption).toBe('Etapa 3 de 3');
    expect(storeChooserCard(5).status.href).toBe('/loja-pronta/produtos');
  });

  test('a marca é criada sozinha: nada espera por ela na etapa da marca', () => {
    const card = storeChooserCard(2, { conversation: 'enviada' });
    expect(card.waitsOnStudent).toBe(false);
    expect(card.status.label).toBe('Sua marca está sendo criada');
    expect(card.status.href).toBeUndefined();
  });

  test('links to the available step and falls back to the store while the connection is closed', () => {
    expect(storeChooserCard(1, { conversation: 'em-andamento' }).status.cta).toBe(
      'Continuar a conversa',
    );
    expect(storeChooserCard(3).status.href).toBe('/loja-pronta/shopee');
    expect(storeChooserCard(4)).toMatchObject({
      status: { cta: 'Ver minha loja' },
      inPreparation: true,
    });
    expect(storeChooserCard(4, { connectionOpen: true }).status.href).toBe(
      '/loja-pronta/shopee/conectar',
    );
    expect(storeChooserCard(4, { deliveryStatus: 'available' }).status.href).toBe(
      '/loja-pronta/entrega',
    );
  });
});

describe('automaticStoreChooserCard', () => {
  test('aponta para /minha-loja e segue o passo de lá', () => {
    expect(automaticStoreChooserCard('shopee')).toMatchObject({
      status: { label: 'Ligue sua conta da Shopee', href: '/minha-loja' },
      waitsOnStudent: true,
      inPreparation: false,
    });
    expect(automaticStoreChooserCard('building')).toMatchObject({
      waitsOnStudent: false,
      inPreparation: true,
    });
  });

  test('não fala de “em breve” nem de contato do suporte', () => {
    for (const step of [
      'preparing',
      'needs_support',
      'confirm_owner',
      'terms',
      'shopee',
      'building',
      'live',
      'failed',
    ] as const) {
      const { status } = automaticStoreChooserCard(step);
      expect(`${status.label} ${status.detail}`).not.toMatch(/em breve|vai falar com você/);
    }
  });
});
