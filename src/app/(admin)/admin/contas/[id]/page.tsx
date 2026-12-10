import { getAccessValidity } from '@/features/products/server/access-validity';
import { accessValidityLabel, formatAccessDate } from '@/features/products/access-validity';
import { getAccountManualGrants } from '@/features/admin/server/manual-access-review';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { AdminPage } from '@/features/admin/components/admin-shell';
import {
  AccountBlockForm,
  AccountDetailsForm,
  AccountPasswordResetForm,
  AccountProgressResetForm,
  AccountSessionsForm,
  AccountTemporaryPasswordForm,
} from '@/features/admin/components/account-forms';
import { ProductAccessManager } from '@/features/admin/components/product-access-manager';
import { hasAdminRole, isStudentRole } from '@/features/admin/access';
import { productLabel } from '@/features/admin/account-labels';
import { requireAdmin } from '@/features/admin/server/access';
import { ImpersonateButton } from '@/features/staff/components/impersonate-button';
import { hasStaffPermission } from '@/features/staff/staff-access';
import { visitRefusalReason } from '@/features/staff/visit-target';
import { getAccount } from '@/features/admin/server/accounts';
import { RESET_LINK_TTL_HOURS } from '@/config/auth';
import { getLastPresence } from '@/features/admin/server/online';
import { deviceDetails } from '@/features/presence/device';
import { formatLastSeen, isOnline } from '@/features/presence/presence';

export const metadata: Metadata = { title: 'Conta · Administração' };

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

/** Uma conta: cada coisa que dá pra mudar num cartão próprio, com o resumo ao lado. */
const CREATED_NOTICES: Record<string, string> = {
  email: `Conta criada. Enviamos um email com o link para ela criar a senha (o link vale ${RESET_LINK_TTL_HOURS} hora).`,
  senha:
    'Conta criada com a senha temporária. Passe a senha pra ela; no primeiro acesso, ela cria outra.',
  'sem-email':
    'Conta criada, mas o email com o link não saiu. Peça para ela usar "Esqueci minha senha" na tela de entrar.',
};

export default async function AdminAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ criada?: string }>;
}) {
  const { id } = await params;
  const { criada } = await searchParams;
  const createdNotice = criada ? CREATED_NOTICES[criada] : undefined;
  const session = await requireAdmin(`/admin/contas/${id}`);
  // As quatro leituras não dependem umas das outras: saem juntas.
  const [validity, manualGrants, data, { now, presence }] = await Promise.all([
    getAccessValidity(id),
    getAccountManualGrants(id),
    getAccount(id),
    getLastPresence(id),
  ]);
  if (!data) notFound();
  const lastSeen = presence
    ? `${isOnline(presence.lastSeenAt, now) ? 'Online agora' : formatLastSeen(presence.lastSeenAt, now)} · ${[
        presence.area,
        presence.page,
        presence.lessonTitle,
      ]
        .filter(Boolean)
        .join(' · ')}`
    : 'Ainda não abriu as áreas';
  const { account, products, storePhase, sessions } = data;
  // A própria conta não aparece com bloquear/desconectar: seria se trancar fora do painel.
  const isSelf = account.id === session.user.id;
  const status = account.banned
    ? `Bloqueada${account.banReason ? ` · ${account.banReason}` : ''}`
    : 'Ativa';

  return (
    <AdminPage
      backLink={{ href: '/admin/contas', label: 'Todas as contas' }}
      title={account.name}
      intro={account.email}
    >
      {createdNotice ? (
        // Logo depois de criar: diz como ela vai entrar. Some ao navegar (vem só do endereço).
        <output className="block rounded-2xl bg-progress/15 px-5 py-4 text-body text-foreground forced-colors:border forced-colors:border-[CanvasText]">
          {createdNotice}
        </output>
      ) : null}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col gap-6">
          <section aria-labelledby="account-details" className={`${panelCard} gap-5`}>
            <h2 className="text-title font-semibold text-foreground" id="account-details">
              Dados da conta
            </h2>
            <AccountDetailsForm
              admin={hasAdminRole(account.role)}
              credentialVersion={account.credentialVersion}
              email={account.email}
              id={account.id}
              mustChangePassword={account.mustChangePassword ?? false}
              name={account.name}
              preferredName={account.preferredName}
            />
          </section>

          <section aria-labelledby="account-products" className={`${panelCard} gap-5`}>
            <div>
              <h2 className="text-title font-semibold text-foreground" id="account-products">
                Produtos
              </h2>
              <p className="mt-2 text-body text-muted-foreground">
                Cada alteração fica no histórico de Acessos das alunas.
              </p>
            </div>
            {/* Recomeça quando o email muda: o campo já preenchido não acompanharia sozinho. */}
            {manualGrants.map((grant) => (
              <p className="text-body text-muted-foreground" key={grant.product}>
                {productLabel(grant.product)} · Liberação manual:{' '}
                {grant.expiresAt
                  ? `até ${formatAccessDate(grant.expiresAt)}`
                  : 'sem vencimento — confira a compra e defina o prazo abaixo'}
              </p>
            ))}
            <ProductAccessManager email={account.email} key={account.email} />
          </section>
        </div>
        {/* No computador, o resumo e o acesso ficam ao lado, à vista enquanto edita. */}
        <div className="flex flex-col gap-6 xl:sticky xl:top-10">
          <section aria-labelledby="account-summary" className={`${panelCard} gap-4`}>
            <h2 className="text-title font-semibold text-foreground" id="account-summary">
              Resumo
            </h2>
            <dl className="grid gap-x-6 gap-y-2 text-body sm:grid-cols-[auto_1fr] xl:grid-cols-1">
              <dt className="text-muted-foreground">Situação</dt>
              <dd className="mb-2 text-foreground sm:mb-0 xl:mb-2">{status}</dd>
              <dt className="text-muted-foreground">Último acesso</dt>
              <dd className="mb-2 text-foreground sm:mb-0 xl:mb-2">{lastSeen}</dd>
              <dt className="text-muted-foreground">Função</dt>
              <dd className="mb-2 text-foreground sm:mb-0 xl:mb-2">
                {hasAdminRole(account.role) ? 'Admin' : 'Aluna'}
              </dd>
              <dt className="text-muted-foreground">Produtos</dt>
              <dd className="mb-2 text-foreground sm:mb-0 xl:mb-2">
                {products.length
                  ? products
                      .map(
                        (item) =>
                          `${productLabel(item.product)} · ${validity.byProduct[item.product] ? accessValidityLabel(validity.byProduct[item.product]!, validity.checkedAt) : 'Prazo indisponível'}`,
                      )
                      .join(', ')
                  : 'Nenhum'}
              </dd>
              <dt className="text-muted-foreground">Fase da loja</dt>
              {/* O número e o atalho um embaixo do outro: lado a lado, o botão grudava no texto. */}
              <dd className="mb-2 flex flex-col items-start gap-2 text-foreground sm:mb-0 xl:mb-2">
                <span>{storePhase ? `${storePhase} de 7` : 'Ainda não começou'}</span>
                <Button asChild size="inline" variant="soft" className="w-fit px-4">
                  <Link href={`/admin/contas/${encodeURIComponent(account.id)}/etapa`}>
                    <Eye aria-hidden="true" />
                    Ver etapa atual
                  </Link>
                </Button>
              </dd>
              <dt className="text-muted-foreground">Sessões abertas</dt>
              <dd className="mb-2 text-foreground sm:mb-0 xl:mb-2">{sessions}</dd>
              <dt className="text-muted-foreground">Criada em</dt>
              <dd className="text-foreground">{dateFormat.format(account.createdAt)}</dd>
            </dl>
            {hasStaffPermission(session.user.role, 'support.impersonate') ? (
              <ImpersonateButton
                userId={account.id}
                name={account.preferredName?.trim() || account.name}
                back={`/admin/contas/${encodeURIComponent(account.id)}`}
                refusal={visitRefusalReason(account, session.user.id)}
              />
            ) : null}
          </section>

          {presence?.device ? (
            <section aria-labelledby="account-device" className={`${panelCard} gap-4`}>
              <div>
                <h2 className="text-title font-semibold text-foreground" id="account-device">
                  Aparelho
                </h2>
                <p className="mt-1 text-body text-muted-foreground">
                  O que o navegador contou no último acesso.
                </p>
              </div>
              <dl className="grid gap-x-6 gap-y-2 text-body sm:grid-cols-[auto_1fr]">
                {deviceDetails(presence.device, presence.deviceClient).map(([term, value]) => (
                  <div className="contents" key={term}>
                    <dt className="text-muted-foreground">{term}</dt>
                    <dd className="mb-2 break-words text-foreground sm:mb-0">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {isSelf ? null : (
            <section aria-labelledby="account-security" className={`${panelCard} gap-5`}>
              <div>
                <h2 className="text-title font-semibold text-foreground" id="account-security">
                  Acesso à plataforma
                </h2>
                <p className="mt-2 text-body text-muted-foreground">
                  Bloquear desconecta a conta e impede que ela entre de novo até ser desbloqueada.
                </p>
              </div>
              {isStudentRole(account.role) ? <AccountPasswordResetForm id={account.id} /> : null}
              {isStudentRole(account.role) && !account.banned && account.emailVerified ? (
                <AccountTemporaryPasswordForm
                  id={account.id}
                  credentialVersion={account.credentialVersion}
                />
              ) : null}
              <AccountSessionsForm id={account.id} />
              <AccountBlockForm blocked={account.banned ?? false} id={account.id} />
            </section>
          )}

          {!isSelf && isStudentRole(account.role) ? (
            <section aria-labelledby="account-progress" className={`${panelCard} gap-5`}>
              <div>
                <h2 className="text-title font-semibold text-foreground" id="account-progress">
                  Progresso
                </h2>
                <p className="mt-2 text-body text-muted-foreground">
                  Zerar faz a aluna começar a loja e as aulas do início.
                </p>
              </div>
              <AccountProgressResetForm id={account.id} />
            </section>
          ) : null}
        </div>
      </div>
    </AdminPage>
  );
}
