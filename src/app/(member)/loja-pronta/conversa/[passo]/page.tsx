import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ConversationLayout } from '@/features/loja-pronta/components/conversation-layout';
import { BrandIntroStep } from '@/features/loja-pronta/components/brand-intro-step';
import { QuestionStep } from '@/features/loja-pronta/components/question-step';
import { ReviewStep } from '@/features/loja-pronta/components/review-step';
import { WhatsappStep } from '@/features/loja-pronta/components/whatsapp-step';
import { getActiveSession } from '@/features/auth/server/session';
import { getOnboarding, requireConversation } from '@/features/loja-pronta/server/conversation';
import {
  BRAND_INTRO_STEP,
  CONVERSATION_PATH,
  canOpen,
  findQuestion,
  isStep,
  previousPath,
  resumeStep,
  REVIEW_STEP,
  stepPath,
  stepHeader,
  stepTitle,
  WHATSAPP_STEP,
} from '@/features/loja-pronta/steps';
import { getVideo } from '@/features/videos/server/videos';
import { getParam, type SearchParams } from '@/lib/search-params';

type PageProps = { params: Promise<{ passo: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { passo } = await params;
  if (!isStep(passo)) return { title: 'Conversa inicial' };
  // A contagem depende das respostas dela (a pergunta do nome só vale pra quem vende na Shopee).
  const session = await getActiveSession();
  const answers = session ? (await getOnboarding(session.user.id)).answers : {};
  return { title: `${stepTitle(passo, answers)}, conversa inicial` };
}

/**
 * Perguntas que saíram da conversa (motivação, preocupação e tempo): o link antigo continua.
 */
const OLD_STEPS = new Set(['motivacao', 'dificuldade', 'tempo', 'categorias']);

/**
 * Uma etapa da conversa inicial: uma pergunta, a passagem pra marca, a revisão das respostas ou o
 * WhatsApp. Ela pode
 * voltar pras perguntas já respondidas, mas não pular as que faltam. Revendo a conversa já
 * enviada, toda pergunta (e o WhatsApp, pra corrigir o número) volta pra revisão ao salvar.
 */
export default async function ConversationStepPage({ params, searchParams }: PageProps) {
  const [{ passo }, query] = await Promise.all([params, searchParams]);
  if (OLD_STEPS.has(passo)) redirect(CONVERSATION_PATH);
  if (!isStep(passo)) notFound();

  const { student, onboarding, revising } = await requireConversation(stepPath(passo));
  const { answers } = onboarding;
  if (!canOpen(passo, answers)) redirect(stepPath(resumeStep(answers)));

  const question = findQuestion(passo);
  // Editar só existe nas perguntas (vindo da revisão, salvar volta pra ela).
  const editing = Boolean(question) && (revising || getParam(query.editar) === '1');

  return (
    <ConversationLayout
      account={student.session.user}
      header={stepHeader(passo, answers)}
      backHref={
        revising && passo === REVIEW_STEP
          ? '/loja-pronta'
          : previousPath(passo, { editing, answers })
      }
    >
      {passo === REVIEW_STEP ? (
        <ReviewStep answers={answers} whatsapp={onboarding.whatsapp} revising={revising} />
      ) : null}
      {passo === BRAND_INTRO_STEP ? (
        <BrandIntroStep withVideo={Boolean(await getVideo('orientacao'))} />
      ) : null}
      {passo === WHATSAPP_STEP ? (
        <WhatsappStep saved={onboarding.whatsapp} revising={revising} />
      ) : null}
      {question ? (
        <QuestionStep question={question} saved={answers[question.id]} editing={editing} />
      ) : null}
    </ConversationLayout>
  );
}
