import { pandaVideoId, PANDA_PLAYER_ORIGIN } from './panda-video';

export const MENTORSHIP_PATH = '/sll/mentoria';
export const MENTORSHIP_TITLE = 'Mentoria C/ Zé Mauro';

export function mentorshipVideoPath(kind: 'aula' | 'gravacao', key: number | string): string {
  return [MENTORSHIP_PATH, kind, key].join('/');
}

export const MENTORSHIP_LESSONS: ReadonlyMap<number, string> = new Map([
  [1, 'Aula 1'],
  [2, 'Aula 2'],
  [3, 'Aula 3'],
  [4, 'Aula 4'],
  [5, 'Aula 5'],
  [6, 'Aula 6'],
]);

/** Material de apoio de uma aula: um link `https://` ou um texto curto (e-mail, senha...). */
export type MentorshipMaterial = { label: string; value: string };
export const MENTORSHIP_MATERIALS_LIMIT = 10;

/** Devolve o link quando o valor é um endereço `https://` seguro de abrir; senão, `null`. */
export function mentorshipMaterialUrl(value: string): string | null {
  if (!value.startsWith('https://')) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Lê o campo do admin: uma linha por material, no formato "Nome: link ou texto". O separador é
 * ": " (com espaço) pra não cortar o "https:" do link. Devolve `null` se alguma linha não serve.
 */
export function parseMentorshipMaterials(text: string): MentorshipMaterial[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > MENTORSHIP_MATERIALS_LIMIT) return null;
  const materials: MentorshipMaterial[] = [];
  for (const line of lines) {
    const split = line.indexOf(': ');
    const label = split > 0 ? line.slice(0, split).trim() : '';
    const value = split > 0 ? line.slice(split + 2).trim() : '';
    if (!label || !value || label.length > 80 || value.length > 300) return null;
    if (/^https?:/i.test(value) && !mentorshipMaterialUrl(value)) return null;
    materials.push({ label, value });
  }
  return materials;
}

export function formatMentorshipMaterials(materials: readonly MentorshipMaterial[]): string {
  return materials.map(({ label, value }) => `${label}: ${value}`).join('\n');
}

export type MentorshipFormState = {
  saved: boolean;
  message: string;
  values?: Record<string, string>;
};

export function youtubeVideoId(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) {
      return null;
    }

    const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname);
    const id =
      url.hostname === 'youtu.be'
        ? url.pathname.slice(1)
        : youtube && url.pathname === '/watch'
          ? url.searchParams.get('v')
          : youtube
            ? /^\/live\/([^/]+)\/?$/.exec(url.pathname)?.[1]
            : null;
    return id && isYouTubeVideoId(id) ? id : null;
  } catch {
    return null;
  }
}

export function isYouTubeVideoId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{11}$/.test(value);
}

export function youtubeWatchUrl(value: string): string | null {
  const id = youtubeVideoId(value);
  if (id === null) {
    return null;
  }

  return 'https://www.youtube.com/watch?v=' + id;
}

export function mentorshipLessonUrl(value: string): string | null {
  const id = pandaVideoId(value);
  return id ? `${PANDA_PLAYER_ORIGIN}/embed/?v=${id}&autoplay=false` : youtubeWatchUrl(value);
}

const localDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function mentorshipLiveInput(date: Date) {
  return localDateTime.format(date).replace(' ', 'T');
}

export function parseMentorshipLiveTime(value: string): Date | null {
  if (!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}:00-03:00`);
  return Number.isFinite(+date) && mentorshipLiveInput(date) === value ? date : null;
}

export const mentorshipLiveDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'full',
  timeStyle: 'short',
});

/** Gravações mostram só o dia: o horário de lives antigas nem sempre é conhecido. */
export const mentorshipRecordingDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'full',
});
