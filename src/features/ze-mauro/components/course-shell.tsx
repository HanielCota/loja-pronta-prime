import type { ComponentProps } from 'react';
import Link from 'next/link';
import { BookOpen, GraduationCap, Headset, MessagesSquare } from 'lucide-react';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { SllAreaFrame, SllPage } from '@/features/sll/sll-area-shell';
import { panelCard } from '@/features/member/components/area-shell';
import { Button } from '@/components/ui/button';
import type { NavbarAccount } from '@/features/member/components/member-navbar';
import { CourseSectionDisclosure } from '@/features/member/components/course-section-disclosure';
import { ZE_MAURO_PRODUCT } from '@/features/products/catalog';
import { cn } from '@/lib/utils';

type Section = { id: string; anchor: string; title: string };

const courseLinkClass =
  'flex min-h-11 items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-medium leading-snug wrap-anywhere outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const currentCourseLinkClass =
  'relative bg-primary-soft font-semibold text-link before:absolute before:inset-y-1 before:start-0 before:w-1 before:rounded-e-full before:bg-link forced-colors:before:bg-[Highlight]';

function CourseNavigation({
  stages,
  currentModule,
  hasPri,
}: {
  stages: Section[];
  currentModule?: Section | undefined;
  hasPri: boolean;
}) {
  return (
    <nav aria-label="Seções do curso do Zé Mauro">
      <ul className="space-y-0.5">
        <li>
          <Link
            href="/ze-mauro"
            aria-current={currentModule ? undefined : 'page'}
            className={cn(courseLinkClass, !currentModule && currentCourseLinkClass)}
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
          <Link href={COMMUNITY_PATH} className={courseLinkClass} prefetch={false}>
            <MessagesSquare aria-hidden="true" className="size-5 shrink-0 text-link" />
            {COMMUNITY_TITLE}
          </Link>
        </li>
      </ul>
      {hasPri ? (
        <div className="mt-2 border-t border-border pt-2 forced-colors:border-[CanvasText]">
          <Link href="/sll" className={cn(courseLinkClass, 'text-link')}>
            <GraduationCap aria-hidden="true" className="size-5 shrink-0" />
            Ir para o curso da Pri
          </Link>
        </div>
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
  ...props
}: ComponentProps<typeof SllPage> & {
  account: NavbarAccount;
  stages: Section[];
  currentModule?: Section | undefined;
  hasPri: boolean;
  preview: boolean;
}) {
  const navigation = (
    <CourseNavigation stages={stages} currentModule={currentModule} hasPri={hasPri} />
  );

  return (
    <SllAreaFrame
      account={account}
      hasChoice={props.hasChoice}
      courseArea={{ href: ZE_MAURO_PRODUCT.path, label: ZE_MAURO_PRODUCT.name }}
      navigation={{
        label: 'Navegação do curso do Zé Mauro',
        rail: navigation,
        disclosure: (
          <CourseSectionDisclosure
            label="Seções do curso"
            current={currentModule?.title ?? 'Meu curso'}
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
