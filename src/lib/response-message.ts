import { asRecord } from './as-record';

/**
 * O texto `message` de uma resposta JSON da própria API. A resposta chega como `unknown`: se o
 * corpo não for objeto ou o campo não for texto, quem chama usa a própria mensagem padrão.
 */
export function responseMessage(body: unknown): string | undefined {
  const { message } = asRecord(body);
  return typeof message === 'string' ? message : undefined;
}
