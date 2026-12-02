import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { CenteredMemberPage } from '@/features/member/components/area-shell';
import {
  MentorshipVideoViewer,
  type MentorshipVideoEntry,
} from '@/features/sll/components/mentorship-video-viewer';
import {
  MENTORSHIP_LESSONS,
  MENTORSHIP_PATH,
  MENTORSHIP_TITLE,
  mentorshipLessonUrl,
  mentorshipVideoPath,
} from '@/features/sll/mentorship';
import { isProgressId } from '@/features/sll/progress-rules';
import {
  getMentorshipAccess,
  getMentorshipLessons,
  getMentorshipSchedule,
} from '@/features/sll/server/mentorship';
import { SllPage } from '@/features/sll/sll-area-shell';

export const metadata: Metadata = { title: MENTORSHIP_TITLE };

const MENTORSHIP_VIDEO_LABELS = {
  aula: { section: '#mentorship-lessons', back: 'Voltar às aulas' },
  gravacao: { section: '#mentorship-recordings', back: 'Voltar às gravações' },
} as const;

async function readEntries(kind: 'aula' | 'gravacao'): Promise<MentorshipVideoEntry[]> {
  if (kind === 'gravacao') {
    const { recordings } = await getMentorshipSchedule();
    return recordings.flatMap((recording) => {
      const url = mentorshipLessonUrl(recording.recordingUrl ?? '');
      if (url === null) {
        return [];
      }

      return [
        {
          href: mentorshipVideoPath(kind, recording.id),
          title: recording.title,
          url,
          startsAt: recording.startsAt,
        },
      ];
    });
  }

  const lessons = await getMentorshipLessons();
  return lessons.flatMap((lesson) => {
    const url = mentorshipLessonUrl(lesson.videoUrl);
    if (url === null) {
      return [];
    }

    return [
      {
        href: mentorshipVideoPath(kind, lesson.slot),
        title: lesson.title,
        url,
        materials: lesson.materials,
      },
    ];
  });
}

export default async function MentorshipVideoPage({
  params,
}: {
  params: Promise<{ kind: string; videoKey: string }>;
}) {
  const { kind, videoKey } = await params;
  if (kind !== 'aula' && kind !== 'gravacao') {
    notFound();
  }

  if (kind === 'aula' && MENTORSHIP_LESSONS.has(Number(videoKey)) === false) {
    notFound();
  }

  if (kind === 'gravacao' && isProgressId(videoKey) === false) {
    notFound();
  }

  const href = mentorshipVideoPath(kind, videoKey);
  const labels = MENTORSHIP_VIDEO_LABELS[kind];
  const { session, products, sllAccess, mentorshipAccess } = await getMentorshipAccess(href);
  if (mentorshipAccess === false) {
    redirect(MENTORSHIP_PATH);
  }

  const entries = await readEntries(kind);
  const current = entries.find((entry) => entry.href === href);
  if (current === undefined) {
    notFound();
  }

  const content = (
    <SllPage
      hasChoice={products.length > 1}
      title={MENTORSHIP_TITLE}
      backLink={{
        href: MENTORSHIP_PATH + labels.section,
        label: labels.back,
      }}
    >
      <MentorshipVideoViewer current={current} entries={entries} kind={kind} />
    </SllPage>
  );

  if (sllAccess) {
    return content;
  }

  return (
    <CenteredMemberPage account={session.user} wide>
      {content}
    </CenteredMemberPage>
  );
}
