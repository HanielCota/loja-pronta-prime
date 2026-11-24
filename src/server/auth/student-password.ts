/** Só contas novas marcadas no servidor podem usar esta senha, até criar a própria. */
export const DEFAULT_STUDENT_PASSWORD = 'loja1234';

/** A mesma senha continua bloqueada nas contas antigas e como senha pessoal. */
export const RETIRED_STUDENT_PASSWORD = DEFAULT_STUDENT_PASSWORD;

export function isRetiredStudentPassword(password: string) {
  return password.normalize('NFKC') === RETIRED_STUDENT_PASSWORD;
}
