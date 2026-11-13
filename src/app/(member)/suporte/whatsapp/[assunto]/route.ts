import { NextResponse, after } from 'next/server';
import { SUPPORT_TOPICS } from '@/features/support/contacts';
import { getSupportPhones } from '@/features/support/server/contacts';
import {
  acceptWhatsappClick,
  recordWhatsappClick,
} from '@/features/support/server/whatsapp-clicks';
import { whatsappHref } from '@/features/support/whatsapp';

/** Keep the public support link available even when click recording is skipped. */
export async function GET(request: Request, { params }: { params: Promise<{ assunto: string }> }) {
  const { assunto } = await params;
  const topic = SUPPORT_TOPICS.find(({ id }) => id === assunto);
  if (!topic) {
    return new Response('Não encontrado.', { status: 404 });
  }

  const url = new URL(request.url);
  const source = url.searchParams.get('origem') === 'login' ? 'login' : 'platform';
  const phones = await getSupportPhones();
  const href = whatsappHref({
    topic: topic.id,
    title: topic.title,
    name: topic.name,
    phone: phones[topic.contactId],
  });
  if (!href) {
    return NextResponse.redirect(
      new URL(source === 'login' ? '/suporte/acesso' : '/suporte', request.url),
      303,
    );
  }

  if (acceptWhatsappClick(request)) {
    after(() => recordWhatsappClick(request, topic.id, source));
  }

  return NextResponse.redirect(href, 302);
}
