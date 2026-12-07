import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { SllFlashMessage } from '@/features/sll/components/sll-flash-message';
import { SllPage } from '@/features/sll/sll-area-shell';
import { requireProduct } from '@/features/products/server/access';
import { SHOPEE_SELLER_URL } from '@/config/shopee';
import { canUseShopee, getShopeeResultMessage } from '@/features/shopee/authorization';
import { ShopeeAuthorizationForm } from '@/features/shopee/components/authorization-form';
import { ManualConnectionForm } from '@/features/shopee/components/manual-connection-form';
import { disconnectShopee } from '@/features/shopee/server/actions';
import { getShopeeConfiguration } from '@/features/shopee/server/client';
import { getShopeeStatus } from '@/features/shopee/server/connection';
import { getParam, type SearchParams } from '@/lib/search-params';
import { ConfirmAction } from '@/features/staff/components/confirm-action';
import { getStudentExperience } from '@/features/sll/server/experience';
import { ZeCourseShell } from '@/features/ze-mauro/components/course-shell';
import { getZeCourse } from '@/features/ze-mauro/server/catalog';
import { SLL_STORE_CONNECT_PATH } from '@/features/shopee/entry';

export const metadata: Metadata = { title: 'Conexão com a Shopee · SLL' };

/**
 * A conexão com a Shopee vale pros dois cursos do SLL. Quem tem o curso da Pri vê a tela dentro do
 * SLL; quem comprou só pelo Zé vê a mesma tela com o menu do curso dele, sem passar pelas páginas
 * da Pri.
 */
export default async function SllConnectPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { session, products } = await requireProduct('sll', SLL_STORE_CONNECT_PATH, null);
  const { allowed } = await getStudentExperience(session.user.id);
  const zeOnly = !allowed.includes('pri');
  const config = getShopeeConfiguration();
  const enabled = canUseShopee(config, session.user.id, session.user.role);
  const status = config
    ? await getShopeeStatus(session.user.id, config)
    : { connected: false as const, saved: false as const };
  const connected = enabled && status.connected;
  const result = getParam((await searchParams).resultado);
  const environment = config?.SHOPEE_ENVIRONMENT;
  const sandbox = environment === 'sandbox';
  const message = getShopeeResultMessage(result, connected, environment);
  const replacing = result === 'disconnected' && !status.saved;
  const connectLabel = replacing ? 'Conectar outra loja' : undefined;
  const title = status.saved ? 'Gerenciar conexão com a Shopee' : 'Conecte sua loja';
  const content = (
    <>
      {!status.saved && !replacing ? (
        <section className={panelCard} aria-labelledby="seller-registration">
          <h2 id="seller-registration" className="text-title font-semibold">
            Primeiro, o cadastro de vendedora
          </h2>
          <p className="text-body text-muted-foreground">
            Complete seu cadastro na Central do Vendedor da Shopee. Se você já tem loja, pode seguir
            para a autorização abaixo. Esse passo faz parte do seu curso e não exige comprar a Loja
            Pronta.
          </p>
          <Button asChild variant="soft">
            <a href={SHOPEE_SELLER_URL} target="_blank" rel="noreferrer">
              Abrir a Central do Vendedor<span className="sr-only"> (abre em outra aba)</span>
            </a>
          </Button>
        </section>
      ) : null}
      <section className={panelCard} aria-labelledby="store-authorization">
        <h2 id="store-authorization" className="text-title font-semibold">
          {connected
            ? sandbox
              ? 'Loja de teste conectada'
              : 'Loja conectada'
            : status.saved
              ? 'Confira a conexão da sua loja'
              : enabled
                ? 'Autorize o acesso à sua loja'
                : 'Conexão em preparação'}
        </h2>
        <p className="text-body text-muted-foreground">
          {connected
            ? sandbox
              ? `A loja de teste ${status.shopId} está autorizada na Shopee.`
              : `A loja ${status.shopId} está autorizada. Essa conexão é compartilhada com a Loja Pronta quando você tem os dois produtos.`
            : status.saved
              ? `A loja ${status.shopId} ainda está registrada aqui. Para reconectar ou trocar de loja, desconecte esta primeiro.`
              : 'A autorização acontece no site da Shopee. Sua senha fica com você. Você confere as permissões e pode revogar o acesso na Central do Vendedor.'}
        </p>
        {message && result ? (
          <SllFlashMessage
            message={message}
            failed={!['connected', 'sandbox', 'disconnected'].includes(result)}
          />
        ) : null}
        {enabled && !status.saved ? (
          config?.SHOPEE_CALLBACK_MODE === 'manual' ? (
            <ManualConnectionForm origin="sll" sandbox={sandbox} connectLabel={connectLabel} />
          ) : (
            <ShopeeAuthorizationForm origin="sll" sandbox={sandbox} connectLabel={connectLabel} />
          )
        ) : null}
        {status.saved ? (
          <ConfirmAction
            label="Desconectar desta plataforma"
            title={`Desconectar a loja ${status.shopId}?`}
            description="A plataforma perde o acesso a esta loja no SLL e na Loja Pronta. Sua loja continua na Shopee. Depois, você pode conectar outra loja."
            variant="soft"
            cancelLabel="Manter conexão"
          >
            <form action={disconnectShopee}>
              <input type="hidden" name="origin" value="sll" />
              <input type="hidden" name="authorizationId" value={status.authorizationId} />
              <Button
                type="submit"
                variant="destructive"
                size="inline"
                className="px-4 whitespace-normal hover:bg-destructive-soft hover:underline"
              >
                Confirmar desconexão
              </Button>
            </form>
          </ConfirmAction>
        ) : null}
        {!enabled ? (
          <p className="text-body text-muted-foreground">
            A conexão estará disponível quando a configuração e a validação da integração forem
            concluídas.
          </p>
        ) : null}
        <Button asChild variant="soft">
          {zeOnly ? (
            <Link href="/ze-mauro">Voltar ao curso</Link>
          ) : (
            <Link href="/sll/plano">Ir para meu plano</Link>
          )}
        </Button>
      </section>
    </>
  );

  if (zeOnly) {
    const { course, hasPri, preview } = await getZeCourse(SLL_STORE_CONNECT_PATH);
    return (
      <ZeCourseShell
        account={session.user}
        hasChoice={products.length > 1}
        hasStore={products.includes('loja-pronta')}
        hasPri={hasPri}
        preview={preview}
        inStore
        stages={course?.stages.flatMap((stage) => stage.modules) ?? []}
        product="Curso Zé Mauro"
        title={title}
      >
        {content}
      </ZeCourseShell>
    );
  }

  return (
    <SllPage
      hasChoice={products.length > 1}
      title={title}
      backLink={{ href: '/sll/minhas-lojas', label: 'Voltar para minhas lojas' }}
    >
      {content}
    </SllPage>
  );
}
