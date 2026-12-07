'use client';

import { WifiOffIcon } from 'lucide-react';
import { unstable_rethrow } from 'next/navigation';
import { Component, Fragment, type ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

type Props = {
  children: ReactNode;
  /** Aparece no console junto do erro, pra saber qual formulário falhou. */
  scope: string;
  /** Espaço do aviso em relação ao que vem antes dele na tela. */
  alertClassName?: string;
};

type State = { error?: unknown; attempt: number };

/** Depois disso, o erro se repete ao mostrar a tela de novo: não é rede, é bug. */
const MAX_RECOVERIES = 2;

/**
 * Falha no envio de um formulário com Server Action (internet caiu, servidor fora do ar): o
 * React leva o erro pro error boundary mais próximo, e sem este a aluna veria a página de erro
 * genérica. Aqui o formulário volta, com um aviso do que houve.
 *
 * Fica em volta do formulário, sem tocar nele: ele continua usando a Server Action direto, que
 * é o que faz o envio funcionar sem JavaScript.
 */
export class ActionErrorBoundary extends Component<Props, State> {
  override state: State = { attempt: 0 };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: unknown) {
    // Só o tipo do erro: a mensagem pode trazer o que a aluna digitou ou um token do link.
    console.error(
      `[${this.props.scope}] falha ao enviar o formulário`,
      error instanceof Error ? error.name : typeof error,
    );
    if (this.state.attempt < MAX_RECOVERIES) {
      this.setState((current) => ({ error: undefined, attempt: current.attempt + 1 }));
    }
  }

  override render() {
    const { error, attempt } = this.state;
    if (error) {
      // Redirecionamento e "não encontrado" do Next também chegam como erro: seguem adiante.
      unstable_rethrow(error);
      if (attempt >= MAX_RECOVERIES) throw error;
      return null;
    }
    return (
      <>
        {attempt > 0 ? (
          <Alert variant="destructive" className={this.props.alertClassName}>
            <WifiOffIcon aria-hidden="true" />
            <AlertTitle>Não deu pra falar com o servidor</AlertTitle>
            <AlertDescription>
              Confira sua internet e tente de novo. Se esta página ficou aberta durante uma
              atualização, recarregue antes de tentar.
            </AlertDescription>
            <Button
              type="button"
              variant="soft"
              className="mt-3 w-fit"
              onClick={() => window.location.reload()}
            >
              Recarregar página
            </Button>
          </Alert>
        ) : null}
        {/* Chave nova: os formulários recomeçam limpos (sem o envio que falhou pendurado). */}
        <Fragment key={attempt}>{this.props.children}</Fragment>
      </>
    );
  }
}
