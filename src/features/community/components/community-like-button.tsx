'use client';

import { useFormStatus } from 'react-dom';
import { Heart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { countLabel } from '../model';

/**
 * O botão de curtir, dentro do formulário que a página monta com a ação do servidor (assim
 * funciona sem JavaScript). Enquanto envia, já mostra o novo estado, como nas redes sociais.
 */
export function CommunityLikeButton({ liked, count }: { liked: boolean; count: number }) {
  const { pending } = useFormStatus();
  const shown = pending ? !liked : liked;
  // Enquanto envia, a contagem acompanha o coração, como o resto do botão.
  const total = Math.max(0, count + (shown === liked ? 0 : shown ? 1 : -1));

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
      {total ? (
        <span className="tabular-nums">
          <span aria-hidden="true">{total.toLocaleString('pt-BR')}</span>
          <span className="sr-only">, {countLabel(total, 'curtida', 'curtidas')}</span>
        </span>
      ) : null}
    </Button>
  );
}
