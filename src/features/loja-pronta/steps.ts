import {
  askedQuestions,
  ONBOARDING_QUESTIONS,
  type OnboardingAnswers,
  type OnboardingQuestion,
  type OnboardingQuestionId,
} from '@/config/onboarding';
import { isAnswered } from './answers';

/**
 * Etapas da conversa, na ordem: as perguntas sobre ela, a passagem pra marca, as perguntas da
 * marca, a revisão e o WhatsApp. Cada etapa é uma página
 * (`/loja-pronta/conversa/<etapa>`), com formulário de verdade: funciona sem JavaScript e,
 * como cada resposta é salva, ela continua de onde parou.
 *
 * Algumas perguntas dependem de outra resposta (o nome, só pra quem já vende na Shopee): por isso
 * a ordem e o "voltar" recebem as respostas. Sem respostas, valem as perguntas de todas. A
 * contagem ("Pergunta 2 de 5") não muda com elas: uma pergunta dessas é a continuação da que
 * a abriu, e o total não cresce no meio da conversa.
 */
export const REVIEW_STEP = 'revisao';
export const WHATSAPP_STEP = 'whatsapp';
/** A pausa entre as perguntas sobre ela e as da marca ("Agora, a sua marca"). */
export const BRAND_INTRO_STEP = 'sua-marca';
export const CONVERSATION_PATH = '/loja-pronta/conversa';
export const DONE_PATH = `${CONVERSATION_PATH}/pronto`;
/** O vídeo de orientação, logo depois de enviar a conversa (só quando há vídeo enviado). */
export const VIDEO_PATH = `${CONVERSATION_PATH}/video`;

export type Step =
  OnboardingQuestionId | typeof BRAND_INTRO_STEP | typeof REVIEW_STEP | typeof WHATSAPP_STEP;

/** As perguntas dela, na ordem. */
function questionIds(answers: OnboardingAnswers): OnboardingQuestionId[] {
  return askedQuestions(answers).map((question) => question.id);
}

/** Quantas perguntas vêm antes das da marca (a passagem fica logo depois delas). */
function firstBrandQuestion(answers: OnboardingAnswers): number {
  return askedQuestions(answers).findIndex((question) => question.block === 'marca');
}

/** As etapas dela, na ordem. */
export function stepsFor(answers: OnboardingAnswers): Step[] {
  const ids = questionIds(answers);
  const brand = firstBrandQuestion(answers);
  return [
    ...ids.slice(0, brand),
    BRAND_INTRO_STEP,
    ...ids.slice(brand),
    REVIEW_STEP,
    WHATSAPP_STEP,
  ];
}

/** As etapas de quem não responde as perguntas que dependem de outra resposta. */
export const STEPS: Step[] = stepsFor({});

/** Todas as etapas que existem (pra conferir um endereço). */
const ALL_STEPS: Step[] = [
  ...ONBOARDING_QUESTIONS.map((question) => question.id),
  BRAND_INTRO_STEP,
  REVIEW_STEP,
  WHATSAPP_STEP,
];

export function stepPath(step: Step, { editing = false } = {}): string {
  return `${CONVERSATION_PATH}/${step}${editing ? '?editar=1' : ''}`;
}

const STEP_SET: ReadonlySet<string> = new Set(ALL_STEPS);

export function isStep(value: string): value is Step {
  return STEP_SET.has(value);
}

export function findQuestion(step: Step): OnboardingQuestion | undefined {
  return ONBOARDING_QUESTIONS.find((question) => question.id === step);
}

/** Primeira pergunta sem resposta, ou a revisão quando todas foram respondidas. */
export function resumeStep(answers: OnboardingAnswers): Step {
  return questionIds(answers).find((id) => !isAnswered(answers, id)) ?? REVIEW_STEP;
}

/**
 * Até onde ela pode ir: as perguntas já respondidas e a primeira sem resposta; a revisão e o
 * WhatsApp só com todas respondidas.
 */
export function canOpen(step: Step, answers: OnboardingAnswers): boolean {
  const steps = stepsFor(answers);
  // Uma pergunta que não vale pra ela (o nome, pra quem não vende na Shopee) não abre.
  if (!steps.includes(step)) return false;
  const resume = resumeStep(answers);
  if (resume === REVIEW_STEP) return true;
  return steps.indexOf(step) <= steps.indexOf(resume);
}

export function nextStep(step: Step, answers: OnboardingAnswers = {}): Step {
  const steps = stepsFor(answers);
  return steps[steps.indexOf(step) + 1] ?? WHATSAPP_STEP;
}

/** Onde o "voltar" leva: a etapa anterior (da primeira, a área da Loja Pronta). */
export function previousPath(
  step: Step,
  { editing = false, answers = {} }: { editing?: boolean; answers?: OnboardingAnswers } = {},
): string {
  if (editing) return stepPath(REVIEW_STEP);
  const steps = stepsFor(answers);
  const previous = steps[steps.indexOf(step) - 1];
  return previous ? stepPath(previous) : '/loja-pronta';
}

/** As perguntas que contam: as de todas (as que dependem de outra resposta não contam à parte). */
const NUMBERED: readonly OnboardingQuestionId[] = ONBOARDING_QUESTIONS.filter(
  (question) => !opener(question),
).map((question) => question.id);

/** A pergunta que abre esta (o nome abre com "já vende na Shopee"), se ela depender de outra. */
function opener(question: OnboardingQuestion | undefined): OnboardingQuestionId | undefined {
  if (!question || !('onlyIf' in question)) return undefined;
  return question.onlyIf?.id as OnboardingQuestionId | undefined;
}

/** Número da pergunta (1 a 5), pra "Pergunta 3 de 5"; a continuação leva o número da que a abriu. */
function questionNumber(step: Step): number {
  const id = opener(findQuestion(step)) ?? step;
  return NUMBERED.findIndex((numbered) => numbered === id) + 1;
}

export const QUESTION_COUNT = NUMBERED.length;

/** Quantas perguntas que contam vêm antes das da marca. */
const BEFORE_BRAND = ONBOARDING_QUESTIONS.filter(
  (question) => !opener(question) && question.block !== 'marca',
).length;

/** Nome da etapa, pro título da aba: "Pergunta 3 de 5", "Revisão", "Último passo". */
export function stepTitle(step: Step): string {
  if (step === REVIEW_STEP) return 'Revisão';
  if (step === WHATSAPP_STEP) return 'Último passo';
  if (step === BRAND_INTRO_STEP) return 'Agora, a sua marca';
  return `Pergunta ${questionNumber(step)} de ${QUESTION_COUNT}`;
}

/**
 * O topo de cada etapa: o que está escrito ("Pergunta 3 de 5"), quantos tracinhos da barra já
 * estão cheios (contando a etapa atual). Sem nome de parte e sem número solto: "4 de 5" não diz
 * 8 de quê, e "Sua marca" se confundia com a fase da marca.
 */
export function stepHeader(step: Step): StepHeader {
  const total = QUESTION_COUNT;
  if (step === REVIEW_STEP) return { label: 'Revisão das respostas', filled: total, total };
  if (step === WHATSAPP_STEP) return { label: 'Último passo', filled: total, total };
  // Na passagem, as perguntas sobre ela estão feitas (a barra cheia até elas).
  if (step === BRAND_INTRO_STEP) {
    return { label: 'Agora, a sua marca', filled: BEFORE_BRAND, total };
  }
  const number = questionNumber(step);
  const label =
    number === total
      ? 'Última pergunta'
      : number === total - 1
        ? `Pergunta ${number} de ${total} · falta só 1`
        : `Pergunta ${number} de ${total}`;
  return { label, filled: number, total };
}

export type StepHeader = {
  label: string;
  /** Tracinhos cheios na barra (a etapa atual conta). */
  filled: number;
  total: number;
  /** O nome de cada etapa ("Nome", "Logo"...): o leitor de tela ouve junto com o rótulo. */
  names?: readonly string[];
};
