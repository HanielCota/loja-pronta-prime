import { ArrowRightIcon, DownloadIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CardHeading } from '@/components/brand/card-heading';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { Button } from '@/components/ui/button';
import { logoMessage } from '@/features/brand/logo-status';
import { nextStepAfterBrand } from '@/features/brand/next-step';
import { getBrand } from '@/features/brand/server/brand';
import { BRAND_PATH, brandLogoSrc, LOGO_DOWNLOAD_PATH } from '@/features/brand/steps';
import { getOnboarding } from '@/features/loja-pronta/server/conversation';
import { getStorePhase } from '@/features/loja-pronta/server/store';
import {
  CenteredMemberPage,
  panelCard,
  sectionTitleClass,
} from '@/features/member/components/area-shell';
import { greetingName } from '@/features/products/names';
import { requireProduct } from '@/features/products/server/access';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Sua marca',
};

/** Enquanto o logo não chega, a página se atualiza sozinha (a IA leva de 15 s a 2 min). */
const REFRESH_MS = 10_000;

/** A atualização só continua enquanto o logo ainda pode ficar pronto automaticamente. */
export default async function BrandPage() {
  const { session } = await requireProduct('loja-pronta', BRAND_PATH);
  const userId = session.user.id;
  const [onboarding, brand, phase] = await Promise.all([
    getOnboarding(userId),
    getBrand(userId),
    getStorePhase(userId),
  ]);
  if (!onboarding.completedAt || !brand.completedAt || !brand.name) redirect('/loja-pronta');
  const exhausted = brand.logoStatus === 'exhausted';
  const name = greetingName(session.user);
  const next = nextStepAfterBrand(phase);

  return (
    <CenteredMemberPage
      account={session.user}
      trail={[
        { href: '/', label: 'Início' },
        { href: '/loja-pronta', label: 'Loja Pronta' },
      ]}
      current="Sua marca"
    >
      <div className="flex flex-col items-center gap-6">
        {brand.logoImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={brandLogoSrc(brand)}
            alt={`Logo da loja ${brand.name}`}
            width={220}
            height={220}
            className="size-52 rounded-3xl border border-border bg-card shadow-card"
          />
        ) : (
          <output className="grid min-h-52 w-52 place-items-center rounded-3xl border border-dashed border-border bg-card p-6 text-center text-body text-pretty text-muted-foreground shadow-card">
            {logoMessage[brand.logoStatus]}
            {exhausted ? null : <AutoRefresh everyMs={REFRESH_MS} />}
          </output>
        )}
        <CardHeading
          className="mb-0"
          title={name ? `Esta é a sua marca, ${name}!` : 'Esta é a sua marca!'}
          description={
            brand.logoImage
              ? 'A plataforma criou tudo sozinha, com as suas respostas.'
              : exhausted
                ? 'O nome e o texto estão salvos. Fale com o suporte para concluir o logo.'
                : 'O nome e o texto já estão prontos. O logo vai aparecer aqui quando ficar pronto.'
          }
        />
        {exhausted ? (
          <Button asChild variant="soft">
            <Link href="/perfil#suporte">Falar com o suporte</Link>
          </Button>
        ) : null}
      </div>
      <section aria-labelledby="marca-dados" className={cn(panelCard, 'gap-3')}>
        <h2 id="marca-dados" className="sr-only">
          Dados da marca
        </h2>
        <dl className="flex flex-col gap-4 text-body">
          <div className="flex flex-col gap-1">
            <dt className="text-muted-foreground">Nome da loja</dt>
            <dd className="font-semibold wrap-anywhere">{brand.name}</dd>
          </div>
          {brand.description ? (
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">Texto da loja</dt>
              <dd className="text-pretty wrap-anywhere whitespace-pre-line">{brand.description}</dd>
            </div>
          ) : null}
        </dl>
      </section>
      {brand.logoImage ? (
        <div className="flex flex-col gap-2">
          <Button asChild variant="soft">
            <a href={LOGO_DOWNLOAD_PATH} download>
              <DownloadIcon aria-hidden="true" />
              Baixar meu logo
            </a>
          </Button>
          <Button asChild variant="soft">
            <Link href="/loja-pronta/marca/banners">Preparar meus banners</Link>
          </Button>
        </div>
      ) : null}
      <section aria-labelledby="proximo-passo" className={cn(panelCard, 'gap-3')}>
        <h2 id="proximo-passo" className={sectionTitleClass}>
          {next.title}
        </h2>
        <p className="text-body text-pretty text-muted-foreground">{next.text}</p>
      </section>
      <Button asChild>
        <Link href={next.href}>
          {next.label}
          <ArrowRightIcon aria-hidden="true" />
        </Link>
      </Button>
    </CenteredMemberPage>
  );
}
