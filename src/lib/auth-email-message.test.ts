import { describe, expect, test } from 'bun:test';
import {
  FIRST_PASSWORD_LINK_TTL_HOURS,
  RESET_LINK_TTL_HOURS,
  VERIFICATION_LINK_TTL_HOURS,
} from '@/config/auth';
import { authEmailMessage } from './auth-email-message';

const url =
  'https://app.example.invalid/api/auth/reset-password/token?callbackURL=%2Fredefinir-senha';

describe('emails de acesso', () => {
  test('a first-access invitation explains the approval and the link expiry', () => {
    const email = authEmailMessage('first-password', url);
    expect(email.subject).toContain('primeira senha');
    expect(email.text).toContain('Sua compra foi aprovada');
    expect(email.text).toContain('Criar minha senha');
    expect(email.text).toContain(url);
    expect(email.text).toContain(`vale por ${FIRST_PASSWORD_LINK_TTL_HOURS} horas`);
    expect(email.text).toContain('peça outro na tela de entrada');
    expect(email.html).toContain(`href="${url}"`);
    expect(email.html).toContain('>Criar minha senha</a>');
  });

  test('a queued legacy invitation preserves the original email body', () => {
    const email = authEmailMessage('first-password', url, true);
    expect(email.text).toBe(
      [
        'Escala Shop',
        'Sua compra foi aprovada. Crie sua senha para entrar no Escala Shop com o email da compra.',
        `Criar minha senha:\n${url}`,
        'Este link vale por 1 hora. Só pode ser usado uma vez.',
        'Se o link vencer, peça outro na tela de entrada. Se você não fez essa compra, pode ignorar este email.',
      ].join('\n\n'),
    );
    expect(email.html).toBeUndefined();
  });

  test('recuperação também orienta quem está criando a primeira senha', () => {
    const email = authEmailMessage('password-reset', url);
    expect(email.subject).toContain('senha');
    expect(email.text).toContain('primeira senha');
    expect(email.text).toContain(`vale por ${RESET_LINK_TTL_HOURS} hora`);
    expect(email.text).toContain(url);
    expect(email.text).toContain('Só pode ser usado uma vez');
    expect(email.text).toContain('Se você não pediu');
  });

  test('verification preserves the complete link and its stated lifetime', () => {
    const verificationUrl =
      'https://app.example.invalid/api/auth/verify-email?token=abc&next=%2Finicio';
    const email = authEmailMessage('verification', verificationUrl);
    expect(email.subject).toContain('Confirme seu email');
    expect(email.text).toContain(verificationUrl);
    expect(email.text).toContain(`vale por ${VERIFICATION_LINK_TTL_HOURS} horas`);
    expect(email.text).toContain('toque em “Confirmar meu email”');
  });
});
