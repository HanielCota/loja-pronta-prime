import type { Metadata } from 'next';
import { ProductLobby } from '@/features/products/server/product-lobby';

export const metadata: Metadata = {
  title: 'Suas áreas',
};

/** The brand opens Pri's dashboard or the menu for the member's other products. */
export default function MenuPage() {
  return <ProductLobby />;
}
