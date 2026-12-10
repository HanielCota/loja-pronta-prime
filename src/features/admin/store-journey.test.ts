import { describe, expect, test } from 'bun:test';
import { ONBOARDING_QUESTIONS, type OnboardingAnswers } from '@/config/onboarding';
import { currentStoreStep } from './store-journey';

const emptyBrand = { name: null, logoImage: null, description: null, completedAt: null };

describe('the student next step in the admin view', () => {
  test('resumes the first unanswered question and does not invent a saved answer', () => {
    const answers = { vendas: ONBOARDING_QUESTIONS[0].options[3].label };
    expect(currentStoreStep({ phase: 1, answers, brand: emptyBrand }).detail).toBe(
      ONBOARDING_QUESTIONS[2].ask,
    );
    expect(answers).toEqual({ vendas: ONBOARDING_QUESTIONS[0].options[3].label });
  });

  test('keeps review and WhatsApp pending until the conversation is submitted', () => {
    const answers: OnboardingAnswers = {
      vendas: ONBOARDING_QUESTIONS[0].options[3].label,
      estilo: ONBOARDING_QUESTIONS[2].options[2].label,
      cor: ONBOARDING_QUESTIONS[3].options[2].label,
      sentimento: [ONBOARDING_QUESTIONS[4].options[0].label],
      toque: '',
    };
    expect(currentStoreStep({ phase: 1, answers, brand: emptyBrand }).title).toBe(
      'Revisar as respostas e confirmar o WhatsApp',
    );
  });

  test('the brand phase is automatic', () => {
    expect(currentStoreStep({ phase: 2, answers: {}, brand: emptyBrand }).title).toBe(
      'Marca sendo criada',
    );
  });

  test('shows the logo still being drawn even after the brand phase', () => {
    expect(
      currentStoreStep({
        phase: 6,
        answers: {},
        brand: { ...emptyBrand, name: 'Test store', completedAt: new Date() },
      }).title,
    ).toBe('Logo sendo criado');
  });

  test('keeps the initial conversation first when a legacy brand has no logo', () => {
    expect(
      currentStoreStep({
        phase: 1,
        answers: {},
        brand: { ...emptyBrand, completedAt: new Date() },
      }).detail,
    ).toBe(ONBOARDING_QUESTIONS[0].ask);
  });

  test.each([5, 6, 7])('does not imply that pending phase %i is implemented', (phase) => {
    expect(currentStoreStep({ phase, answers: {}, brand: emptyBrand }).title).toBe('Em breve');
  });
});
