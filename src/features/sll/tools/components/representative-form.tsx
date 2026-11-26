'use client';

import { useActionState, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FileField } from '@/components/ui/file-field';
import { Textarea } from '@/components/ui/textarea';
import {
  MAX_REPRESENTATIVE_IMAGE_BYTES,
  MAX_REPRESENTATIVE_MESSAGE_LENGTH,
  REPRESENTATIVE_IMAGE_TYPES,
  type RepresentativeChatState,
} from '../representative-chat';
import { sendRepresentativeMessage } from '../server/representative-actions';

export function RepresentativeForm({
  representative,
  requestId,
}: {
  representative: string;
  requestId: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [attachment, setAttachment] = useState<{ file: File | null; requestId: string }>();
  const [state, action, pending] = useActionState<RepresentativeChatState, FormData>(
    sendRepresentativeMessage.bind(null, representative),
    {},
    `/sll/recursos/assistentes/${representative}`,
  );
  const currentRequest = state.requestId ?? requestId;
  const file = attachment?.requestId === currentRequest ? attachment.file : null;
  return (
    <form
      action={action}
      aria-label="Enviar mensagem"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        if (file && file.size > MAX_REPRESENTATIVE_IMAGE_BYTES) {
          event.preventDefault();
        }
      }}
      onPaste={(event) => {
        const pasted = Array.from(event.clipboardData.files).find((item) =>
          REPRESENTATIVE_IMAGE_TYPES.split(',').includes(item.type),
        );
        if (pending || !pasted || !input.current) {
          return;
        }

        const transfer = new DataTransfer();
        transfer.items.add(pasted);
        input.current.files = transfer.files;
        setAttachment({ file: pasted, requestId: currentRequest });
      }}
    >
      <input type="hidden" name="requestId" value={currentRequest} />
      <label htmlFor="representative-message" className="text-body font-semibold">
        Sua mensagem
      </label>
      <Textarea
        id="representative-message"
        name="message"
        key={`message-${currentRequest}`}
        defaultValue={state.message ?? ''}
        maxLength={MAX_REPRESENTATIVE_MESSAGE_LENGTH}
        readOnly={pending}
        aria-describedby={state.error ? 'representative-error' : undefined}
      />
      <FileField
        key={currentRequest}
        id="representative-image"
        name="image"
        label="Print do produto (opcional)"
        buttonLabel="Anexar print"
        accept={REPRESENTATIVE_IMAGE_TYPES}
        disabled={pending}
        inputRef={input}
        file={file}
        onFile={(selected) => setAttachment({ file: selected, requestId: currentRequest })}
        hint="Escolha um arquivo ou cole o print aqui. PNG, JPG ou WebP de até 5 MB. Evite imagens com dados pessoais."
      />
      {file ? (
        <Button
          type="button"
          variant="ghost"
          size="inline"
          disabled={pending}
          className="self-start"
          onClick={() => {
            if (input.current) {
              input.current.value = '';
            }

            setAttachment(undefined);
          }}
        >
          Remover print
        </Button>
      ) : null}
      {file && file.size > MAX_REPRESENTATIVE_IMAGE_BYTES ? (
        <p role="alert" className="text-sm text-destructive">
          Escolha uma imagem de até 5 MB.
        </p>
      ) : null}
      <Button type="submit" loading={pending} loadingText="Aguardando resposta…" disabled={pending}>
        Enviar mensagem
      </Button>
      {state.error ? (
        <p id="representative-error" role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
