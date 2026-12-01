import type { ReactNode } from 'react';
import { NavigationPending } from '@/components/ui/navigation-pending';
import { PageLoading } from '@/components/ui/page-loading';
import { PageMain } from '@/components/ui/page-main';
import { AreaFrame } from '@/features/member/components/area-shell';
import { PreferredCourseArea } from '@/features/member/components/area-switcher';
import { MemberSidebar } from '@/features/member/components/member-sidebar';
import { PRODUCTS, ZE_MAURO_PRODUCT } from '@/features/products/catalog';
import { readProductAccess } from '@/features/products/server/access';
import { getStudentExperience } from '@/features/sll/server/experience';

/**
 * A barra do topo do painel da Loja Pronta mora aqui, e não em cada página: ao trocar de página,
 * ela fica parada e só o conteúdo muda (com o esboço de carregamento, no mesmo `<main>` e na
 * mesma largura das páginas, enquanto a página nova não chega). Os passos (a conversa, a marca,
 * a Shopee) têm molduras próprias e ficam fora deste grupo. Sem acesso, nada de moldura: a guarda
 * da página manda pro login (com a volta pra cá) ou pro início.
 */
export default async function LojaProntaPanelLayout({ children }: { children: ReactNode }) {
  const access = await readProductAccess('loja-pronta');
  if (!access) {
    return children;
  }

  const experience = access.products.includes('sll')
    ? await getStudentExperience(access.session.user.id)
    : null;
  const course = experience?.expert === 'ze' ? ZE_MAURO_PRODUCT : PRODUCTS.sll;

  return (
    <PreferredCourseArea course={{ href: course.path, label: course.name }}>
      <AreaFrame
        account={access.session.user}
        memberNavigation={
          <MemberSidebar current="store" hasStore course={experience ? course : undefined} />
        }
      >
        <NavigationPending
          fallback={
            // O mesmo id do <main> das páginas: o "Pular para o conteúdo" do topo cai aqui também.
            <PageMain
              id="area-content"
              tabIndex={-1}
              className="mx-auto w-full max-w-[1040px] pb-12"
            >
              <PageLoading />
            </PageMain>
          }
        >
          {children}
        </NavigationPending>
      </AreaFrame>
    </PreferredCourseArea>
  );
}
