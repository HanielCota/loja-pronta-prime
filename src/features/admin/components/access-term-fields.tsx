import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Label } from '@/components/ui/label';
import { SelectMenu as Select } from '@/components/ui/select-menu';
import { cn } from '@/lib/utils';

/** Uses native form fields so validation and submission also work without JavaScript. */
export function AccessTermFields({
  suffix = '',
  mode,
  date,
  spread = false,
}: {
  suffix?: string;
  mode?: string | undefined;
  date?: string | undefined;
  spread?: boolean;
}) {
  const id = `access-term${suffix}`;
  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          'grid min-w-0 items-end gap-3',
          spread && '@min-[29rem]:grid-cols-2 @min-[29rem]:gap-4',
        )}
      >
        <div className="flex min-w-0 flex-col gap-3">
          <Label htmlFor={id}>Prazo do acesso</Label>
          <Select defaultValue={mode ?? 'purchase'} id={id} name={`termMode${suffix}`}>
            <option value="purchase">
              {spread ? '1 ano desde a compra' : 'Um ano a partir da compra original'}
            </option>
            <option value="until">
              {spread ? 'Data de vencimento' : 'Definir uma data de vencimento'}
            </option>
          </Select>
        </div>
        <FloatingLabelInput
          id={`${id}-date`}
          name={`termDate${suffix}`}
          label={spread ? 'Data' : 'Data da compra ou do vencimento'}
          type="date"
          defaultValue={date}
          aria-describedby={`${id}-hint`}
        />
      </div>
      <p className="text-sm text-muted-foreground" id={`${id}-hint`}>
        {spread
          ? 'Informe a data da compra comprovada ou o último dia de acesso. O prazo termina às 23h59, no horário de Brasília.'
          : 'Na primeira opção, informe a data da compra comprovada. Na segunda, informe o último dia de acesso. O prazo termina às 23h59, no horário de Brasília. Liberar agora não reinicia o ano da compra.'}
      </p>
    </div>
  );
}
