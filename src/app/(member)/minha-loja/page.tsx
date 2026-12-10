import {
  ArrowRightIcon,
  CheckIcon,
  ExternalLinkIcon,
  LifeBuoyIcon,
  LinkIcon,
  LogInIcon,
  ShoppingBagIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { CardHeading } from '@/components/brand/card-heading';
import { Logo } from '@/components/brand/logo';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SHOPEE_SELLER_URL } from '@/config/shopee';
import { PendingSubmit } from '@/features/automatic-store/components/pending-submit';
import { StoreProgressCard } from '@/features/automatic-store/components/store-progress-card';
import {
  AUTOMATIC_STORE_PATH,
  NEEDS_SUPPORT_MESSAGE,
  PUBLISH_AUTHORIZATION_TEXT,
  SETUP_FAILED_MESSAGE,
  shopeeFailureMessage,
  type StoreProgress,
} from '@/features/automatic-store/journey';
import {
  acceptTermsAction,
  chooseNicheAction,
  connectShopeeAction,
} from '@/features/automatic-store/server/actions';
import { listNiches, readCurrentTerms } from '@/features/automatic-store/server/flow';
import { markStoreNoticeSeen, readStoreProgress } from '@/features/automatic-store/server/progress';
import {
  CenteredMemberPage,
  panelCard,
  sectionTitleClass,
} from '@/features/member/components/area-shell';
import { requireProduct } from '@/features/products/server/access';
import { getParam, type SearchParams } from '@/lib/search-params';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Minha loja' };

const ERRORS: Record<string, string> = {
  marcar: 'Marque as duas caixas para continuar.',
  'termos-novos':
    'Os termos do SellBridge mudaram agora há pouco. Leia de novo e marque as caixas.',
  indisponivel: 'Não deu para salvar agora. Espere um minuto e toque de novo.',
  nicho: 'Escolha um dos tipos de loja da lista.',
  ligar:
    'Não deu para abrir a Shopee agora. Espere um minuto e toque em "Ligar minha loja" de novo.',
};

/** A loja automática: uma tela por etapa, sempre com uma ação só. */
export default async function AutomaticStorePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [{ session }, query] = await Promise.all([
    requireProduct('loja-pronta', AUTOMATIC_STORE_PATH),
    searchParams,
  ]);
  const userId = session.user.id;
  const progress = await readStoreProgress(userId);
  if (progress === null) redirect('/loja-pronta');
  if (progress.noticePending) await markStoreNoticeSeen(userId);
  const error = ERRORS[getParam(query.erro) ?? ''] ?? null;

  return (
    <CenteredMemberPage
      account={session.user}
      trail={[{ href: '/', label: 'Início' }]}
      current="Minha loja"
    >
      <div className="flex flex-col gap-6">
        <Logo expression={progress.step === 'live' ? 'celebrate' : 'happy'} compact />
        {error === null ? null : <Alert variant="destructive">{error}</Alert>}
        {progress.step === 'preparing' ? <Preparing /> : null}
        {progress.step === 'needs_support' ? <NeedsSupport /> : null}
        {progress.step === 'confirm_owner' ? <ConfirmOwner /> : null}
        {progress.step === 'terms' ? <Terms /> : null}
        {progress.step === 'niche' ? <Niche /> : null}
        {progress.step === 'shopee' ? (
          <Shopee
            failure={
              progress.connectionStatus === 'failed'
                ? shopeeFailureMessage(progress.connectionFailure)
                : null
            }
          />
        ) : null}
        {progress.step === 'building' ? <Building progress={progress} /> : null}
        {progress.step === 'live' ? <Live shopUrl={progress.shopUrl} /> : null}
        {progress.step === 'failed' ? <Failed /> : null}
      </div>
    </CenteredMemberPage>
  );
}

function StepLabel({ number }: { number: number }) {
  return <p className="text-center text-body text-muted-foreground">Etapa {number} de 3</p>;
}

function Preparing() {
  return (
    <CardHeading
      className="mb-0"
      title="Estamos criando sua conta de vendas"
      description="Leva só alguns minutos. Volte aqui daqui a pouco."
    />
  );
}

function SupportButton() {
  return (
    <Button asChild variant="soft">
      <Link href="/suporte/novo">
        <LifeBuoyIcon aria-hidden="true" />
        Falar com o suporte
      </Link>
    </Button>
  );
}

function NeedsSupport() {
  return (
    <>
      <CardHeading
        className="mb-0"
        title="Sua conta está quase pronta"
        description={NEEDS_SUPPORT_MESSAGE}
      />
      <SupportButton />
    </>
  );
}

// Conta que já existia no SellBridge: só a dona dela libera a loja, entrando lá com a senha dela.
function ConfirmOwner() {
  return (
    <>
      <CardHeading
        className="mb-0"
        title="Você já tem conta no SellBridge"
        description="Entre uma vez com a sua senha de lá para confirmar que é você. Depois você volta para cá e seguimos com a sua loja."
      />
      <div className="flex flex-col gap-2">
        <Button asChild>
          <Link href="/loja-pronta/sellbridge" prefetch={false}>
            <LogInIcon aria-hidden="true" />
            Entrar no SellBridge
          </Link>
        </Button>
        <SupportButton />
      </div>
      <p className="text-center text-body text-muted-foreground">
        Não lembra a senha de lá? Na tela de entrada do SellBridge, toque em "Esqueceu a senha?".
      </p>
    </>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-link underline underline-offset-4"
    >
      {children}
      <span className="sr-only"> (abre em outra aba)</span>
    </a>
  );
}

function CheckField({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl border border-border p-4 text-body text-pretty">
      <input
        type="checkbox"
        name={name}
        value="sim"
        required
        className="mt-1 size-5 shrink-0 accent-primary"
      />
      <span>{children}</span>
    </label>
  );
}

async function Terms() {
  const terms = await readCurrentTerms().catch(() => null);
  if (terms === null) {
    return (
      <>
        <CardHeading
          className="mb-0"
          title="Antes de montar sua loja"
          description="Não deu para abrir os termos agora. Espere um minuto e recarregue a página."
        />
        <Button asChild variant="soft">
          <Link href={AUTOMATIC_STORE_PATH}>Tentar de novo</Link>
        </Button>
      </>
    );
  }

  return (
    <form action={acceptTermsAction} className="flex flex-col gap-6">
      <StepLabel number={1} />
      <CardHeading
        className="mb-0"
        title="Nós montamos e publicamos sua loja"
        description="Você escolhe o tipo de loja e liga sua conta da Shopee. O resto é com a gente: produtos, fotos e preços."
      />
      <input type="hidden" name="termsVersion" value={terms.version} />
      <section aria-labelledby="aceite" className={cn(panelCard, 'gap-3')}>
        <h2 id="aceite" className={sectionTitleClass}>
          Para continuar, marque as duas caixas
        </h2>
        <CheckField name="terms">
          Li e aceito os <ExternalLink href={terms.url}>termos de uso do SellBridge</ExternalLink> e
          a <ExternalLink href="/privacidade">política de privacidade da Loja Pronta</ExternalLink>.
        </CheckField>
        <CheckField name="authorize">
          {PUBLISH_AUTHORIZATION_TEXT}
          <span className="mt-1 block text-muted-foreground">
            Você pode mudar ou pausar a loja quando quiser, em "Minhas vendas".
          </span>
        </CheckField>
      </section>
      <PendingSubmit pendingText="Salvando...">Aceitar e continuar</PendingSubmit>
    </form>
  );
}

async function Niche() {
  const niches = await listNiches();
  if (niches.length === 0) {
    return (
      <>
        <CardHeading
          className="mb-0"
          title="Os tipos de loja estão sendo preparados"
          description="Volte aqui mais tarde. Avisamos quando estiver pronto."
        />
        <SupportButton />
      </>
    );
  }

  return (
    <form action={chooseNicheAction} className="flex flex-col gap-6">
      <StepLabel number={2} />
      <CardHeading
        className="mb-0"
        title="Que tipo de loja você quer?"
        description="Escolha um. Nós escolhemos os produtos certos para esse tipo."
      />
      <fieldset className={cn(panelCard, 'gap-3')}>
        <legend className="sr-only">Tipo de loja</legend>
        {niches.map((niche, index) => (
          <label
            key={niche}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-border p-4 text-body has-checked:border-primary"
          >
            <input
              type="radio"
              name="niche"
              value={niche}
              required
              defaultChecked={index === 0}
              className="size-5 shrink-0 accent-primary"
            />
            {niche}
          </label>
        ))}
      </fieldset>
      <PendingSubmit pendingText="Salvando...">Escolher este tipo</PendingSubmit>
    </form>
  );
}

const SHOPEE_STEPS = [
  'Abra sua conta de vendedora na Shopee, no seu nome. Se já tem, pule esta parte.',
  'Volte aqui e toque em "Ligar minha loja".',
  'Na Shopee, entre na sua conta e toque em "Autorizar". Você volta para cá sozinha.',
];

function Shopee({ failure }: { failure: string | null }) {
  return (
    <form action={connectShopeeAction} className="flex flex-col gap-6">
      <StepLabel number={3} />
      <CardHeading
        className="mb-0"
        title="Sua loja na Shopee"
        description="Ligue sua conta da Shopee para nós publicarmos os produtos nela."
      />
      {failure === null ? null : <Alert variant="destructive">{failure}</Alert>}
      <section aria-labelledby="como-ligar" className={cn(panelCard, 'gap-3')}>
        <h2 id="como-ligar" className={sectionTitleClass}>
          Como fazer
        </h2>
        <ol className="flex flex-col gap-3">
          {SHOPEE_STEPS.map((item, index) => (
            <li key={item} className="flex gap-3 text-body text-pretty">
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
        <Button asChild variant="soft">
          <a href={SHOPEE_SELLER_URL} target="_blank" rel="noreferrer">
            Abrir o cadastro da Shopee
            <ExternalLinkIcon aria-hidden="true" />
            <span className="sr-only"> (abre em outra aba)</span>
          </a>
        </Button>
      </section>
      <PendingSubmit pendingText="Abrindo a Shopee...">Ligar minha loja</PendingSubmit>
    </form>
  );
}

function Building({ progress }: { progress: StoreProgress }) {
  return (
    <>
      <CardHeading
        className="mb-0"
        title="Estamos montando sua loja"
        description="Os produtos vão aparecendo na Shopee um por um. Leva alguns minutos."
      />
      <section aria-label="Produtos da sua loja" className={cn(panelCard, 'gap-3')}>
        <StoreProgressCard initial={progress} inline />
      </section>
    </>
  );
}

function Live({ shopUrl }: { shopUrl: string | null }) {
  return (
    <>
      <CardHeading
        className="mb-0"
        title="Sua loja está no ar"
        description="Os produtos já estão na Shopee. Agora é divulgar e acompanhar as vendas."
      />
      <ul className={cn(panelCard, 'gap-3')}>
        {['Conta ligada', 'Produtos publicados', 'Pronta para vender'].map((item) => (
          <li key={item} className="flex gap-3 text-body">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-progress" />
            {item}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <Button asChild>
          <Link href="/loja-pronta/sellbridge" prefetch={false}>
            <ShoppingBagIcon aria-hidden="true" />
            Abrir minhas vendas
          </Link>
        </Button>
        {shopUrl === null ? null : (
          <Button asChild variant="soft">
            <a href={shopUrl} target="_blank" rel="noreferrer">
              <LinkIcon aria-hidden="true" />
              Ver minha loja na Shopee
              <span className="sr-only"> (abre em outra aba)</span>
            </a>
          </Button>
        )}
      </div>
    </>
  );
}

function Failed() {
  return (
    <>
      <CardHeading
        className="mb-0"
        title="Sua loja ainda não foi publicada"
        description={SETUP_FAILED_MESSAGE}
      />
      <SupportButton />
      <Button asChild variant="ghost">
        <Link href="/">
          Voltar ao início
          <ArrowRightIcon aria-hidden="true" />
        </Link>
      </Button>
    </>
  );
}
