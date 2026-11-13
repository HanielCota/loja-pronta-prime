import { z } from 'zod';

// PostgreSQL JSONB rejects null bytes and unpaired UTF-16 surrogates.
const postgresText = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !value.includes('\0') && !/\p{Surrogate}/u.test(value));

/**
 * Optional, browser-reported device details. Limits keep each stored heartbeat small.
 */
export const deviceClientSchema = z.object({
  /** Screen dimensions in CSS pixels. */
  screenWidth: z.number().int().min(0).max(20_000).optional(),
  screenHeight: z.number().int().min(0).max(20_000).optional(),
  /** Dimensions of the visible page. */
  viewportWidth: z.number().int().min(0).max(20_000).optional(),
  viewportHeight: z.number().int().min(0).max(20_000).optional(),
  pixelRatio: z.number().min(0).max(10).optional(),
  /** Touch points distinguish iPad Safari from desktop Safari when both report a Mac. */
  maxTouchPoints: z.number().int().min(0).max(32).optional(),
  language: postgresText(35).optional(),
  timeZone: postgresText(64).optional(),
  /** Opened from an installed app shortcut. */
  standalone: z.boolean().optional(),
  theme: z.enum(['light', 'dark']).optional(),
  /** Estimated connection type when supported by the browser. */
  connection: postgresText(16).optional(),
  /** Browser client hints can be more precise than the user agent. */
  platform: postgresText(32).optional(),
  platformVersion: postgresText(32).optional(),
  model: postgresText(64).optional(),
  mobile: z.boolean().optional(),
});

export type DeviceClient = z.infer<typeof deviceClientSchema>;

export type DeviceKind = 'mobile' | 'tablet' | 'desktop';

export type DeviceInfo = {
  kind: DeviceKind;
  /** Localized device category. */
  kindLabel: string;
  /** Operating system and version when available. */
  os: string | null;
  /** Device model when available. */
  model: string | null;
  /** Browser name and version when available. */
  browser: string | null;
  /** Host application for an embedded browser. */
  inApp: string | null;
};

const KIND_LABELS: Record<DeviceKind, string> = {
  mobile: 'Celular',
  tablet: 'Tablet',
  desktop: 'Computador',
};

const IN_APP: [RegExp, string][] = [
  [/Instagram/i, 'Instagram'],
  [/FBAN|FBAV|FB_IAB/i, 'Facebook'],
  [/WhatsApp/i, 'WhatsApp'],
  [/musical_ly|TikTok|BytedanceWebview/i, 'TikTok'],
  [/Line\//, 'LINE'],
];

/** Limit the displayed version to the requested number of parts and trim trailing zeros. */
function shortVersion(raw: string | undefined, parts = 2): string | null {
  if (!raw) return null;
  const pieces = raw.replace(/_/g, '.').split('.').slice(0, parts);
  while (pieces.length > 1 && pieces.at(-1) === '0') pieces.pop();
  return pieces.join('.');
}

function detectOs(ua: string, client: DeviceClient): string | null {
  // Chrome freezes the Windows and Android versions in the user agent.
  if (client.platform === 'Windows' && client.platformVersion) {
    const major = Number.parseInt(client.platformVersion, 10);
    return major >= 13 ? 'Windows 11' : 'Windows 10';
  }
  if (client.platform === 'Android' && client.platformVersion) {
    return `Android ${shortVersion(client.platformVersion)}`;
  }
  if (client.platform === 'macOS' && client.platformVersion) {
    return `macOS ${shortVersion(client.platformVersion)}`;
  }

  const ios = /(?:iPhone|iPad|iPod).*?OS (\d+[_.]\d+(?:[_.]\d+)?)/.exec(ua);
  if (ios) return `iOS ${shortVersion(ios[1])}`;
  const android = /Android (\d+(?:\.\d+)?)/.exec(ua);
  if (android) return `Android ${shortVersion(android[1])}`;
  if (/Windows NT 10/.test(ua)) return 'Windows 10 ou 11';
  const windows = /Windows NT (\d+\.\d+)/.exec(ua);
  if (windows) return `Windows (NT ${windows[1]})`;
  if (/CrOS/.test(ua)) return 'ChromeOS';
  const mac = /Mac OS X (\d+[_.]\d+(?:[_.]\d+)?)/.exec(ua);
  if (mac) {
    // Desktop-mode Safari on iPad reports a Mac user agent.
    if ((client.maxTouchPoints ?? 0) > 1) return 'iPadOS';
    return 'macOS';
  }
  if (/Linux/.test(ua)) return 'Linux';
  return null;
}

function detectBrowser(ua: string): string | null {
  const rules: [RegExp, string][] = [
    [/EdgA?\/(\d+)/, 'Edge'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/OPR\/(\d+)/, 'Opera'],
    [/OPiOS\/(\d+)/, 'Opera'],
    [/EdgiOS\/(\d+)/, 'Edge'],
    [/CriOS\/(\d+)/, 'Chrome'],
    [/FxiOS\/(\d+)/, 'Firefox'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+(?:\.\d+)?).*Safari/, 'Safari'],
  ];
  for (const [pattern, name] of rules) {
    const match = pattern.exec(ua);
    if (match) return `${name} ${shortVersion(match[1], name === 'Safari' ? 2 : 1)}`;
  }
  return null;
}

function detectModel(ua: string, client: DeviceClient): string | null {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Macintosh/.test(ua) && (client.maxTouchPoints ?? 0) > 1) return 'iPad';
  const model = client.model?.trim();
  if (model) return /^SM-/i.test(model) ? `Samsung ${model}` : model;
  // Recent Chrome versions replace the Android model with K in the user agent.
  const android = /Android [\d.]+; ([^;)]+?)(?: Build|\))/.exec(ua);
  const fromUa = android?.[1]?.trim();
  if (fromUa && fromUa !== 'K' && !/^wv$/i.test(fromUa)) {
    return /^SM-/i.test(fromUa) ? `Samsung ${fromUa}` : fromUa;
  }
  return null;
}

function detectKind(ua: string, client: DeviceClient): DeviceKind {
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (client.maxTouchPoints ?? 0) > 1))
    return 'tablet';
  if (/Android/.test(ua) && !/Mobile/.test(ua)) return 'tablet';
  if (client.mobile === true || /Mobi|iPhone|iPod|Android/.test(ua)) return 'mobile';
  return 'desktop';
}

/** Format the user agent and client hints for display. */
export function describeDevice(userAgent: string | null, client: DeviceClient = {}): DeviceInfo {
  const ua = userAgent ?? '';
  const kind = detectKind(ua, client);
  return {
    kind,
    kindLabel: KIND_LABELS[kind],
    os: detectOs(ua, client),
    model: detectModel(ua, client),
    browser: detectBrowser(ua),
    inApp: IN_APP.find(([pattern]) => pattern.test(ua))?.[1] ?? null,
  };
}

/** Format the short device summary shown in lists. */
export function deviceSummary(device: DeviceInfo): string {
  const browser = device.inApp ? `no ${device.inApp}` : device.browser;
  return [
    device.model && device.model !== device.kindLabel ? device.model : null,
    device.os,
    browser,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Format the device details shown on the account page. */
export function deviceDetails(device: DeviceInfo, client: DeviceClient): [string, string][] {
  const rows: [string, string | null][] = [
    ['Aparelho', device.model ? `${device.kindLabel} · ${device.model}` : device.kindLabel],
    ['Sistema', device.os],
    ['Navegador', device.inApp ? `Dentro do ${device.inApp}` : device.browser],
    [
      'Tela',
      client.screenWidth && client.screenHeight
        ? `${client.screenWidth} × ${client.screenHeight}${client.pixelRatio ? ` (densidade ${client.pixelRatio.toLocaleString('pt-BR')}x)` : ''}`
        : null,
    ],
    [
      'Janela',
      client.viewportWidth && client.viewportHeight
        ? `${client.viewportWidth} × ${client.viewportHeight}`
        : null,
    ],
    [
      'Toque',
      client.maxTouchPoints === undefined ? null : client.maxTouchPoints > 0 ? 'Sim' : 'Não',
    ],
    ['App instalado', client.standalone === undefined ? null : client.standalone ? 'Sim' : 'Não'],
    ['Tema', client.theme ? (client.theme === 'dark' ? 'Escuro' : 'Claro') : null],
    ['Idioma', client.language ?? null],
    ['Fuso horário', client.timeZone ?? null],
    ['Conexão', client.connection ? client.connection.toUpperCase() : null],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}
