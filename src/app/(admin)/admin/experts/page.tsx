import type { Metadata } from 'next';
import Link from 'next/link';
import { CirclePlay, Eye, KeyRound, Plus, ReceiptText, RotateCcw, Save, Send } from 'lucide-react';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  hotmartProductMappings,
  learningContentBlocks,
  learningLessons,
  learningModules,
  learningStages,
  learningTracks,
  learningVideoVariants,
} from '@/server/db/schema';
import { EXPERT_IDS, EXPERT_LABELS } from '@/config/experts';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { requireAdmin } from '@/features/admin/server/access';
import { adminCard } from '@/features/admin/components/admin-card';
import { AdminDisclosureSummary } from '@/features/admin/components/admin-disclosure-summary';
import { AdminSectionLinks } from '@/features/admin/components/admin-section-links';
import { ConfirmAction } from '@/features/staff/components/confirm-action';
import { cn } from '@/lib/utils';
import { SllLessonVideo } from '@/features/sll/components/sll-lesson-video';
import { SelectMenu } from '@/components/ui/select-menu';
import { Button } from '@/components/ui/button';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  saveExpertOffer,
  saveVideoVariant,
  assignManualExpert,
} from '@/features/sll/server/experience-actions';
import { getParam, type SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Especialistas e vídeos · Administração' };

const sections = [
  { id: 'expert-offers', title: 'Origem das compras', icon: ReceiptText },
  { id: 'expert-videos', title: 'Vídeos alternativos da Pri', icon: CirclePlay },
  { id: 'expert-manual', title: 'Acesso manual', icon: KeyRound },
] as const;

export default async function ExpertsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin('/admin/experts');
  const [offers, videos, variants] = await Promise.all([
    db.select().from(hotmartProductMappings).orderBy(asc(hotmartProductMappings.productUcode)),
    db
      .select({
        id: learningContentBlocks.id,
        title: learningLessons.title,
        module: learningModules.title,
        stage: learningStages.title,
        track: learningTracks.title,
        position: learningContentBlocks.position,
      })
      .from(learningContentBlocks)
      .innerJoin(learningLessons, eq(learningContentBlocks.lessonId, learningLessons.id))
      .innerJoin(learningModules, eq(learningLessons.moduleId, learningModules.id))
      .innerJoin(learningStages, eq(learningModules.stageId, learningStages.id))
      .innerJoin(learningTracks, eq(learningStages.trackId, learningTracks.id))
      .where(and(eq(learningContentBlocks.kind, 'video'), eq(learningTracks.expert, 'pri')))
      .orderBy(
        asc(learningTracks.title),
        asc(learningModules.title),
        asc(learningLessons.title),
        asc(learningContentBlocks.position),
        asc(learningContentBlocks.id),
      ),
    db.select().from(learningVideoVariants).where(eq(learningVideoVariants.expert, 'pri')),
  ]);
  const params = await searchParams;
  const result = getParam(params.resultado);
  const pendingCode = (getParam(params.codigo) ?? '').slice(0, 150);
  const videosById = new Map(videos.map((video) => [video.id, video]));

  return (
    <AdminPage
      title="Especialistas e vídeos"
      intro="Configure qual curso a compra libera e gerencie vídeos alternativos da Pri."
    >
      {pendingCode ? null : (
        <AdminSectionLinks label="Configurações de especialistas" sections={sections} />
      )}
      {result ? (
        result === 'saved' ? (
          <output className="text-body text-progress-text">Alteração salva.</output>
        ) : (
          <p role="alert" className="text-body text-destructive">
            {result === 'offer-used'
              ? 'Esse código já está associado a outro especialista. Confira o código na Hotmart.'
              : 'Confira os campos e envie novamente.'}
          </p>
        )
      ) : null}
      <section className={cn(adminCard, 'gap-4')} aria-labelledby="expert-offers">
        <h2 id="expert-offers" tabIndex={-1} className="scroll-mt-10 text-title font-semibold">
          Origem das compras
        </h2>
        <p className="text-body text-muted-foreground">
          Informe o código do produto na Hotmart e o especialista responsável pelo curso.
        </p>
        <form action={saveExpertOffer} className="grid items-start gap-4 md:grid-cols-2">
          {pendingCode ? <input type="hidden" name="returnToHotmart" value="1" /> : null}
          <div className="flex min-w-0 flex-col gap-2 md:col-span-2">
            <Label htmlFor="expert-offer-code">Código do produto na Hotmart</Label>
            <Input
              id="expert-offer-code"
              name="code"
              required
              maxLength={150}
              defaultValue={pendingCode}
            />
          </div>
          <label htmlFor="expert-access-1" className="flex flex-col gap-2 text-body">
            Produto
            <SelectMenu id="expert-access-1" name="access" required>
              <option value="">Selecione o acesso</option>
              <option value="sll">SLL</option>
              <option value="loja-pronta">Loja Pronta</option>
            </SelectMenu>
          </label>
          <label htmlFor="expert-expert-1" className="flex flex-col gap-2 text-body">
            Especialista
            <SelectMenu id="expert-expert-1" name="expert" required>
              <option value="">Selecione o especialista</option>
              {EXPERT_IDS.map((expert) => (
                <option key={expert} value={expert}>
                  {EXPERT_LABELS[expert]}
                </option>
              ))}
            </SelectMenu>
          </label>
          <Button className="sm:w-fit">
            <Plus aria-hidden="true" size={20} absoluteStrokeWidth />
            Cadastrar origem
          </Button>
        </form>
        {offers.length > 0 ? (
          <details className="group/admin-disclosure border-t border-border pt-3">
            <AdminDisclosureSummary>Origens cadastradas ({offers.length})</AdminDisclosureSummary>
            <ul className="divide-y divide-border rounded-2xl border border-border">
              {offers.map((offer) => (
                <li
                  key={`${offer.productUcode}:${offer.access}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
                >
                  <strong className="min-w-0 text-body font-semibold wrap-anywhere">
                    {EXPERT_LABELS[offer.expert]} · {offer.access === 'sll' ? 'SLL' : 'Loja Pronta'}
                  </strong>
                  <span className="min-w-0 text-sm wrap-anywhere text-muted-foreground">
                    Código {offer.productUcode}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma origem cadastrada.</p>
        )}
      </section>
      <section className={cn(adminCard, 'gap-4')} aria-labelledby="expert-videos">
        <h2 id="expert-videos" tabIndex={-1} className="scroll-mt-10 text-title font-semibold">
          Vídeos alternativos da Pri
        </h2>
        <p className="text-body text-muted-foreground">
          Escolha a aula da Pri e informe o vídeo que deve aparecer no lugar do original.
        </p>
        {videos.length ? (
          <form action={saveVideoVariant} className="flex flex-col gap-4">
            <label htmlFor="expert-blockId-1" className="flex flex-col gap-2 text-body">
              Aula
              <SelectMenu id="expert-blockId-1" name="blockId" required>
                <option value="">Selecione a aula</option>
                {videos.map((video) => {
                  const context = `${video.track} · ${video.stage} · ${video.module} · Bloco ${video.position + 1}`;
                  return (
                    <option
                      value={video.id}
                      key={video.id}
                      label={`${video.title} · ${context}`}
                      data-description={context}
                    >
                      {video.title}
                    </option>
                  );
                })}
              </SelectMenu>
            </label>
            <input type="hidden" name="expert" value="pri" />
            <FloatingLabelInput
              id="expert-video"
              name="videoId"
              label="Link ou ID do vídeo Panda"
              maxLength={2000}
              required
            />
            <div className="flex flex-wrap gap-3">
              <Button
                name="mode"
                value="draft"
                size="inline"
                variant="soft"
                className="px-4 whitespace-normal"
              >
                <Save aria-hidden="true" size={20} absoluteStrokeWidth />
                Salvar rascunho
              </Button>
              <Button name="mode" value="publish" size="inline" className="px-4 whitespace-normal">
                <Send aria-hidden="true" size={20} absoluteStrokeWidth />
                Publicar vídeo
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-body text-muted-foreground">
            Crie primeiro a aula e seu bloco de vídeo no editor de conteúdo.
          </p>
        )}
        {variants.length > 0 ? (
          <>
            <h3 className="text-body font-semibold">Substituições cadastradas</h3>
            <ul className="space-y-3 text-body">
              {variants.map((variant) => {
                const video = videosById.get(variant.blockId);
                const previewId = variant.draftVideoId ?? variant.publishedVideoId;
                const previewIsDraft =
                  variant.draftVideoId && variant.draftVideoId !== variant.publishedVideoId;

                return (
                  <li
                    className="rounded-2xl border border-border p-4"
                    key={`${variant.blockId}:${variant.expert}`}
                  >
                    <strong className="wrap-anywhere">{video?.title ?? 'Aula indisponível'}</strong>
                    {video ? (
                      <p className="text-sm wrap-anywhere text-muted-foreground">
                        {video.track} · {video.stage} · {video.module} · Bloco {video.position + 1}
                      </p>
                    ) : null}
                    <span className="block wrap-anywhere text-muted-foreground">
                      {variant.publishedVideoId
                        ? `Vídeo publicado: ${variant.publishedVideoId}`
                        : 'Sem substituição publicada'}
                    </span>
                    {previewId ? (
                      <details className="group/admin-disclosure mt-3">
                        <AdminDisclosureSummary icon={Eye}>
                          {previewIsDraft ? 'Prévia do rascunho' : 'Prévia do vídeo publicado'}
                        </AdminDisclosureSummary>
                        <SllLessonVideo
                          title={`Prévia de ${video?.title ?? 'aula da Pri'}`}
                          data={{ provider: 'pandavideo', videoId: previewId }}
                        />
                      </details>
                    ) : null}
                    {variant.publishedVideoId ? (
                      <ConfirmAction
                        label="Voltar ao vídeo original"
                        title="Voltar ao vídeo original?"
                        description="As alunas da Pri voltam a ver o vídeo original desta aula. O rascunho fica salvo."
                        variant="destructive"
                      >
                        <form action={saveVideoVariant}>
                          <input type="hidden" name="blockId" value={variant.blockId} />
                          <input type="hidden" name="expert" value="pri" />
                          <Button
                            name="mode"
                            value="withdraw"
                            type="submit"
                            variant="destructive"
                            size="inline"
                            className="px-4 whitespace-normal"
                          >
                            <RotateCcw aria-hidden="true" size={20} absoluteStrokeWidth />
                            Confirmar troca
                          </Button>
                        </form>
                      </ConfirmAction>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </section>
      <section className={cn(adminCard, 'gap-4')} aria-labelledby="expert-manual">
        <h2 id="expert-manual" tabIndex={-1} className="scroll-mt-10 text-title font-semibold">
          Especialista de um acesso manual
        </h2>
        <p className="text-body text-muted-foreground">
          Copie o identificador da página da conta e escolha qual curso a aluna vai ver. Libere o
          acesso ao SLL em Contas.
        </p>
        <form action={assignManualExpert} className="flex flex-col gap-4">
          <FloatingLabelInput
            id="expert-account"
            name="userId"
            label="Identificador da conta"
            required
            maxLength={200}
          />
          <label htmlFor="expert-expert-3" className="flex flex-col gap-2 text-body">
            Especialista
            <SelectMenu id="expert-expert-3" name="expert" required>
              <option value="">Selecione o especialista</option>
              {EXPERT_IDS.map((expert) => (
                <option key={expert} value={expert}>
                  {EXPERT_LABELS[expert]}
                </option>
              ))}
            </SelectMenu>
          </label>
          <Button className="sm:w-fit" variant="soft">
            <Save aria-hidden="true" size={20} absoluteStrokeWidth />
            Salvar especialista
          </Button>
        </form>
      </section>
      <section className={cn(adminCard, 'gap-4')} aria-labelledby="ze-course-preview">
        <h2 id="ze-course-preview" className="text-title font-semibold">
          Curso Zé Mauro
        </h2>
        <div className="flex flex-wrap gap-3">
          <Button asChild className="sm:w-fit" variant="soft">
            <Link href="/ze-mauro">
              <Eye aria-hidden="true" size={20} absoluteStrokeWidth />
              Ver área do Zé Mauro
            </Link>
          </Button>
          <Button asChild className="sm:w-fit" variant="ghost">
            <Link href="/admin?area=courses">Abrir Cursos para edição</Link>
          </Button>
        </div>
      </section>
    </AdminPage>
  );
}
