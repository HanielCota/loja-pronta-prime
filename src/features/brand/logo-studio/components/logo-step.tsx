import type { OnboardingAnswers } from '@/config/onboarding';
import { env } from '@/config/env';
import { getVisit } from '@/features/auth/server/session';
import { FocusOnArrival } from '@/features/loja-pronta/components/focus-on-arrival';
import { studioSuggestions } from '../picks';
import { loadStudioView } from '../server/load';
import { LogoStudio } from './logo-studio';

const TITLE_ID = 'logo-titulo';

/**
 * Passo 2: o logo, sem perguntas. Ao abrir, a IA já desenha o logo com o que ela contou na
 * conversa; depois ela vê como fica na loja, ajusta com um toque se quiser e segue.
 */
export async function LogoStep({
  userId,
  storeName,
  answers,
  oldName,
  editing,
}: {
  userId: string;
  storeName: string;
  answers: OnboardingAnswers;
  /** Ela acabou de mudar o nome da loja (vem da tela do nome). */
  oldName: string | undefined;
  editing: boolean;
}) {
  const [initial, visit] = await Promise.all([loadStudioView(userId), getVisit()]);
  return (
    <>
      <FocusOnArrival targetId={TITLE_ID} />
      <LogoStudio
        initial={initial}
        suggestions={studioSuggestions(answers)}
        storeName={storeName}
        oldName={oldName}
        editing={editing}
        titleId={TITLE_ID}
        aiAvailable={Boolean(env.OPENAI_API_KEY)}
        // Numa visita da equipe, criar gastaria a cota dela (e a visita bloqueia): não começa.
        autoStart={!visit}
      />
    </>
  );
}
