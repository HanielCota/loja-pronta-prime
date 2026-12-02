import type { ReactNode } from 'react';
import { panelCard } from '@/features/member/components/area-shell';
import { cn } from '@/lib/utils';

export const lessonContentClass =
  'flex min-w-0 flex-col gap-4 @[40rem]:col-start-1 @[40rem]:row-start-1';
export const lessonSequenceClass = cn(
  panelCard,
  'min-w-0 gap-3 p-3 sm:p-3 @[40rem]:sticky @[40rem]:top-6 @[40rem]:col-start-2 @[40rem]:row-span-2 @[40rem]:row-start-1 @[40rem]:max-h-[calc(100dvh-3rem)]',
);
export const lessonMaterialsClass = cn(
  panelCard,
  'min-w-0 gap-4 p-5 sm:p-6 @[40rem]:col-start-1 @[40rem]:row-start-2',
);

export function SllLessonLayout({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid items-start gap-5 @[40rem]:grid-cols-[minmax(0,3fr)_minmax(14rem,1fr)] @[40rem]:grid-rows-[auto_1fr]">
        {children}
      </div>
    </div>
  );
}
