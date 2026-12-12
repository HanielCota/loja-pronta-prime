import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  formatPercent,
  reportProductName,
  summarizePurchases,
  type HotmartProductRow,
} from '../sll-metrics';
import { adminCard } from './admin-card';
import { AdminDisclosureSummary } from './admin-disclosure-summary';

const areas: Record<string, string> = {
  sll: 'SLL',
  'loja-pronta': 'Loja Pronta',
  mentorship: 'Mentoria',
};
const number = new Intl.NumberFormat('pt-BR');

export function HotmartProductReport({ products }: { products: HotmartProductRow[] }) {
  const total = summarizePurchases(products.flatMap((product) => product.cohorts));
  const missing = products.filter((product) => !product.areas.length).length;
  const included = products.filter((product) => product.areas.includes('sll')).length;
  const unrecorded = products.reduce((sum, product) => sum + product.unrecorded, 0);
  return (
    <section
      aria-labelledby="metrics-products"
      id="produtos"
      className={cn(adminCard, '@container gap-3')}
    >
      <h2 id="metrics-products" className="text-headline font-semibold">
        Produtos da Hotmart
      </h2>
      {total.purchases > 0 && (
        <p className="text-body tabular-nums">
          Em todos os produtos,{' '}
          <strong>
            {number.format(total.affected)} de {number.format(total.purchases)} compras (
            {formatPercent(total.rate)})
          </strong>{' '}
          tiveram pedido de reembolso, devolução ou contestação.
        </p>
      )}
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-body">
        <span>
          <strong>{number.format(included)}</strong> com SLL
        </span>
        <span>
          <strong>{number.format(products.length - included - missing)}</strong> de outras áreas
        </span>
        <span>
          <strong>{number.format(missing)}</strong> sem vínculo
        </span>
      </div>
      {unrecorded > 0 && (
        <p className="text-sm font-semibold">
          Aprovações sem venda registrada · {number.format(unrecorded)}
        </p>
      )}
      {products.length > 0 && (
        // O navegador pode abrir a lista pelo teclado antes de o React carregar.
        <details
          className="group/admin-disclosure border-t border-border pt-1"
          suppressHydrationWarning
        >
          <AdminDisclosureSummary>
            Conferir produtos, IDs e vendas ({number.format(products.length)})
          </AdminDisclosureSummary>
          <p className="py-2 text-sm text-muted-foreground">
            As taxas usam a data da compra e incluem os pedidos em aberto. A lista também mostra
            cadastros sem avisos e produtos sem vínculo de acesso.
          </p>
          <ul className="divide-y divide-border">
            {products.map((product) => {
              const name = reportProductName(
                product.ids.length === 1 ? product.ids[0]! : null,
                product.name,
              );
              const query = encodeURIComponent(product.code ?? product.ids[0] ?? '');
              const section =
                product.areas.length && !product.unrecorded && !product.conflicts
                  ? 'hotmart-history'
                  : 'hotmart-pending';
              return (
                <li
                  key={product.code ?? 'id-' + product.ids[0]}
                  className="grid min-w-0 items-center gap-3 py-4 wrap-anywhere @min-[48rem]:grid-cols-[1fr_19rem_9rem]"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <h3 className="text-body font-semibold">
                      <bdi>{name}</bdi>
                    </h3>
                    <p className="text-sm">
                      ID Hotmart · <code>{product.ids.join(', ') || 'Não informado'}</code>
                    </p>
                    {product.code && (
                      <p className="text-sm text-muted-foreground">
                        Código · <code>{product.code}</code>
                      </p>
                    )}
                    <p className="text-sm">
                      {product.areas.map((area) => areas[area]).join(' + ') || 'Sem vínculo'} ·{' '}
                      {product.received ? 'Com avisos no histórico' : 'Sem avisos no histórico'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Vendas registradas · {number.format(product.sales)} · Confirmações ·{' '}
                      {number.format(product.refunds)}
                    </p>
                    {product.refunds > 0 && (
                      <p className="text-sm text-muted-foreground">
                        Confirmações no período · {number.format(product.earlier)} de antes e{' '}
                        {number.format(product.refunds - product.earlier - product.unknown)} do
                        período
                        {product.unknown > 0 && (
                          <> · {number.format(product.unknown)} sem data válida</>
                        )}
                      </p>
                    )}
                    {product.unrecorded > 0 && (
                      <p className="text-sm font-semibold">
                        Aprovações sem compra registrada no período ·{' '}
                        {number.format(product.unrecorded)}
                      </p>
                    )}
                    {product.conflicts > 0 && (
                      <p className="text-sm font-semibold">
                        Avisos descartados por conflito de produto ·{' '}
                        {number.format(product.conflicts)}
                      </p>
                    )}
                  </div>
                  <div className="grid gap-2 text-sm tabular-nums">
                    {product.cohorts.length === 0 && <p>Sem compras identificadas no período.</p>}
                    {product.cohorts.map((row) => {
                      const { affected, rate } = summarizePurchases([row]);
                      return (
                        <div key={row.id ?? 'unknown'}>
                          {(product.ids.length > 1 || !row.id) && (
                            <p>ID · {row.id ?? 'Não identificado'}</p>
                          )}
                          <p className="font-semibold">
                            {number.format(affected)} de {number.format(row.purchases)} compras ·{' '}
                            {formatPercent(rate)}
                          </p>
                          <dl className="grid grid-cols-[1fr_auto] gap-x-2">
                            <dt>Em aberto</dt>
                            <dd>{number.format(row.pending)}</dd>
                            <dt>Já devolvidas</dt>
                            <dd>{number.format(row.returned)}</dd>
                            <dt>Contestações</dt>
                            <dd>{number.format(row.chargebacks)}</dd>
                          </dl>
                        </div>
                      );
                    })}
                  </div>
                  {product.received && (
                    <Button asChild variant="soft" className="w-fit">
                      <Link
                        prefetch={false}
                        href={`/admin/hotmart?historico=${query}&q=${query}#${section}`}
                      >
                        Ver avisos
                        <span className="sr-only"> de {name}</span>
                      </Link>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}
