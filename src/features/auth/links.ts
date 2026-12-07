import { EMAIL_CONFIRMED_REASON } from './login-reason';

type AuthPath = '/entrar' | '/recuperar-senha' | '/primeiro-acesso';

/**
 * Monta o link entre as telas de acesso mantendo o destino pós-login.
 * O email nunca vai na URL (ver remembered-email.ts).
 */
export function authHref(path: AuthPath, next?: string): string {
  return next ? `${path}?${new URLSearchParams({ next })}` : path;
}

/** Volta pro login com o resultado da confirmação e o destino pedido. */
export function emailVerificationResultHref(confirmed: boolean, next?: string): string {
  const params = new URLSearchParams(
    confirmed ? { motivo: EMAIL_CONFIRMED_REASON } : { error: 'INVALID_TOKEN' },
  );
  if (next) {
    params.set('next', next);
  }

  return `/entrar?${params}`;
}
