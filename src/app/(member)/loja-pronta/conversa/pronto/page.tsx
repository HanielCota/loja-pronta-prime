import { ArrowRightIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { CardHeading } from '@/components/brand/card-heading';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { logoMessage } from '@/features/brand/logo-status';
import { nextStepAfterBrand } from '@/features/brand/next-step';
import { getBrand } from '@/features/brand/server/brand';
import { BRAND_PATH } from '@/features/brand/steps';
import { getStorePhase } from '@/features/loja-pronta/server/store';
import { getOnboarding } from '@/features/loja-pronta/server/conversation';
import { CONVERSATION_PATH, DONE_PATH } from '@/features/loja-pronta/steps';
import { formatWhatsapp } from '@/features/loja-pronta/whatsapp';
import {
  CenteredMemberPage,
  sectionTitleClass,
  panelCard,
} from '@/features/member/components/area-shell';
import { greetingName } from '@/features/products/names';
import { requireProduct } from '@/features/products/server/access';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Respostas enviadas',
};

/** Fim da conversa: a marca já saiu pronta (o logo chega em seguida) e a loja segue pra Shopee. */
export default async function ConversationDonePage() {
  const { session } = await requireProduct('loja-pronta', DONE_PATH);
  const [{ completedAt, whatsapp }, brand, phase] = await Promise.all([
    getOnboarding(session.user.id),
    getBrand(session.user.id),
    getStorePhase(session.user.id),
  ]);
  if (!completedAt) redirect(CONVERSATION_PATH);
  const exhausted = brand.logoStatus === 'exhausted';
  const name = greetingName(session.user);
  const after = nextStepAfterBrand(phase);

  const next: ReactNode[] = [
    brand.name ? (
      <>
        O nome da sua loja é <strong className="font-semibold">{brand.name}</strong>. O texto da
        loja também está pronto.
      </>
    ) : (
      'O nome e o texto da sua loja ficam prontos em instantes.'
    ),
    logoMessage[brand.logoStatus],
    after.text,
  ];

  return (
    <CenteredMemberPage
      account={session.user}
      trail={[
        { href: '/', label: 'Início' },
        { href: '/loja-pronta', label: 'Loja Pronta' },
      ]}
      current="Respostas enviadas"
    >
      <div className="flex flex-col gap-6">
        <Logo expression="happy" compact />
        <CardHeading
          className="mb-0"
          title={
            exhausted
              ? 'Suas respostas estão salvas.'
              : name
                ? `Pronto, ${name}! Sua marca está saindo.`
                : 'Pronto! Sua marca está saindo.'
          }
          description={
            exhausted
              ? 'Fale com o suporte para concluir o logo da sua loja.'
              : 'Com as suas respostas, a plataforma criou a marca da sua loja sozinha. Você não precisa escolher nada.'
          }
        />
      </div>
      <section aria-labelledby="proximos-passos" className={cn(panelCard, 'gap-3')}>
        <h2 id="proximos-passos" className={sectionTitleClass}>
          O que acontece agora
        </h2>
        <ol className="flex flex-col gap-2">
          {next.map((item, index) => (
            <li key={index} className="flex gap-3 text-body text-pretty">
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-link forced-colors:border forced-colors:border-[CanvasText]"
              >
                {index + 1}
              </span>
              <span className="pt-0.5">{item}</span>
            </li>
          ))}
        </ol>
        {whatsapp ? (
          <p className="text-body text-pretty text-muted-foreground">
            Seu WhatsApp salvo:{' '}
            <strong className="font-semibold whitespace-nowrap">{formatWhatsapp(whatsapp)}</strong>.{' '}
            Os avisos automáticos estão em breve.
          </p>
        ) : null}
      </section>
      <div className="flex flex-col gap-2">
        <Button asChild>
          <Link href={after.href}>
            {after.label}
            <ArrowRightIcon aria-hidden="true" />
          </Link>
        </Button>
        {exhausted ? (
          <Button asChild variant="soft">
            <Link href="/perfil#suporte">Falar com o suporte</Link>
          </Button>
        ) : null}
        <Button asChild variant="ghost">
          <Link href={BRAND_PATH}>Ver minha marca</Link>
        </Button>
      </div>
    </CenteredMemberPage>
  );
}
