'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';

/** Botão de envio que vira "...ando" no primeiro toque e não envia duas vezes. */
export function PendingSubmit({
  children,
  pendingText,
}: {
  children: string;
  pendingText: string;
}) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" loading={pending} loadingText={pendingText}>
      {children}
    </Button>
  );
}
