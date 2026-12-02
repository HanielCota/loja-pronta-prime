import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { env } from '@/config/env';
import { panelCard } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { ASSISTANT_GUIDES } from '@/features/sll/tools/catalog';
import { RepresentativeForm } from '@/features/sll/tools/components/representative-form';
import { getRepresentativeHistory } from '@/features/sll/tools/server/representative-chat';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = Object.hasOwn(ASSISTANT_GUIDES, slug) ? ASSISTANT_GUIDES[slug] : undefined;
  return { title: guide ? `${guide.title} · SLL` : 'Assistentes · SLL' };
}

export default async function AssistantPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ resultado?: string }>;
}) {
  const [{ slug }, { resultado }] = await Promise.all([params, searchParams]);
  const guide = Object.hasOwn(ASSISTANT_GUIDES, slug) ? ASSISTANT_GUIDES[slug] : undefined;
  if (!guide) {
    notFound();
  }

  const { products, session } = await requireSllResourceAccess(`/sll/recursos/assistentes/${slug}`);
  const resources = await getSllPublishedResources();
  const resource = resources.find((item) => item.slug === slug);
  if (!resource?.destination) {
    notFound();
  }

  const history = session.session.impersonatedBy
    ? []
    : await getRepresentativeHistory(session.user.id, slug);
  return (
    <SllPage
      hasChoice={products.length > 1}
      title={resource.title}
      intro="Escreva sua dúvida ou envie um print do produto. Você pode voltar a esta conversa pelo SLL."
      backLink={{ href: '/sll/recursos', label: 'Voltar aos recursos' }}
    >
      <section className={cn(panelCard, 'gap-4')} aria-labelledby="representative-conversation">
        <h2 id="representative-conversation" className="text-headline font-semibold">
          Sua conversa
        </h2>
        {history.length ? (
          <ol className="flex flex-col gap-4" aria-label="Mensagens recentes">
            {history.map((turn, index) => (
              <li
                key={turn.id}
                id={index === history.length - 1 ? 'representative-latest-answer' : undefined}
                className="flex scroll-mt-6 flex-col gap-3 border-b border-border pb-4"
              >
                <div className="flex flex-col gap-1 rounded-2xl bg-muted p-4">
                  <p className="text-body font-semibold">Você</p>
                  {turn.message ? (
                    <p className="text-body wrap-anywhere whitespace-pre-wrap">{turn.message}</p>
                  ) : null}
                  {turn.hasImage ? (
                    <p className="text-sm text-muted-foreground">Print do produto enviado</p>
                  ) : null}
                </div>
                {turn.answer ? (
                  <div className="flex flex-col gap-1 px-4">
                    <p className="text-body font-semibold">{resource.title}</p>
                    <p className="text-body wrap-anywhere whitespace-pre-wrap">{turn.answer}</p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {turn.status === 'pending'
                      ? 'Resposta em andamento. Volte em instantes.'
                      : 'Esta mensagem ficou sem resposta.'}
                  </p>
                )}
              </li>
            ))}
          </ol>
        ) : null}
        {resultado === 'sem-resposta' ? (
          <p role="alert" className="text-sm text-destructive">
            A resposta falhou. Envie a pergunta novamente quando puder.
          </p>
        ) : null}
        {env.OPENAI_API_KEY && !session.session.impersonatedBy ? (
          <RepresentativeForm representative={slug} requestId={crypto.randomUUID()} />
        ) : (
          <p className="text-body text-muted-foreground">
            {session.session.impersonatedBy
              ? 'O envio de mensagens está pausado durante a visita à conta.'
              : 'A conversa no SLL estará disponível em breve.'}
          </p>
        )}
      </section>
      <section className={cn(panelCard, 'gap-4')}>
        <h2 className="text-headline font-semibold text-foreground">Dicas para conversar</h2>
        <ol className="ml-6 list-decimal space-y-3 text-body text-foreground">
          {guide.instructions.map((instruction) => (
            <li key={instruction}>{instruction}</li>
          ))}
        </ol>
        <label htmlFor="assistant-prompt" className="text-body font-semibold text-foreground">
          Texto para você copiar e completar
        </label>
        <Textarea id="assistant-prompt" readOnly defaultValue={guide.prompt} className="min-h-44" />
        <p className="text-sm text-muted-foreground">
          Troque as partes entre colchetes pelas informações da sua loja. Para criar ou editar uma
          imagem, abra a ferramenta no ChatGPT em outra aba. O ChatGPT pode pedir que você entre na
          conta.
        </p>
        <Button asChild variant="soft" size="inline" className="self-start">
          <a href={resource.destination} target="_blank" rel="noreferrer">
            {resource.buttonLabel ?? 'Abrir no ChatGPT'}
            <ArrowUpRight aria-hidden="true" />
            <span className="sr-only"> (abre em outra aba)</span>
          </a>
        </Button>
      </section>
    </SllPage>
  );
}
