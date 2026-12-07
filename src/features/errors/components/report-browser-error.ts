'use client';

import { useEffect } from 'react';
import { reportBrowserError } from '../server/actions';

/** O mesmo erro não vai duas vezes (o modo estrito do React roda o efeito em dobro). */
const reported = new WeakSet<Error>();

/**
 * Manda pro registro do admin o erro que quebrou a tela no navegador. Com `digest`, o erro veio
 * do servidor e já foi registrado lá: não repete.
 */
export function useReportBrowserError(error: Error & { digest?: string }) {
  useEffect(() => {
    if (error.digest || reported.has(error)) return;
    reported.add(error);
    reportBrowserError({
      name: error.name,
      message: error.message,
      stack: error.stack,
      path: window.location.pathname,
    }).catch(() => {
      // Sem conexão, o registro fica pra próxima: a tela de erro continua funcionando.
    });
  }, [error]);
}
