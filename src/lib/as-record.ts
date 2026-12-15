/**
 * Lê um valor vindo do banco (JSON) como objeto de campos soltos. Qualquer coisa que não seja
 * objeto vira `{}`, para quem lê poder pedir um campo sem testar o tipo antes.
 */
export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
