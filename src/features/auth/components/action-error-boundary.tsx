'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ActionErrorBoundary } from '@/components/ui/action-error-boundary';

/**
 * Em volta das telas de acesso (layout): se o envio falhar, a tela volta com o aviso e o email
 * digitado é restaurado (ver submitWithoutReset). Recomeça a cada página: o aviso de uma tela
 * não pode aparecer na seguinte.
 */
export function AuthErrorRecovery({ children }: { children: ReactNode }) {
  return (
    <ActionErrorBoundary key={usePathname()} scope="acesso">
      {children}
    </ActionErrorBoundary>
  );
}
