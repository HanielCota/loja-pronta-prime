import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard, statusBadge } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { getSllCopy } from '@/features/sll/server/copy';
import { requireProduct } from '@/features/products/server/access';
import { SLL_SUPPLIERS_PATH } from '@/features/sellbridge/catalog-links';
import { resourceHref } from '@/features/sll/tools/catalog';
import { SllGroupTitle, SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { cn } from '@/lib/utils';
import { SllPlatforms } from '@/features/sll/components/sll-platforms';
import { SllResourceIcon } from '@/features/sll/components/sll-resource-icon';

export const metadata: Metadata = { title: 'Recursos · SLL' };

const GROUP_ORDER = ['calculadora', 'assistentes', 'parceiros', 'materiais'];

type PublishedResource = Awaited<ReturnType<typeof getSllPublishedResources>>[number];

export default async function SllResourcesPage() {
  const [{ products }, resources, copy] = await Promise.all([
    requireProduct('sll'),
    getSllPublishedResources(),
    getSllCopy(),
  ]);
  const groups = resources.reduce<Array<{ key: string; title: string; items: typeof resources }>>(
    (result, resource) => {
      const group = result.find((item) => item.key === resource.groupKey);
      if (group) {
        group.items.push(resource);
        return result;
      }
      result.push({ key: resource.groupKey, title: resource.groupTitle, items: [resource] });
      return result;
    },
    [],
  );
  groups.sort((left, right) => GROUP_ORDER.indexOf(left.key) - GROUP_ORDER.indexOf(right.key));

  return (
    <SllPage
      hasChoice={products.length > 1}
      title={copy.resourcesTitle}
      intro={copy.resourcesIntro}
      backLink={{ href: '/sll', label: 'Voltar ao painel' }}
    >
      <SllPlatforms />
      {groups.length ? (
        <div className="flex flex-col gap-4">
          {groups.map((group) => {
            const wide = group.key === 'calculadora' || group.key === 'materiais';

            return (
              <section
                key={group.key}
                aria-labelledby={`resource-group-${group.key}`}
                className="@container flex min-w-0 flex-col gap-3 [--resource-card-inset:--spacing(5)] not-first:border-t not-first:border-border not-first:pt-4 forced-colors:not-first:border-[CanvasText]"
              >
                <SllGroupTitle id={`resource-group-${group.key}`}>{group.title}</SllGroupTitle>
                <ul
                  className={cn(
                    'grid gap-4',
                    wide && '@xl:auto-rows-fr',
                    group.key === 'assistentes' && '@xl:auto-rows-fr @xl:grid-cols-2',
                    !wide &&
                      group.key !== 'assistentes' &&
                      'grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))]',
                  )}
                >
                  {group.items.map((resource) => (
                    <li className="flex min-w-0 flex-col" key={resource.id}>
                      <ResourceCard resource={resource} wide={wide} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <section className={panelCard}>
          <p className="text-body text-muted-foreground">
            Os recursos ainda não estão disponíveis.
          </p>
        </section>
      )}
    </SllPage>
  );
}

function ResourceCard({ resource, wide }: { resource: PublishedResource; wide: boolean }) {
  const opensSuppliers = resource.slug === 'sellbridge' && Boolean(resource.destination);
  const href = opensSuppliers ? SLL_SUPPLIERS_PATH : resourceHref(resource);
  const external = Boolean(href && !href.startsWith('/'));
  const label = opensSuppliers
    ? 'Ver fornecedores'
    : resource.buttonLabel?.trim() || `Abrir ${resource.title}`;
  const arrow = external ? <ArrowUpRight aria-hidden="true" /> : <ArrowRight aria-hidden="true" />;
  const actionAlignment = cn('mt-auto', wide && '@xl:mt-0');

  return (
    <article
      className={cn(
        panelCard,
        'flex-1 gap-4 p-(--resource-card-inset) sm:p-(--resource-card-inset)',
        wide && '@xl:grid @xl:grid-cols-[minmax(0,1fr)_clamp(13rem,34%,16rem)] @xl:items-center',
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <SllRowIcon tone={href ? 'brand' : 'muted'}>
          <SllResourceIcon slug={resource.slug} groupKey={resource.groupKey} />
        </SllRowIcon>
        <div className="min-w-0">
          <h3 className="text-headline font-semibold wrap-anywhere text-foreground">
            {resource.title}
          </h3>
          <p className="mt-1 text-body text-pretty wrap-anywhere text-muted-foreground">
            {resource.description}
          </p>
        </div>
      </div>
      {href ? (
        <Button
          asChild
          className={cn('max-w-full min-w-0 px-4 wrap-anywhere', actionAlignment)}
          variant="soft"
        >
          {external ? (
            <a href={href} rel="noreferrer" target="_blank">
              {label} {arrow}
              <span className="sr-only"> (abre em outra aba)</span>
            </a>
          ) : (
            <Link href={href} prefetch={opensSuppliers ? false : null}>
              {label} {arrow}
            </Link>
          )}
        </Button>
      ) : (
        <span className={cn(statusBadge, actionAlignment)}>Em breve</span>
      )}
    </article>
  );
}
