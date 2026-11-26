import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { LOJA_PRONTA_SUPPLIERS_PATH } from '../catalog-links';

export function LojaProntaSuppliersLink() {
  return (
    <Button asChild variant="link" size="inline" className="self-start">
      <Link href={LOJA_PRONTA_SUPPLIERS_PATH} prefetch={false}>
        Ver fornecedores
      </Link>
    </Button>
  );
}
