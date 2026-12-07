import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hasAdminRole } from '@/features/admin/access';
import { requireAdmin } from '@/features/admin/server/access';
import { readStaffFrameSession } from '@/features/staff/server/staff-guard';
import { LearningContentTree } from '@/features/admin/components/learning-content-tree';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { AdminLiveOverview } from '@/features/admin/components/admin-live-overview';
import { getOnlineStudents } from '@/features/admin/server/online';
import { getAdminOverview } from '@/features/admin/server/overview';
import {
  getAdminLearningContent,
  getArchivedLearningContent,
} from '@/features/admin/server/learning-content';

const contentAreas = {
  welcome: {
    kind: 'welcome',
    title: 'Comece aqui',
    intro: 'Organize as primeiras aulas e os materiais de boas-vindas do SLL.',
  },
  method: {
    kind: 'method',
    title: 'Método SLL',
    intro: 'Organize as etapas, os módulos e as aulas do método.',
  },
  courses: {
    kind: 'complementary_course',
    title: 'Cursos complementares',
    intro: 'Gerencie as aulas dos cursos extras do SLL e do curso do Zé Mauro.',
  },
} as const;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ area?: string }>;
}): Promise<Metadata> {
  const { area } = await searchParams;

  if (area === 'welcome' || area === 'method' || area === 'courses') {
    return { title: `${contentAreas[area].title} · Administração` };
  }

  return { title: 'Painel administrativo' };
}

/**
 * Sem `area`, a visão geral do painel (números e o que mudou por último). Com `area`, a estrutura
 * do conteúdo daquela área e o estado de publicação.
 */
export default async function AdminHomePage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string }>;
}) {
  // Former ticket staff use the same WhatsApp contacts as members.
  const staff = await readStaffFrameSession();

  if (staff && !hasAdminRole(staff.user.role)) {
    redirect('/perfil#suporte');
  }

  await requireAdmin();
  const { area } = await searchParams;
  if (area !== 'welcome' && area !== 'method' && area !== 'courses') {
    const [overview, { now, rows: online, total: onlineTotal }] = await Promise.all([
      getAdminOverview(),
      getOnlineStudents('preview'),
    ]);
    return (
      <AdminPage
        centerActions
        title="Visão geral"
        intro="Acompanhe as contas, os acessos e as compras da plataforma."
        actions={
          <Button asChild className="sm:w-auto">
            <Link href="/admin/contas/nova">
              <UserPlus aria-hidden="true" />
              Criar conta
            </Link>
          </Button>
        }
      >
        <AdminLiveOverview initial={{ now, online, onlineTotal, overview }} />
      </AdminPage>
    );
  }
  const { kind, title, intro } = contentAreas[area];
  const [tracks, archived] = await Promise.all([
    getAdminLearningContent(),
    getArchivedLearningContent(),
  ]);

  return (
    <AdminPage title={title} intro={intro}>
      <LearningContentTree
        key={kind}
        archived={archived}
        selectedKind={kind}
        tracks={tracks.filter((track) => track.kind === kind)}
      />
    </AdminPage>
  );
}
