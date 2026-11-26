'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';

export function SelectionSubmit({
  children,
  continuing = false,
}: {
  children: string;
  continuing?: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      loading={pending}
      loadingText={continuing ? 'Abrindo o SellBridge…' : 'Salvando…'}
    >
      {children}
    </Button>
  );
}
