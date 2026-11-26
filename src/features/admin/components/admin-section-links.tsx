import { Button } from '@/components/ui/button';
import type { LucideIcon } from 'lucide-react';

export function AdminSectionLinks({
  label,
  sections,
}: {
  label: string;
  sections: readonly { id: string; title: string; icon?: LucideIcon }[];
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-2">
        {sections.map(({ id, title, icon: Icon }) => (
          <li key={id} className="min-w-0">
            <Button
              asChild
              className="px-4 wrap-anywhere whitespace-normal"
              size="inline"
              variant="soft"
            >
              <a href={`#${id}`}>
                {Icon ? <Icon aria-hidden="true" size={20} absoluteStrokeWidth /> : null}
                <span className="min-w-0">{title}</span>
              </a>
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
