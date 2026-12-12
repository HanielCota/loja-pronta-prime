import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Input } from './input';
import { Label } from './label';

type FloatingLabelInputProps = Omit<ComponentProps<'input'>, 'placeholder'> & {
  id: string;
  label: string;
  /** Ação dentro do campo, à direita (ex.: mostrar senha). */
  endSlot?: ReactNode;
  /** Algo fixo dentro do campo, à esquerda (ex.: o +55 do telefone), com 5rem de largura. */
  startSlot?: ReactNode;
};

/**
 * Campo com rótulo dentro, que sobe e diminui ao focar ou preencher (estilo Apple ID).
 * O rótulo continua sendo um <label> de verdade; só o movimento usa transform.
 */
function FloatingLabelInput({
  id,
  label,
  endSlot,
  startSlot,
  className,
  ...props
}: FloatingLabelInputProps) {
  return (
    <div className="relative">
      <Input
        id={id}
        // Placeholder vazio: é ele que diz ao CSS se o campo está preenchido.
        placeholder=" "
        className={cn(
          'peer pt-6 pb-2',
          endSlot ? 'pr-14' : undefined,
          startSlot ? 'pl-[5.75rem]' : undefined,
          className,
        )}
        {...props}
      />
      <Label
        htmlFor={id}
        className={cn(
          'pointer-events-none absolute top-4.5 origin-top-left truncate text-body leading-5 font-normal text-muted-foreground',
          startSlot ? 'left-[5.75rem]' : 'left-4',
          // Limite à direita: com zoom alto, um rótulo longo não passa por baixo da ação do campo.
          endSlot ? 'right-14' : 'right-4',
          'transition-transform duration-200 ease-fluid motion-reduce:transition-none',
          // Rótulo flutuando: ao focar, quando preenchido e quando o navegador preenche sozinho.
          'peer-focus:-translate-y-3.5 peer-focus:scale-95',
          'peer-[:not(:placeholder-shown)]:-translate-y-3.5 peer-[:not(:placeholder-shown)]:scale-95',
          'peer-autofill:-translate-y-3.5 peer-autofill:scale-95',
          'peer-aria-invalid:text-destructive',
        )}
      >
        {label}
      </Label>
      {startSlot ? (
        <div className="pointer-events-none absolute inset-y-0 left-0 flex w-20 items-center justify-center border-r border-border">
          {startSlot}
        </div>
      ) : null}
      {endSlot ? <div className="absolute top-1.5 right-1.5">{endSlot}</div> : null}
    </div>
  );
}

export { FloatingLabelInput };
