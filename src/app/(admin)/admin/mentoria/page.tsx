import type { Metadata } from 'next';
import { CalendarDays, CirclePlay } from 'lucide-react';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { AdminSectionLinks } from '@/features/admin/components/admin-section-links';
import { adminCard } from '@/features/admin/components/admin-card';
import {
  MentorshipLessonForm,
  MentorshipLiveForm,
} from '@/features/admin/components/mentorship-forms';
import { requireAdmin } from '@/features/admin/server/access';
import { formatMentorshipMaterials, MENTORSHIP_LESSONS } from '@/features/sll/mentorship';
import { getMentorshipLessons, getMentorshipSchedule } from '@/features/sll/server/mentorship';
import {
  removeMentorshipLive,
  saveMentorshipLesson,
  saveMentorshipLive,
} from '@/features/sll/server/mentorship-actions';

const title = 'Mentoria com Zé Mauro';
export const metadata: Metadata = { title };

const sections = [
  { id: 'mentorship-calendar-editor', title: 'Agenda e gravações', icon: CalendarDays },
  { id: 'mentorship-lessons-editor', title: 'Aulas gravadas', icon: CirclePlay },
] as const;

export default async function AdminMentorshipPage({
  searchParams,
}: {
  searchParams: Promise<{ resultado?: string }>;
}) {
  await requireAdmin('/admin/mentoria');
  const [lessons, { upcoming, recordings: past }, { resultado }] = await Promise.all([
    getMentorshipLessons(),
    getMentorshipSchedule(),
    searchParams,
  ]);
  const liveGroups = [
    { heading: 'Próximas lives', lives: upcoming },
    { heading: 'Lives anteriores', lives: past },
  ].filter(({ lives }) => lives.length > 0);

  return (
    <AdminPage title={title} intro="Agende lives e atualize os links das aulas e das gravações.">
      <AdminSectionLinks label="Seções da mentoria" sections={sections} />
      <section className={`${adminCard} gap-4`} aria-labelledby={sections[0].id}>
        <h2 id={sections[0].id} tabIndex={-1} className="scroll-mt-10 text-title font-semibold">
          {sections[0].title}
        </h2>
        <p className="text-body text-muted-foreground">
          Use o horário de Brasília. Depois da live, adicione o link da gravação (YouTube ou Panda).
        </p>
        {resultado === 'salvo' ? (
          <output className="text-body text-progress-text">Live removida.</output>
        ) : null}
        {resultado === 'erro' || resultado === 'removida' ? (
          <p role="alert" className="text-body text-destructive">
            Não foi possível remover a live. Atualize a agenda e tente novamente.
          </p>
        ) : null}
        <MentorshipLiveForm saveAction={saveMentorshipLive.bind(null, null)} />
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma live agendada.</p>
        ) : null}
        {liveGroups.length > 0 ? (
          <div className="flex flex-col gap-3">
            {/* Keep the keyed forms together so rescheduling preserves their action state. */}
            {liveGroups.flatMap(({ heading, lives }) => [
              <h3 key={heading} className="text-body font-semibold">
                {heading}
              </h3>,
              ...lives.map((live) => (
                <MentorshipLiveForm
                  key={live.id}
                  live={live}
                  saveAction={saveMentorshipLive.bind(null, live.id)}
                  removeAction={removeMentorshipLive.bind(null, live.id)}
                />
              )),
            ])}
          </div>
        ) : null}
      </section>
      <section className={`${adminCard} gap-4`} aria-labelledby={sections[1].id}>
        <h2 id={sections[1].id} tabIndex={-1} className="scroll-mt-10 text-title font-semibold">
          {sections[1].title}
        </h2>
        <p className="text-body text-muted-foreground">
          Use links do YouTube ou do Panda. Sem link, a aula aparece como “Em breve”. Os materiais
          aparecem embaixo da aula.
        </p>
        <div className="flex flex-col gap-3">
          {Array.from(MENTORSHIP_LESSONS, ([slot, defaultTitle]) => {
            const lesson = lessons.find((entry) => entry.slot === slot);
            return (
              <MentorshipLessonForm
                key={slot}
                slot={slot}
                title={lesson?.title ?? defaultTitle}
                video={lesson?.videoUrl ?? ''}
                materials={formatMentorshipMaterials(lesson?.materials ?? [])}
                saveAction={saveMentorshipLesson.bind(null, slot)}
              />
            );
          })}
        </div>
      </section>
    </AdminPage>
  );
}
