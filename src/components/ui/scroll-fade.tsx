'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

const MAX_FADE = 40;

/**
 * Fades each edge with hidden content so a sidebar still signals overflow without a scrollbar.
 * Keyboard focus clears the fade and uses the scroll padding to keep the outline visible.
 */
export function ScrollFade({ className, children, style, ...props }: React.ComponentProps<'div'>) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ top: 0, bottom: 0 });

  React.useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }

    const update = () => {
      // Browser zoom can produce fractional positions and elastic scrolling can go negative.
      const top = Math.min(MAX_FADE, Math.max(0, Math.round(element.scrollTop)));
      const bottom = Math.min(
        MAX_FADE,
        Math.max(0, Math.round(element.scrollHeight - element.clientHeight - element.scrollTop)),
      );
      setEdges((previous) =>
        previous.top === top && previous.bottom === bottom ? previous : { top, bottom },
      );
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const child of element.children) {
      observer.observe(child);
    }

    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);

  const mask =
    edges.top > 1 || edges.bottom > 1
      ? `linear-gradient(to bottom, ${edges.top > 1 ? 'transparent' : 'black'}, black ${edges.top}px, black calc(100% - ${edges.bottom}px), ${edges.bottom > 1 ? 'transparent' : 'black'})`
      : 'none';
  const fadeStyle: React.CSSProperties & { '--scroll-fade-mask': string } = {
    '--scroll-fade-mask': mask,
    ...style,
  };

  return (
    <div
      ref={ref}
      data-scroll-fade=""
      className={cn(
        'scroll-py-1 overflow-y-auto [mask-image:var(--scroll-fade-mask,none)] py-1 has-[:focus-visible]:mask-none forced-colors:mask-none',
        className,
      )}
      style={fadeStyle}
      {...props}
    >
      {children}
    </div>
  );
}
