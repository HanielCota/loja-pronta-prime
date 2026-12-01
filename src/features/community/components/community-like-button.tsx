'use client';

import { useFormStatus } from 'react-dom';
import { Heart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * O botão de curtir, dentro do formulário que a página monta com a ação do servidor (assim
 * funciona sem JavaScript). Enquanto envia, já mostra o novo estado, como nas redes sociais.
 */
export function CommunityLikeButton({ liked }: { liked: boolean }) {
  const { pending } = useFormStatus();
  const shown = pending ? !liked : liked;

  return (
    <Button
      type="submit"
      variant="ghost"
      size="inline"
      aria-pressed={shown}
      // Um segundo clique durante o envio desfaria a curtida: ignora até a resposta chegar.
      aria-disabled={pending || undefined}
      onClick={(event) => {
        if (pending) event.preventDefault();
      }}
      className={cn('px-4', shown && 'font-semibold text-link hover:text-link')}
    >
      <Heart aria-hidden="true" className={cn(shown && 'fill-current')} />
      Curtir
    </Button>
  );
}
