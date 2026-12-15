import {
  FIRST_PASSWORD_LINK_TTL_HOURS,
  RESET_LINK_TTL_HOURS,
  VERIFICATION_LINK_TTL_HOURS,
} from '@/config/auth';

export type AuthEmailKind = 'first-password' | 'password-reset' | 'verification';

/** O mesmo prazo usado pelo servidor aparece no email, para não prometer um link mais longo. */
export function authEmailMessage(kind: AuthEmailKind, url: string, legacyInvitation = false) {
  if (kind === 'first-password') {
    const hours = legacyInvitation ? RESET_LINK_TTL_HOURS : FIRST_PASSWORD_LINK_TTL_HOURS;
    const intro =
      'Sua compra foi aprovada. Crie sua senha para entrar no Escala Shop com o email da compra.';
    const expiration = `Este link vale por ${hours} ${hours === 1 ? 'hora' : 'horas'}. Só pode ser usado uma vez.`;
    const help =
      'Se o link vencer, peça outro na tela de entrada. Se você não fez essa compra, pode ignorar este email.';
    // Diz o que vem depois da senha: quem comprou não sabe o que vai encontrar ao entrar.
    const next =
      'Depois de criar a senha, você entra direto na sua área. Toque no produto que comprou: a tela mostra o primeiro passo.';
    const href = url.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    return {
      subject: 'Crie sua primeira senha — Escala Shop',
      text: [
        'Escala Shop',
        intro,
        `Criar minha senha:\n${url}`,
        ...(legacyInvitation ? [] : [next]),
        expiration,
        help,
      ].join('\n\n'),
      ...(legacyInvitation
        ? {}
        : {
            html: [
              '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Crie sua primeira senha</title></head><body>',
              '<h1>Crie sua primeira senha</h1>',
              `<p>${intro}</p>`,
              `<p><a href="${href}" style="display:inline-block;padding:12px 16px;font-size:16px;line-height:20px;font-weight:bold">Criar minha senha</a></p>`,
              `<p>${next}</p>`,
              `<p>${expiration}</p>`,
              `<p>${help}</p>`,
              '</body></html>',
            ].join('\n'),
          }),
    };
  }

  const reset = kind === 'password-reset';
  const hours = reset ? RESET_LINK_TTL_HOURS : VERIFICATION_LINK_TTL_HOURS;
  const action = reset ? 'Criar ou trocar minha senha' : 'Confirmar meu email';

  return {
    subject: reset ? 'Crie ou troque sua senha — Escala Shop' : 'Confirme seu email — Escala Shop',
    text: [
      'Escala Shop',
      reset
        ? 'Abra o link abaixo para criar sua primeira senha ou trocar a senha atual.'
        : 'Abra o link abaixo e toque em “Confirmar meu email” para acessar sua conta.',
      `${action}:\n${url}`,
      `Este link vale por ${hours} ${hours === 1 ? 'hora' : 'horas'}. Só pode ser usado uma vez.`,
      'Se você não pediu este email, pode ignorar. Sua senha continua igual.',
    ].join('\n\n'),
  };
}
