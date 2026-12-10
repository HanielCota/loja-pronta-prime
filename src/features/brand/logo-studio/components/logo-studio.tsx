'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { autoPicks, type StudioSuggestions } from '../picks';
import {
  chooseLogo,
  createLogo,
  uploadLogo,
  type StudioResult as ActionResult,
} from '../server/actions';
import type { StudioView } from '../view';
import { CreatingProgress } from './creating-progress';
import { DraftFonts, DraftLogo } from './draft-logo';
import { logoSrc } from './logo-src';
import { shrinkImage } from '@/lib/shrink-image';
import { StudioBoard } from './studio-board';
import { StudioResult } from './studio-result';
import { StudioStart } from './studio-start';

/** O que está no painel ao lado do quadro: o começo, a criação ou o logo pronto. */
type Screen = 'start' | 'creating' | 'result';

/** O que está acontecendo agora (trava os botões). */
type Busy = 'creating' | 'uploading' | 'choosing' | null;

/**
 * A IA começa sozinha ao abrir: sem logo ainda, ou com o nome da loja trocado (o logo de agora
 * mostra o nome antigo), com a IA ligada e criação sobrando.
 */
function startsAlone(
  studio: StudioView,
  aiAvailable: boolean,
  autoStart: boolean,
  renamed: boolean,
): boolean {
  return (
    autoStart && aiAvailable && studio.generationsLeft > 0 && (studio.logos.length === 0 || renamed)
  );
}

/**
 * O estúdio do logo, 100% automático: ao abrir, a IA já desenha o logo com o que ela contou na
 * conversa (cores, estilo, o que vende, o que quer passar), sem pergunta nem ajuste. Pronto, o
 * logo aparece no quadro com as prévias na loja e "Continuar". Este
 * componente guarda o estado e junta as partes (cada uma no seu arquivo).
 */
export function LogoStudio({
  initial,
  suggestions,
  storeName,
  oldName,
  editing,
  titleId,
  aiAvailable,
  autoStart,
}: {
  initial: StudioView;
  suggestions: StudioSuggestions;
  storeName: string;
  /** Ela acabou de mudar o nome da loja (o logo de agora ainda mostra este). */
  oldName: string | undefined;
  editing: boolean;
  /** O id do título (o foco vai pra ele ao chegar e a cada tela nova). */
  titleId: string;
  aiAvailable: boolean;
  /** Pode começar a criar sozinha (numa visita da equipe, não: gastaria a cota dela). */
  autoStart: boolean;
}) {
  const [studio, setStudio] = useState(initial);
  const [screen, setScreen] = useState<Screen>(() =>
    startsAlone(initial, aiAvailable, autoStart, Boolean(oldName))
      ? 'creating'
      : initial.logos.length && !oldName
        ? 'result'
        : 'start',
  );
  /** O logo que ela tocou pra ver (chegando um novo, ele vale). */
  const [selectedId, setSelectedId] = useState<string>();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState('');
  const [, startTransition] = useTransition();
  const router = useRouter();
  const errorId = useId();
  const focusTitle = useRef(false);
  /** A criação automática roda uma vez só (o modo estrito do React monta duas vezes). */
  const started = useRef(false);

  // Tela nova: o foco vai pro título dela (o leitor de tela lê o que está acontecendo).
  useEffect(() => {
    if (!focusTitle.current) return;
    focusTitle.current = false;
    document.getElementById(titleId)?.focus();
  });

  // Criando o logo (até 1 minuto): sair da página pede confirmação do navegador.
  useEffect(() => {
    if (busy !== 'creating') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  // Abriu sem logo: a IA começa sozinha.
  useEffect(() => {
    if (started.current || screen !== 'creating' || busy) return;
    started.current = true;
    run('creating', () => createLogo(), 'start');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só na abertura
  }, []);

  function go(next: Screen) {
    focusTitle.current = true;
    setError(undefined);
    setScreen(next);
  }

  const logos = studio.logos;
  const selected = logos.find((logo) => logo.imageId === selectedId) ?? logos.at(-1) ?? null;

  /**
   * Roda uma action; chegando logo novo, ele fica selecionado e a tela vai pro logo pronto. Sem
   * logo novo, o aviso aparece; `back`: a tela pra onde voltar (a criação some quando falha).
   */
  function run(kind: Exclude<Busy, null>, action: () => Promise<ActionResult>, back?: Screen) {
    setBusy(kind);
    setError(undefined);
    startTransition(async () => {
      let navigating = false;
      try {
        const result = await action();
        const added = result.studio.logos.length > studio.logos.length;
        setStudio(result.studio);
        if (result.next) {
          // Mudando de página: os botões continuam travados até a outra tela abrir.
          navigating = true;
          router.push(result.next);
          return;
        }
        if (added) {
          setSelectedId(result.studio.logos.at(-1)?.imageId);
          go('result');
          setAnnouncement('Seu logo está pronto.');
          // Com o nome novo já no logo: recarregar a página não cria outro.
          if (oldName) router.replace(window.location.pathname + (editing ? '?editar=1' : ''));
          return;
        }
        if (back) go(back);
        setError(result.error);
      } catch {
        if (back) go(back);
        setError(
          'Não consegui concluir agora. Recarregue a página para conferir o que ficou salvo antes de tentar de novo.',
        );
      } finally {
        if (!navigating) setBusy(null);
      }
    });
  }

  function create() {
    go('creating');
    run('creating', () => createLogo(), logos.length ? 'result' : 'start');
  }

  function upload(file: File) {
    run('uploading', async () => {
      const image = await shrinkImage(file);
      if (!image) {
        return {
          studio,
          error: 'Não consegui abrir essa imagem. Mande uma foto ou imagem (PNG ou JPG).',
        };
      }
      const form = new FormData();
      form.set('logo', image, 'logo');
      return uploadLogo(form);
    });
  }

  const showResult = screen === 'result' && selected;

  return (
    <div className="mx-auto grid w-full gap-6 pt-2 pb-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start lg:gap-10">
      <DraftFonts />
      {showResult ? (
        <StudioBoard
          tag={`Logo ${selected.number}`}
          caption={
            selected.uploaded ? 'O logo que você mandou' : 'Feito pela IA com o que você contou'
          }
          sticky={false}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={selected.imageId}
            src={logoSrc(selected.imageId)}
            alt={`Logo ${selected.number} criado pra sua loja`}
            width={480}
            height={480}
            className="size-full bg-card object-contain"
          />
        </StudioBoard>
      ) : (
        <StudioBoard
          tag="Rascunho"
          caption={
            screen === 'creating'
              ? 'A IA está desenhando a versão final…'
              : 'Uma ideia do logo, pelo que você contou.'
          }
          sticky={false}
          working={screen === 'creating'}
        >
          <DraftLogo
            picks={autoPicks(studio.picks, suggestions)}
            storeName={storeName}
            label={`Rascunho do logo da ${storeName}`}
            className="size-full"
          />
        </StudioBoard>
      )}

      <div className="flex min-w-0 flex-col gap-5">
        {/* Mudou o nome da loja: até ela criar outro logo, o aviso fica em cima. */}
        {oldName && screen === 'start' ? (
          <p className="rounded-2xl bg-primary-soft px-4 py-3 text-body text-pretty text-foreground">
            Você mudou o nome pra <strong>{storeName}</strong>. O seu logo ainda mostra {oldName}:{' '}
            {aiAvailable && studio.generationsLeft
              ? 'crie outro com o nome novo, ou volte pra seguir com ele.'
              : 'você pode seguir com ele.'}
          </p>
        ) : null}
        {screen === 'start' || (screen === 'result' && !selected) ? (
          <StudioStart
            titleId={titleId}
            generationsLeft={studio.generationsLeft}
            generationAvailable={aiAvailable}
            hasLogos={logos.length > 0}
            renamed={Boolean(oldName)}
            error={error}
            errorId={errorId}
            busy={Boolean(busy)}
            onCreate={create}
            onUpload={upload}
            onShowLogos={() => go('result')}
          />
        ) : null}
        {screen === 'creating' ? (
          <CreatingProgress titleId={titleId} number={logos.length + 1} />
        ) : null}
        {showResult ? (
          <StudioResult
            logos={logos}
            selected={selected}
            storeName={storeName}
            titleId={titleId}
            busy={Boolean(busy)}
            choosing={busy === 'choosing'}
            error={error}
            errorId={errorId}
            onSelect={(imageId) => {
              setSelectedId(imageId);
              setAnnouncement(
                `Mostrando o logo ${logos.find((logo) => logo.imageId === imageId)?.number}.`,
              );
            }}
            onUpload={upload}
            onChoose={() => run('choosing', () => chooseLogo(selected.imageId, editing))}
          />
        ) : null}
      </div>

      {/* Os avisos do que mudou (o logo novo), pro leitor de tela. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
