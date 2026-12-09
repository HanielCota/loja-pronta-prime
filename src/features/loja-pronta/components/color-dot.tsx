import { cn } from '@/lib/utils';

/**
 * A bolinha de uma cor pronta da conversa (nos modelos de loja do admin). A cor vem da lista da
 * conversa (`config/onboarding.ts`), não de um código solto na tela.
 */
export function ColorDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: color }}
      className={cn(
        'inline-block size-4 shrink-0 rounded-full ring-1 ring-foreground/10 forced-colors:border forced-colors:border-[CanvasText]',
        className,
      )}
    />
  );
}
