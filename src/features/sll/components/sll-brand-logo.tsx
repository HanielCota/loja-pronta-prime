import Image from 'next/image';
import { cn } from '@/lib/utils';

type SllBrand =
  'shopee' | 'tiktok-shop' | 'mercado-livre' | 'sellbridge' | 'chatgpt-plus' | 'bling';

export function SllBrandLogo({ brand, className }: { brand: SllBrand; className?: string }) {
  return (
    <Image
      src={`/brand/sll/${brand}.png`}
      alt=""
      width={24}
      height={24}
      unoptimized
      className={cn('size-6 shrink-0 object-contain', className)}
    />
  );
}
