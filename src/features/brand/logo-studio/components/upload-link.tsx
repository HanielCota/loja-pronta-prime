'use client';

import { ImageUpIcon } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';

/** "Já tem um logo?": ela manda a imagem dela (vai direto pra tela do logo pronto). */
export function UploadLink({
  disabled,
  onUpload,
}: {
  disabled: boolean;
  onUpload: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-3xl border-2 border-dashed border-border px-4 py-3 text-body text-muted-foreground">
      Já tem um logo?
      <Button
        type="button"
        variant="link"
        size="inline"
        className="font-semibold"
        disabled={disabled}
        onClick={() => fileRef.current?.click()}
      >
        <ImageUpIcon aria-hidden="true" />
        Enviar a imagem do meu logo
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onUpload(file);
        }}
      />
    </div>
  );
}
