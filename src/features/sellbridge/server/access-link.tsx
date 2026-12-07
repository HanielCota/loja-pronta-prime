import { ArrowUpRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getActiveSession } from '@/features/auth/server/session';
import { findLojaProntaPurchase, sellBridgeConnection } from './loja-pronta-bridge';

/** `busy`: ela voltou da SellBridge depois de tentar entrar muitas vezes seguidas. */
export async function SellBridgeAccessLink({ busy = false }: { busy?: boolean }) {
  const connection = sellBridgeConnection();
  if (!connection) {
    return null;
  }

  const session = await getActiveSession();
  if (
    !session ||
    session.session.impersonatedBy ||
    !(await findLojaProntaPurchase(session.user.id))
  ) {
    return null;
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-body text-muted-foreground">
        O plano Essencial do SellBridge está incluído na sua compra da Loja Pronta.
      </p>
      {busy ? (
        <output className="text-body text-pretty">
          Você tentou entrar muitas vezes seguidas. Espere um minuto e tente de novo.
        </output>
      ) : null}
      <Button asChild variant="soft" className="min-h-12">
        <a href={`${connection.origin}/api/auth/loja-pronta/start`}>
          Acessar SellBridge
          <ArrowUpRightIcon aria-hidden="true" />
        </a>
      </Button>
    </div>
  );
}
