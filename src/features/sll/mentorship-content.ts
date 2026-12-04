import content from '../../../data/mentorship/content.json';
import {
  formatMentorshipMaterials,
  MENTORSHIP_LESSONS,
  mentorshipLessonUrl,
  parseMentorshipLiveTime,
  parseMentorshipMaterials,
  type MentorshipMaterial,
} from './mentorship';

export type MentorshipSeed = typeof content;
export type MentorshipSeedLesson = {
  slot: number;
  title: string;
  videoUrl: string;
  materials: MentorshipMaterial[];
};
/**
 * `release` separa gravações que chegaram depois da primeira entrega: cada uma tem a própria
 * entrega única, pra uma gravação nova entrar no deploy sem trazer de volta o que o admin removeu.
 */
export type MentorshipSeedRecording = {
  title: string;
  startsAt: Date;
  recordingUrl: string;
  release: string | null;
};

/**
 * Confere o conteúdo da mentoria vindo do documento do Zé com as mesmas regras do admin, pra o
 * deploy nunca gravar algo que o formulário recusaria. Gravações antigas não têm hora conhecida:
 * ficam ao meio-dia de Brasília, que mantém o dia certo, e a página mostra só a data.
 */
export function prepareMentorshipContent(seed: MentorshipSeed = content): {
  lessons: MentorshipSeedLesson[];
  recordings: MentorshipSeedRecording[];
} {
  const slots = new Set<number>();
  const lessons = seed.lessons.map((lesson) => {
    const videoUrl = mentorshipLessonUrl(lesson.videoId);
    const materials = parseMentorshipMaterials(formatMentorshipMaterials(lesson.materials));
    if (
      MENTORSHIP_LESSONS.has(lesson.slot) === false ||
      slots.has(lesson.slot) ||
      !lesson.title.trim() ||
      lesson.title.length > 120 ||
      !videoUrl ||
      materials?.length !== lesson.materials.length
    )
      throw new Error(`Invalid mentorship lesson: ${lesson.slot}`);
    slots.add(lesson.slot);
    return { slot: lesson.slot, title: lesson.title, videoUrl, materials };
  });
  const recordings = seed.recordings.map((recording) => {
    const startsAt = /^\d{4}-\d{2}-\d{2}$/.test(recording.date)
      ? parseMentorshipLiveTime(`${recording.date}T12:00`)
      : null;
    const recordingUrl = mentorshipLessonUrl(recording.videoId);
    const rawRelease: unknown = 'release' in recording ? recording.release : undefined;
    const release = typeof rawRelease === 'string' ? rawRelease : null;
    if (
      !startsAt ||
      !recordingUrl ||
      !recording.title.trim() ||
      recording.title.length > 120 ||
      (rawRelease !== undefined &&
        (release === null || !/^mentorship-recording-\d{4}-\d{2}-\d{2}$/.test(release)))
    )
      throw new Error(`Invalid mentorship recording: ${recording.date}`);
    return { title: recording.title, startsAt, recordingUrl, release };
  });
  return { lessons, recordings };
}
