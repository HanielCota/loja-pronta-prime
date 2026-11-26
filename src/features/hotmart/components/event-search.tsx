import Link from 'next/link';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';

export function HotmartEventSearch({
  id,
  name,
  label,
  hint,
  query,
  anchor,
  clearHref,
  preserve,
}: {
  id: string;
  name: 'q' | 'historico';
  label: string;
  hint: string;
  query: string;
  anchor: string;
  clearHref: string;
  preserve: Readonly<Record<string, string>>;
}) {
  const hintId = `${id}-hint`;

  return (
    <search aria-label={label}>
      <form
        method="get"
        action={`/admin/hotmart#${anchor}`}
        className="grid items-start gap-3 @min-[35rem]:grid-cols-[minmax(0,1fr)_auto]"
      >
        {Object.entries(preserve).map(([key, value]) =>
          value ? <input key={key} type="hidden" name={key} value={value} /> : null,
        )}
        <div className="flex min-w-0 flex-col gap-2">
          <FloatingLabelInput
            aria-describedby={hintId}
            id={id}
            label={label}
            name={name}
            type="search"
            defaultValue={query}
            maxLength={name === 'q' ? 120 : 200}
          />
          <p id={hintId} className="text-sm text-muted-foreground">
            {hint}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 @min-[35rem]:min-h-14">
          {query ? (
            <Button asChild size="inline" variant="link" className="whitespace-normal">
              <Link href={clearHref}>Limpar busca</Link>
            </Button>
          ) : null}
          <Button
            aria-label={name === 'historico' ? 'Buscar no histórico' : undefined}
            type="submit"
            size="inline"
            variant="soft"
            className="px-5"
          >
            <Search aria-hidden="true" />
            Buscar
          </Button>
        </div>
      </form>
    </search>
  );
}
