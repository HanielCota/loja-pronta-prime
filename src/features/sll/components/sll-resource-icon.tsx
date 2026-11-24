import {
  BadgePercent,
  Calculator,
  Camera,
  FileText,
  FolderOpen,
  Handshake,
  Megaphone,
  MessageCircle,
  Palette,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { SllBrandLogo } from './sll-brand-logo';

/** Um ícone por ferramenta, pra ela reconhecer cada uma de relance na lista. */
const BY_SLUG: Record<string, LucideIcon> = {
  'calculadora-preco-shopee': Calculator,
  'simulador-descontos': BadgePercent,
  'calculadora-anuncios': Megaphone,
  'materiais-sll': FolderOpen,
  'mentora-pri': MessageCircle,
  'artista-de-loja': Palette,
  'fotografo-profissional': Camera,
  'anuncio-lucrativo': FileText,
};

/** Ferramenta nova cadastrada no admin: fica com o ícone do grupo dela. */
const BY_GROUP: Record<string, LucideIcon> = {
  calculadora: Calculator,
  materiais: FolderOpen,
  assistentes: MessageCircle,
  parceiros: Handshake,
};

export function SllResourceIcon({ slug, groupKey }: { slug: string; groupKey: string }) {
  if (slug === 'sellbridge' || slug === 'chatgpt-plus' || slug === 'bling') {
    return <SllBrandLogo brand={slug} />;
  }

  const Icon = BY_SLUG[slug] ?? BY_GROUP[groupKey] ?? Wrench;
  return <Icon aria-hidden="true" />;
}
