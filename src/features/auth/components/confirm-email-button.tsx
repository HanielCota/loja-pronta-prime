'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';

export function ConfirmEmailButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" loading={pending} loadingText="Confirmando…">
      Confirmar meu email
    </Button>
  );
}
