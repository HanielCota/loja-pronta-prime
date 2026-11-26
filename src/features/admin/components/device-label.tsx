import { CircleHelpIcon, MonitorIcon, SmartphoneIcon, TabletIcon } from 'lucide-react';
import { deviceSummary, type DeviceInfo } from '@/features/presence/device';

export const presenceDeviceIcons = {
  mobile: SmartphoneIcon,
  tablet: TabletIcon,
  desktop: MonitorIcon,
  unknown: CircleHelpIcon,
} as const;

/** The device type shares a leading line with its model, system, and browser. */
export function DeviceLabel({ device }: { device: DeviceInfo | null }) {
  const Icon = presenceDeviceIcons[device?.kind ?? 'unknown'];
  const summary = device ? deviceSummary(device) : '';

  return (
    <span className="flex min-w-0 items-start justify-between gap-2">
      <span className="flex min-w-0 flex-col">
        <span className="text-body wrap-anywhere">{device?.kindLabel ?? 'Sem informação'}</span>
        {summary ? (
          <span className="text-sm wrap-anywhere text-muted-foreground">{summary}</span>
        ) : null}
      </span>
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
    </span>
  );
}
