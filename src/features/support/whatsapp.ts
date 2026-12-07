import { whatsappLink } from '@/features/loja-pronta/whatsapp';
import { SUPPORT_TOPICS, type SupportPhones, type SupportTopicId } from './contacts';
import type { SupportTicketTopic } from './catalog';

/**
 * Map historical ticket topics to the current WhatsApp topics.
 * Payment and general requests have no WhatsApp mapping.
 */
export const WHATSAPP_TOPIC_BY_TICKET_TOPIC: Readonly<
  Record<SupportTicketTopic, SupportTopicId | null>
> = {
  access: 'technical',
  store: 'technical',
  lessons: 'lessons',
  shipping: 'shipping',
  ombudsman: 'ombudsman',
  payment: null,
  other: null,
};

export type WhatsappContact = {
  topic: SupportTopicId;
  title: string;
  name: string;
  /** An empty number shows the coming-soon state. */
  phone: string;
};

export function whatsappContacts(phones: SupportPhones): WhatsappContact[] {
  return SUPPORT_TOPICS.map((topic) => ({
    topic: topic.id,
    title: topic.title,
    name: topic.name,
    phone: phones[topic.contactId],
  }));
}

export function whatsappContactFor(
  phones: SupportPhones,
  ticketTopic: string,
): WhatsappContact | null {
  if (!Object.hasOwn(WHATSAPP_TOPIC_BY_TICKET_TOPIC, ticketTopic)) {
    return null;
  }

  const topic = WHATSAPP_TOPIC_BY_TICKET_TOPIC[ticketTopic as SupportTicketTopic];
  if (!topic) {
    return null;
  }

  return whatsappContacts(phones).find((contact) => contact.topic === topic) ?? null;
}

/** Prefill the selected topic without adding any account details. */
export function whatsappMessage(contact: Pick<WhatsappContact, 'name' | 'title'>): string {
  return `Oi, ${contact.name}! Sou aluna do Escala Shop e preciso de ajuda com: ${contact.title}.`;
}

export function whatsappHref(contact: WhatsappContact): string | null {
  if (!contact.phone) return null;
  return whatsappLink(contact.phone, whatsappMessage(contact));
}

/** Build the redirect URL and preserve its source for click analytics. */
export function trackedWhatsappPath(topic: SupportTopicId, source: 'platform' | 'login'): string {
  return `/suporte/whatsapp/${topic}${source === 'login' ? '?origem=login' : ''}`;
}
