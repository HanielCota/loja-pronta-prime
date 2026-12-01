import type { Metadata } from 'next';
import { ProductLobby } from '@/features/products/server/product-lobby';

export const metadata: Metadata = {
  title: 'Início',
};

/** After sign-in, open Pri's dashboard or go straight to the only available product. */
export default function HomePage() {
  return <ProductLobby enterSingleProduct />;
}
