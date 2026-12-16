import type { ComponentProps } from 'react';
import Link from 'next/link';
import { BookOpen, GraduationCap, Headset, Link2, MessagesSquare, Store } from 'lucide-react';
import { COMMUNITY_TITLE, ZE_COMMUNITY_PATH } from '@/features/community/model';
import { SllAreaFrame, SllPage } from '@/features/sll/sll-area-shell';
import { panelCard } from '@/features/member/components/area-shell';
import { Button } from '@/components/ui/button';
import type { NavbarAccount } from '@/features/member/components/member-navbar';
import { CourseSectionDisclosure } from '@/features/member/components/course-section-disclosure';
import { PRODUCTS } from '@/features/products/catalog';
import { SLL_STORE_CONNECT_PATH } from '@/features/shopee/entry';
import { cn } from '@/lib/utils';

type Section = { id: string; anchor: string; title: string };

const STORE_TITLE = 'Minha loja na Shopee';

const courseLinkClass =
  'flex min-h-11 items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-medium leading-snug wrap-anywhere outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const currentCourseLinkClass =
  'relative bg-primary-soft font-semibold text-link before:absolute before:inset-y-1 before:start-0 before:w-1 before:rounded-e-full before:bg-link forced-colors:before:bg-[Highlight]';

function CourseNavigation({
  stages,
  currentModule,
  hasPri,
  hasStore,
  inCommunity,
  inStore,
  preview,
}: {
  stages: Section[];
  currentModule?: Section | undefined;
  hasPri: boolean;
  hasStore: boolean;
  inCommunity: boolean;
  inStore: boolean;
  /** Na prévia do admin não há loja dele pra conectar: o atalho some. */
  preview: boolean;
}) {
  const onCourse = !currentModule && !inCommunity && !inStore;
  return (
    <nav aria-label="Seções do curso do Zé Mauro">
      <ul className="space-y-0.5">
        <li>
          <Link
            href="/ze-mauro"
            aria-current={onCourse ? 'page' : undefined}
            className={cn(courseLinkClass, onCourse && currentCourseLinkClass)}
          >
            <BookOpen aria-hidden="true" className="size-5 shrink-0 text-link" />
            Meu curso
          </Link>
        </li>
        {stages.map((stage) => {
          const current = stage.id === currentModule?.id;

          return (
            <li key={stage.id}>
              <Link
                href={'/ze-mauro#' + stage.anchor}
                aria-current={current ? 'location' : undefined}
                className={cn(courseLinkClass, current && currentCourseLinkClass)}
              >
                <BookOpen aria-hidden="true" className="size-5 shrink-0 text-link" />
                <span className="min-w-0">{stage.title}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <Link href="/ze-mauro#suporte" className={courseLinkClass}>
            <Headset aria-hidden="true" className="size-5 shrink-0 text-link" />
            Suporte
          </Link>
        </li>
        <li>
          <Link
            href={ZE_COMMUNITY_PATH}
            aria-current={inCommunity ? 'page' : undefined}
            className={cn(courseLinkClass, inCommunity && currentCourseLinkClass)}
            prefetch={false}
          >
            <MessagesSquare aria-hidden="true" className="size-5 shrink-0 text-link" />
            {COMMUNITY_TITLE}
          </Link>
        </li>
        {/* A conexão com a Shopee é a mesma tela do SLL: o curso do Zé também vende na Shopee. */}
        {preview ? null : (
          <li>
            <Link
              href={SLL_STORE_CONNECT_PATH}
              aria-current={inStore ? 'page' : undefined}
              className={cn(courseLinkClass, inStore && currentCourseLinkClass)}
            >
              <Link2 aria-hidden="true" className="size-5 shrink-0 text-link" />
              {STORE_TITLE}
            </Link>
          </li>
        )}
      </ul>
      {/* As outras áreas da aluna ficam no menu, no lugar do antigo seletor acima do conteúdo. */}
      {hasPri || hasStore ? (
        <ul className="mt-2 space-y-0.5 border-t border-border pt-2 forced-colors:border-[CanvasText]">
          {hasPri ? (
            <li>
              <Link href="/sll" className={cn(courseLinkClass, 'text-link')}>
                <GraduationCap aria-hidden="true" className="size-5 shrink-0" />
                Ir para o curso da Pri
              </Link>
            </li>
          ) : null}
          {hasStore ? (
            <li>
              <Link
                href={PRODUCTS['loja-pronta'].path}
                className={cn(courseLinkClass, 'text-link')}
              >
                <Store aria-hidden="true" className="size-5 shrink-0" />
                Ir para a {PRODUCTS['loja-pronta'].name}
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
    </nav>
  );
}

export function ZeCourseShell({
  stages,
  currentModule,
  hasPri,
  account,
  preview,
  inCommunity = false,
  inStore = false,
  hasStore,
  ...props
}: ComponentProps<typeof SllPage> & {
  account: NavbarAccount;
  /** A aluna também tem a Loja Pronta: o menu mostra o atalho para lá. */
  hasStore: boolean;
  /** A comunidade aberta dentro do curso: marca o atalho dela no menu. */
  inCommunity?: boolean;
  /** A conexão com a Shopee aberta dentro do curso: marca o atalho dela no menu. */
  inStore?: boolean;
  stages: Section[];
  currentModule?: Section | undefined;
  hasPri: boolean;
  preview: boolean;
}) {
  const navigation = (
    <CourseNavigation
      stages={stages}
      currentModule={currentModule}
      hasPri={hasPri}
      hasStore={hasStore}
      inCommunity={inCommunity}
      inStore={inStore}
      preview={preview}
    />
  );

  return (
    <SllAreaFrame
      account={account}
      hasChoice={props.hasChoice}
      mascot={false}
      navigation={{
        label: 'Navegação do curso do Zé Mauro',
        rail: navigation,
        disclosure: (
          <CourseSectionDisclosure
            label="Seções do curso"
            current={
              currentModule?.title ??
              (inCommunity ? COMMUNITY_TITLE : inStore ? STORE_TITLE : 'Meu curso')
            }
          >
            {navigation}
          </CourseSectionDisclosure>
        ),
      }}
    >
      <SllPage {...props}>
        {preview ? (
          <section className={`${panelCard} gap-3`} aria-label="Prévia de administrador">
            <p className="text-body font-semibold">Prévia de administrador</p>
            <p className="text-body text-muted-foreground">
              Você pode conferir as aulas. O progresso não é salvo nesta prévia.
            </p>
            <Button asChild variant="ghost" size="inline" className="self-start">
              <Link href="/admin/experts">Voltar à administração</Link>
            </Button>
          </section>
        ) : null}
        {props.children}
      </SllPage>
    </SllAreaFrame>
  );
}
