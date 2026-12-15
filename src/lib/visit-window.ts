/** A student impersonation visit lasts one hour from server-side session creation. */
export const VISIT_MINUTES = 60;

/**
 * Keep the plugin session alive briefly after the visit expires so staff can restore their own
 * session from the return-to-panel action.
 */
const VISIT_GRACE_MINUTES = 5;

export const VISIT_SESSION_SECONDS = (VISIT_MINUTES + VISIT_GRACE_MINUTES) * 60;

export const VISIT_OVER_MESSAGE = 'O acesso à conta da aluna terminou. Volte ao painel.';

/** Full-page destination when staff return from a visit. */
export const STAFF_HOME = '/admin/chamados';

/** Redirect destination for expired visits. */
export const VISIT_OVER_PATH = '/visita-encerrada';

export function visitEndsAt(startedAt: Date): Date {
  return new Date(startedAt.getTime() + VISIT_MINUTES * 60 * 1000);
}

/** Invalid timestamps end the visit, as does reaching its deadline. */
export function isVisitOver(startedAt: Date, now: Date = new Date()): boolean {
  return !(now.getTime() < visitEndsAt(startedAt).getTime());
}
