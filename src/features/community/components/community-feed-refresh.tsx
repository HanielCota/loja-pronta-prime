'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useTransition } from 'react';

const REFRESH_INTERVAL_MS = 10_000;

export function CommunityFeedRefresh() {
  const router = useRouter();
  const [pending, startRefresh] = useTransition();
  const refresh = useEffectEvent(() => {
    if (!document.hidden && !pending) {
      startRefresh(() => router.refresh());
    }
  });

  useEffect(() => {
    let timer: number | undefined;

    function schedule() {
      window.clearInterval(timer);

      if (!document.hidden) {
        timer = window.setInterval(() => refresh(), REFRESH_INTERVAL_MS);
      }
    }

    function onVisibilityChange() {
      schedule();
      refresh();
    }

    schedule();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return null;
}
