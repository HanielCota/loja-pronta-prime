import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRightIcon, CheckIcon, PlusIcon, StoreIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard, statusBadge } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { getSllStoreSummary } from '@/features/sll/server/store-overview';
import type { SllStoreSummary } from '@/features/sll/store-overview';
import { requireProduct } from '@/features/products/server/access';
import { SllListRow, SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { SllBrandLogo } from '@/features/sll/components/sll-brand-logo';
import { SllPlatforms } from '@/features/sll/components/sll-platforms';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Minhas Lojas · SLL' };

/** Já com a Shopee escolhida: a escolha de plataforma ainda não tem outra opção funcionando. */
const CONNECT_PATH = '/sll/minhas-lojas/adicionar?plataforma=shopee';
const MANAGE_PATH = '/sll/minhas-lojas/conectar';

type Step = {
  title: string;
  detail: ReactNode;
  href: string;
  state: 'now' | 'later' | 'done';
};

const STATE_LABEL: Record<Step['state'], string> = {
  now: 'Agora',
  later: 'Depois',
  done: 'Feito',
};

/** O que falta pra loja vender, na ordem: montar (quando tem a Loja Pronta) e conectar. */
function storeSteps(summary: SllStoreSummary, hasLojaPronta: boolean): Step[] {
  const steps: Step[] = [];
  if (summary.assembly) {
    steps.push({
      title: 'Terminar a montagem',
      detail: (
        <>
          Você está em: <span>{summary.assembly.phaseTitle}</span>
        </>
      ),
      href: '/loja-pronta',
      state: 'now',
    });
  }
  if (!summary.assembly && hasLojaPronta) {
    steps.push({
      title: 'Montar sua loja',
      detail: 'Nome, marca e produtos, passo a passo, na Loja Pronta.',
      href: '/loja-pronta',
      state: summary.connected ? 'later' : 'now',
    });
  }
  if (summary.connected) {
    steps.push({
      title: 'Loja conectada à Shopee',
      detail: 'Seus dados aparecem no seu plano.',
      href: '/sll/plano',
      state: 'done',
    });
    return steps;
  }
  steps.push({
    title: 'Conectar à Shopee',
    detail: 'Pra acompanhar pedidos e vendas por aqui.',
    href: CONNECT_PATH,
    state: steps.some((step) => step.state === 'now') ? 'later' : 'now',
  });
  return steps;
}

/** A ação principal é o primeiro passo que falta: um botão roxo só. */
function mainAction(summary: SllStoreSummary) {
  if (summary.assembly) {
    return { href: '/loja-pronta', label: 'Continuar montagem' };
  }

  if (summary.connection) {
    return { href: MANAGE_PATH, label: 'Gerenciar conexão' };
  }

  return { href: CONNECT_PATH, label: 'Conectar Shopee' };
}

/** A loja dela e o que falta pra vender. Montagem e conexão continuam como estados separados. */
export default async function SllStoresPage() {
  const { session, products } = await requireProduct('sll');
  const hasLojaPronta = products.includes('loja-pronta');
  const summary = await getSllStoreSummary(session.user, hasLojaPronta);

  return (
    <SllPage
      hasChoice={products.length > 1}
      title="Minhas Lojas"
      context="Suas lojas Shopee"
      intro="Gerencie e acompanhe suas lojas conectadas em um só lugar."
      backLink={{ href: '/sll', label: 'Voltar' }}
    >
      <div className="flex max-w-3xl flex-col gap-7">
        <SllPlatforms />
        {summary.failed ? (
          <StoreLoadFailure />
        ) : (
          // A loja ocupa a largura toda (antes, numa coluna de 19rem, cada passo quebrava em quatro
          // linhas) e "Adicionar loja" vira uma linha discreta embaixo, sem competir com ela.
          <div className="flex flex-col gap-4">
            <StoreCard summary={summary} hasLojaPronta={hasLojaPronta} />
            {!summary.connection ? (
              <Link
                href="/sll/minhas-lojas/adicionar"
                className="flex min-h-16 items-center gap-3 rounded-card border border-dashed border-border px-5 py-3 text-body font-semibold text-foreground outline-none hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring forced-colors:border-[CanvasText]"
              >
                <SllRowIcon>
                  <PlusIcon />
                </SllRowIcon>
                Adicionar loja
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </SllPage>
  );
}

function StoreCard({
  summary,
  hasLojaPronta,
}: {
  summary: SllStoreSummary;
  hasLojaPronta: boolean;
}) {
  const steps = hasLojaPronta ? storeSteps(summary, hasLojaPronta) : [];
  const action = mainAction(summary);
  const connectionLabel = summary.connection?.sandbox ? 'Loja de teste Shopee' : 'Loja Shopee';

  return (
    <section aria-labelledby="store-title" className={cn(panelCard, '@container gap-4 p-5 sm:p-5')}>
      <header className="flex flex-col items-start gap-3">
        <div className="min-w-0">
          <h2
            id="store-title"
            className="text-title font-semibold text-pretty break-words text-foreground"
          >
            {summary.assembly?.name ?? 'Minha loja'}
          </h2>
          {summary.assembly ? (
            <p className="text-body text-muted-foreground">Montagem pela Loja Pronta</p>
          ) : null}
        </div>
        <div className="flex w-full flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm font-medium text-foreground">
            <SllBrandLogo brand="shopee" className="size-4" /> Shopee
          </span>
          {summary.assembly ? <span className={statusBadge}>Em montagem</span> : null}
          <span className={statusBadge}>
            {summary.connected
              ? 'Shopee conectada'
              : summary.connection
                ? 'Conexão precisa de atenção'
                : 'Desconectada'}
          </span>
        </div>
        {summary.connection ? (
          <p className="text-body text-muted-foreground">
            {connectionLabel} {summary.connection.shopId}
          </p>
        ) : null}
      </header>

      {!summary.connection && !hasLojaPronta ? (
        <p className="text-sm text-muted-foreground">
          Conecte esta loja à Shopee para acompanhar as vendas.
        </p>
      ) : null}

      {steps.length ? (
        <div className="flex flex-col gap-2 border-b border-border pb-4 forced-colors:border-[CanvasText]">
          <h3 className="text-body font-semibold text-muted-foreground">O que falta</h3>
          <ol className="-mx-4 flex flex-col">
            {steps.map((step, index) => (
              <SllListRow
                key={step.title}
                href={step.href}
                icon={
                  step.state === 'done' ? (
                    <CheckIcon />
                  ) : (
                    <span className="text-body font-semibold tabular-nums">{index + 1}</span>
                  )
                }
                iconTone={step.state === 'now' ? 'brand' : 'muted'}
                title={step.title}
                detail={step.detail}
                badge={STATE_LABEL[step.state]}
              />
            ))}
          </ol>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button
          asChild
          className={cn(
            'w-full @xs:w-fit',
            !summary.connection && !summary.assembly && 'rounded-full',
          )}
          variant={summary.connection || summary.assembly ? 'default' : 'soft'}
        >
          <Link href={action.href}>
            {action.label} <ArrowRightIcon aria-hidden="true" />
          </Link>
        </Button>
        {summary.connection && summary.assembly ? (
          <Button asChild variant="soft" className="w-full @xs:w-fit">
            <Link href={MANAGE_PATH}>Gerenciar conexão</Link>
          </Button>
        ) : null}
        {summary.connected && !summary.assembly ? (
          <Button asChild variant="soft" className="w-full @xs:w-fit">
            <Link href="/sll/plano">Ver meu plano</Link>
          </Button>
        ) : null}
      </div>

      {!summary.connected && hasLojaPronta ? (
        <p className="text-sm text-pretty text-muted-foreground">
          A mesma conexão vale para o SLL e a Loja Pronta.
        </p>
      ) : null}
    </section>
  );
}

/** Falha de leitura não é "nenhuma loja": diz o que aconteceu e deixa tentar de novo. */
function StoreLoadFailure() {
  return (
    <section aria-labelledby="store-failure-title" className={cn(panelCard, 'gap-4')}>
      <div className="flex items-center gap-4">
        <SllRowIcon tone="muted">
          <StoreIcon />
        </SllRowIcon>
        <h2 id="store-failure-title" className="text-headline font-semibold text-foreground">
          Não foi possível carregar suas lojas
        </h2>
      </div>
      <Button asChild className="w-full sm:w-fit" variant="soft">
        {/* Uma falha de leitura precisa de outra requisição, mesmo estando nesta página. */}
        {/* oxlint-disable-next-line next/no-html-link-for-pages */}
        <a href="/sll/minhas-lojas">Tentar novamente</a>
      </Button>
    </section>
  );
}
