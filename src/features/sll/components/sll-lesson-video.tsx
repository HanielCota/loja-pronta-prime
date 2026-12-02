'use client';

import { useEffect, useRef, useState } from 'react';
import { preconnect } from 'react-dom';
import { CirclePlay } from 'lucide-react';
import { PANDA_PLAYER_ORIGIN, pandaPlaybackVideoId, pandaVideoEmbedUrl } from '../panda-video';
import { parseProgressPosition } from '../progress-rules';
import { isYouTubeVideoId } from '../mentorship';

const SAVE_INTERVAL_MS = 15_000;

type PlaybackProgress = {
  trackId: string;
  lessonId: string;
  positionSeconds: number;
  enabled: boolean;
};

// O Panda precisa da própria origem para desenhar os ícones SVG. O src sempre usa o domínio
// externo conferido em pandaVideoEmbedUrl, mantendo o player separado da origem da aplicação.
/* oxlint-disable react/iframe-missing-sandbox */

/**
 * Mesmo player na aula e nas prévias, sem carregar o catálogo inteiro no navegador. `main` é o
 * vídeo do topo da aula: é o que ela veio ver, então carrega na hora (e já abre a conexão com o
 * Panda) em vez de esperar a página toda.
 */
export function SllLessonVideo({
  data,
  title,
  main = false,
  progress,
}: {
  data: Record<string, unknown>;
  title: string;
  main?: boolean;
  progress?: PlaybackProgress;
}) {
  const pandaUrl = pandaVideoEmbedUrl(data);
  let src = pandaUrl;

  if (data.provider === 'youtube' && isYouTubeVideoId(data.videoId)) {
    src = `https://www.youtube-nocookie.com/embed/${data.videoId}?playsinline=1`;
  }

  const [startTime] = useState(() => parseProgressPosition(progress?.positionSeconds) ?? 0);
  if (pandaUrl !== null && progress !== undefined) {
    src = `${pandaUrl}&saveProgress=false&startTime=${startTime}`;
  }

  const iframe = useRef<HTMLIFrameElement>(null);
  const { trackId, lessonId, enabled } = progress ?? {};
  const videoId = progress ? pandaPlaybackVideoId(data) : null;

  useEffect(() => {
    if (!videoId || !enabled || !trackId || !lessonId) {
      return;
    }

    let latest = { position: startTime, observedAt: 0 };
    let submitted = latest;
    let lastRequest = performance.now();

    function save() {
      if (latest.position === submitted.position) {
        return;
      }

      const checkpoint = latest;
      const previous = submitted;
      submitted = checkpoint;
      lastRequest = performance.now();
      void fetch('/api/sll/progress/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId, lessonId, videoId, ...checkpoint }),
        keepalive: true,
      }).then(
        (response) => {
          if (!response.ok && submitted === checkpoint) {
            submitted = previous;
          }
        },
        () => {
          if (submitted === checkpoint) {
            submitted = previous;
          }
        },
      );
    }

    function observe(position: number) {
      if (position !== latest.position) {
        latest = { position, observedAt: Math.max(Date.now(), latest.observedAt + 1) };
      }
    }

    function receive(event: MessageEvent) {
      if (event.origin !== PANDA_PLAYER_ORIGIN || event.source !== iframe.current?.contentWindow) {
        return;
      }

      const { message, currentTime } = event.data ?? {};
      if (message === 'panda_ended') {
        observe(0);
        save();
      } else if (
        message === 'panda_timeupdate' ||
        message === 'panda_pause' ||
        message === 'panda_seeked'
      ) {
        const seconds =
          typeof currentTime === 'number' ? parseProgressPosition(Math.floor(currentTime)) : null;
        if (seconds !== null && (seconds > 0 || message === 'panda_seeked')) {
          observe(seconds);
        }

        if (message !== 'panda_timeupdate' || performance.now() - lastRequest >= SAVE_INTERVAL_MS) {
          save();
        }
      }
    }

    function saveWhenHidden() {
      if (document.visibilityState === 'hidden') {
        save();
      }
    }

    window.addEventListener('message', receive);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      window.removeEventListener('message', receive);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', saveWhenHidden);
      save();
    };
  }, [enabled, trackId, lessonId, startTime, videoId]);

  if (src && main) {
    preconnect(new URL(src).origin);
  }

  if (!src) {
    return (
      <section
        className="flex items-start gap-3 rounded-card border border-border bg-muted p-4 forced-colors:border forced-colors:border-[CanvasText]"
        aria-label="Vídeo da aula"
      >
        <CirclePlay aria-hidden="true" className="mt-1 size-6 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-body font-semibold text-foreground">Vídeo em breve</h3>
          <p className="text-sm text-muted-foreground">
            O vídeo desta aula ainda não está disponível.
          </p>
        </div>
      </section>
    );
  }

  return (
    <div className="aspect-video overflow-hidden rounded-2xl border border-border bg-muted forced-colors:border-[CanvasText]">
      <iframe
        key={src}
        allow="encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        className="h-full w-full border-0"
        loading={main ? 'eager' : 'lazy'}
        referrerPolicy="strict-origin-when-cross-origin"
        ref={iframe}
        sandbox="allow-scripts allow-same-origin allow-presentation"
        src={src}
        title={`Vídeo da aula: ${title}`}
      />
    </div>
  );
}
