import Link from 'next/link';
import { ChevronDown, Search, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import { cn } from '@/lib/utils';
import {
  interestLabels,
  LEAD_PRODUCTS,
  LEAD_STAGES,
  stageLabels,
  type LeadFilters as LeadFilterValues,
} from '../model';
type FilterOptions = {
  owners: readonly { id: string; name: string }[];
  sources: readonly { source: string }[];
};
const field = 'flex min-w-0 flex-col gap-2';
const summary =
  'flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-2xl px-3 py-2 text-sm font-semibold text-link outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden';

export function LeadFilters({
  filters,
  options,
  clearHref,
}: {
  filters: LeadFilterValues;
  options: FilterOptions;
  clearHref: string;
}) {
  const count = [filters.stage, filters.product, filters.source, filters.owner, filters.due].filter(
    Boolean,
  ).length;
  const canClear = count > 0 || filters.q.length > 0;

  return (
    <search aria-label="Buscar contatos">
      <form action="/leads#lead-list" className="flex flex-col gap-3">
        {filters.archived ? <input type="hidden" name="arquivados" value="sim" /> : null}
        <div className="flex flex-col gap-2">
          <FloatingLabelInput
            aria-describedby="lead-search-hint"
            id="lead-search"
            label="Buscar contatos"
            name="q"
            type="search"
            defaultValue={filters.q}
            maxLength={120}
          />
          <p id="lead-search-hint" className="text-sm text-muted-foreground">
            Por nome, email, WhatsApp ou etiqueta.
          </p>
        </div>
        <div
          className={cn(
            'grid items-start gap-2',
            canClear
              ? '@min-[33rem]:grid-cols-[minmax(0,1fr)_auto] @min-[33rem]:has-[details[open]]:grid-cols-1'
              : 'grid-cols-[minmax(0,1fr)_auto] has-[details[open]]:grid-cols-1',
          )}
        >
          <details
            className="group min-w-0 rounded-2xl border border-border open:bg-muted"
            open={count > 0}
          >
            <summary className={summary}>
              <SlidersHorizontal aria-hidden="true" className="size-5 shrink-0" />
              <span>Filtros{count > 0 ? ` (${count})` : ''}</span>
              <ChevronDown
                aria-hidden="true"
                className="ms-auto size-5 shrink-0 group-open:rotate-180"
              />
            </summary>
            <div className="flex flex-col gap-3 px-3 pt-1 pb-3">
              <div className="grid gap-3 @min-[33rem]:grid-cols-2 @min-[57rem]:grid-cols-4">
                <div className={field}>
                  <Label htmlFor="filter-stage">Etapa</Label>
                  <SelectMenu id="filter-stage" name="etapa" defaultValue={filters.stage}>
                    <option value="">Todas as etapas</option>
                    {LEAD_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {stageLabels[stage]}
                      </option>
                    ))}
                  </SelectMenu>
                </div>
                <div className={field}>
                  <Label htmlFor="filter-product">Produto</Label>
                  <SelectMenu id="filter-product" name="produto" defaultValue={filters.product}>
                    <option value="">Todos os produtos</option>
                    {LEAD_PRODUCTS.map((product) => (
                      <option key={product} value={product}>
                        {interestLabels[product]}
                      </option>
                    ))}
                  </SelectMenu>
                </div>
                <div className={field}>
                  <Label htmlFor="filter-source">Origem</Label>
                  <SelectMenu id="filter-source" name="origem" defaultValue={filters.source}>
                    <option value="">Todas as origens</option>
                    {options.sources.map(({ source }) => (
                      <option key={source} value={source}>
                        {source}
                      </option>
                    ))}
                  </SelectMenu>
                </div>
                <div className={field}>
                  <Label htmlFor="filter-owner">Responsável</Label>
                  <SelectMenu id="filter-owner" name="responsavel" defaultValue={filters.owner}>
                    <option value="">Todas as pessoas</option>
                    <option value="unassigned">Sem responsável</option>
                    {options.owners.map((owner) => (
                      <option key={owner.id} value={owner.id}>
                        {owner.name}
                      </option>
                    ))}
                  </SelectMenu>
                </div>
              </div>
              <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm">
                <input
                  className="size-4 shrink-0 accent-primary"
                  type="checkbox"
                  name="retornos"
                  value="hoje"
                  defaultChecked={filters.due}
                />
                Só retornos até hoje
              </label>
            </div>
          </details>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canClear ? (
              <Button asChild size="inline" variant="link" className="px-3">
                <Link href={clearHref}>Limpar busca e filtros</Link>
              </Button>
            ) : null}
            <Button type="submit" variant="soft" size="inline" className="px-5">
              <Search aria-hidden="true" />
              Buscar
            </Button>
          </div>
        </div>
      </form>
    </search>
  );
}
