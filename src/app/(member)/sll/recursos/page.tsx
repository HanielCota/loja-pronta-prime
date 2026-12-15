import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard, statusBadge } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { getSllCopy } from '@/features/sll/server/copy';
import { getStudentExperience } from '@/features/sll/server/experience';
import { getMentorshipAccess } from '@/features/sll/server/mentorship';
import { MENTORSHIP_PATH } from '@/features/sll/mentorship';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { SLL_SUPPLIERS_PATH } from '@/features/sellbridge/catalog-links';
import { resourceHref } from '@/features/sll/tools/catalog';
import { SllGroupTitle, SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { cn } from '@/lib/utils';
import { SllPlatforms } from '@/features/sll/components/sll-platforms';
import { SllResourceIcon } from '@/features/sll/components/sll-resource-icon';
import { hasSllNewArea } from '@/features/sll/server/new-area';
import { SllNewTools } from '@/features/sll/sll-new-tools';

export const metadata: Metadata = { title: 'Recursos · SLL' };

const GROUP_ORDER = ['calculadora', 'assistentes', 'parceiros', 'materiais'];
const recordedToolArt = new Set([
  'calculadora-preco-shopee',
  'mentora-pri',
  'artista-de-loja',
  'fotografo-profissional',
  'anuncio-lucrativo',
]);

type PublishedResource = Awaited<ReturnType<typeof getSllPublishedResources>>[number];

export default async function SllResourcesPage({
  searchParams,
}: {
  searchParams: Promise<{ origem?: string }>;
}) {
  const { products, session } = await requireSllResourceAccess();
  const fromMentorship = (await searchParams).origem === 'mentoria';
  // Área nova: as mesmas ferramentas em 3 grupos (quem veio só pela Mentoria segue na tela de hoje).
  if (products.includes('sll') && !fromMentorship && (await hasSllNewArea())) {
    return <SllNewTools />;
  }
  const returnToMentorship =
    !products.includes('sll') ||
    (fromMentorship && (await getMentorshipAccess('/sll/recursos')).mentorshipAccess);
  const backLink = returnToMentorship
    ? { href: MENTORSHIP_PATH, label: 'Voltar à mentoria' }
    : {
        href: (await getStudentExperience(session.user.id)).expert === 'ze' ? '/ze-mauro' : '/sll',
        label: 'Voltar ao painel',
      };
  const [resources, copy] = await Promise.all([getSllPublishedResources(), getSllCopy()]);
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
      backLink={backLink}
    >
      <SllPlatforms showUpcoming={false} />
      {groups.length ? (
        <div className="flex flex-col gap-8">
          {groups.map((group) => {
            const wide = group.key === 'calculadora' || group.key === 'materiais';

            return (
              <section
                key={group.key}
                aria-labelledby={`resource-group-${group.key}`}
                className="@container flex min-w-0 flex-col gap-4"
              >
                <div>
                  <SllGroupTitle id={`resource-group-${group.key}`}>{group.title}</SllGroupTitle>
                  {group.key === 'calculadora' ? (
                    <p className="mt-1 text-body text-muted-foreground">
                      Descubra por quanto cadastrar seu produto.
                    </p>
                  ) : null}
                </div>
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
  const assistant = resource.groupKey === 'assistentes';
  const recordedArt = recordedToolArt.has(resource.slug);
  const opensSuppliers = resource.slug === 'sellbridge' && Boolean(resource.destination);
  const href = opensSuppliers ? SLL_SUPPLIERS_PATH : resourceHref(resource);
  const chatGptHref =
    assistant &&
    href?.startsWith('/sll/recursos/assistentes/') &&
    resource.destination?.startsWith('https://chatgpt.com/')
      ? resource.destination
      : null;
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
        'flex-1 gap-4 p-5 sm:p-5',
        wide && '@xl:grid @xl:grid-cols-[minmax(0,1fr)_clamp(13rem,34%,16rem)] @xl:items-center',
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {recordedArt ? (
          <Image
            alt=""
            className={cn('size-12 shrink-0 rounded-full', assistant && 'sm:size-16')}
            height={80}
            src={`/brand/sll/${resource.slug}.webp`}
            width={80}
          />
        ) : (
          <SllRowIcon tone={href ? 'brand' : 'muted'}>
            <SllResourceIcon slug={resource.slug} groupKey={resource.groupKey} />
          </SllRowIcon>
        )}
        <div className="min-w-0">
          {recordedArt ? (
            <p className="text-sm font-semibold tracking-wide text-link uppercase">Ferramenta</p>
          ) : null}
          <h3 className="text-body font-bold wrap-anywhere text-foreground">{resource.title}</h3>
          {assistant ? null : (
            <p className="mt-1 text-body text-pretty wrap-anywhere text-muted-foreground">
              {resource.description}
            </p>
          )}
        </div>
      </div>
      {assistant ? (
        <p className="text-body text-pretty wrap-anywhere text-muted-foreground">
          {resource.description}
        </p>
      ) : null}
      {href && chatGptHref ? (
        <div className="mt-auto flex flex-col gap-2">
          <Button asChild>
            <a href={chatGptHref} rel="noreferrer" target="_blank">
              Abrir no ChatGPT <ArrowUpRight aria-hidden="true" />
              <span className="sr-only"> · {resource.title} (abre em outra aba)</span>
            </a>
          </Button>
          <Button asChild variant="soft">
            <Link href={href}>
              Conversar no SLL
              <span className="sr-only"> · {resource.title}</span>
            </Link>
          </Button>
        </div>
      ) : href ? (
        <Button asChild className={cn('max-w-full min-w-0 px-4 wrap-anywhere', actionAlignment)}>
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
