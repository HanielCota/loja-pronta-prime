import type { Instrumentation } from 'next';

/**
 * O Next chama isto a cada erro não tratado no servidor (página, rota da API, Server Action,
 * proxy). O erro vai pro registro que o admin vê em `/admin/erros`.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // O registro usa o banco (Node): no runtime edge, o erro fica só no log da hospedagem.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { recordRequestError } = await import('@/features/errors/server/record');
  await recordRequestError(error, request, context);
};
