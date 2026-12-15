'use client';

import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  FileX,
  History,
  Save,
  Send,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LiveRegion } from '@/components/ui/live-region';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Label } from '@/components/ui/label';
import { adminCard } from '@/features/admin/components/admin-card';
import { draftOrLive } from '../draft-value';
import { saveSllBannerForm } from '../server/actions';
import type { BannerActionState } from '../structure-types';
import { Textarea } from '@/components/ui/textarea';
import { FileField } from '@/components/ui/file-field';
import { versionedSrc } from '@/lib/storage-version';
import { isTimeout } from '@/lib/abort';
import { asRecord } from '@/lib/as-record';
import { responseMessage } from '@/lib/response-message';

/** Prazo do envio da imagem: folgado para internet lenta, sem deixar o botão ocupado para sempre. */
const IMAGE_UPLOAD_TIMEOUT_MS = 10 * 60_000;

type Banner = {
  id: string;
  label: string | null;
  title: string;
  description: string;
  buttonLabel: string;
  destination: string;
  imageAlt: string | null;
  position: number;
  status: 'draft' | 'published';
  imageVersion: string | null;
  draft?: {
    label?: string | null;
    title?: string;
    description?: string | null;
    buttonLabel?: string | null;
    destination?: string | null;
    imageAlt?: string | null;
  } | null;
  hasHistory?: boolean;
};

const initialState: BannerActionState = { message: '', saved: false };

export function SllBannerEditor({
  banner,
  isFirst,
  isLast,
  action,
  actionPending = false,
  imageFeedback,
}: {
  banner?: Banner;
  isFirst?: boolean;
  isLast?: boolean;
  /** Publicar, descartar, voltar, mover e arquivar: o estado fica na lista, que não recarrega. */
  action?: (form: FormData) => void;
  actionPending?: boolean;
  imageFeedback?: { text: string; error: boolean } | undefined;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(saveSllBannerForm, initialState);
  const bannerId = banner?.id ?? '';
  const mediaPath = `/api/admin/sll-banners/${bannerId}/media`;
  const originalAlt = draftOrLive(banner?.draft?.imageAlt, banner?.imageAlt) ?? '';
  const [imageAlt, setImageAlt] = useState(originalAlt);
  const [uploaded, setUploaded] = useState<{ version: string; alt: string } | null>(null);
  const [selection, setSelection] = useState<{ file: File; url: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState(imageFeedback);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedUrl = selection?.url;
  const imageVersion = uploaded?.version ?? banner?.imageVersion;
  const savedImageAlt = uploaded?.alt ?? originalAlt;
  const imageSrc = selectedUrl ?? (imageVersion ? versionedSrc(mediaPath, imageVersion) : null);
  const imageDirty = Boolean(selection) || imageAlt.trim() !== savedImageAlt;

  useEffect(() => {
    return () => {
      if (selectedUrl) {
        URL.revokeObjectURL(selectedUrl);
      }
    };
  }, [selectedUrl]);

  const initial = {
    label: draftOrLive(banner?.draft?.label, banner?.label) ?? '',
    title: draftOrLive(banner?.draft?.title, banner?.title) ?? '',
    description: draftOrLive(banner?.draft?.description, banner?.description) ?? '',
    buttonLabel: draftOrLive(banner?.draft?.buttonLabel, banner?.buttonLabel) ?? '',
    destination: draftOrLive(banner?.draft?.destination, banner?.destination) ?? '',
  };
  const [preview, setPreview] = useState(initial);
  const [dirty, setDirty] = useState(false);
  // Cada resposta é um objeto novo: assim a segunda gravação seguida também limpa o aviso de
  // "alterações não salvas" (um efeito em `state.saved` não rodaria de novo).
  const [seenState, setSeenState] = useState(state);
  if (seenState !== state) {
    setSeenState(state);
    if (state.saved) {
      setDirty(false);
    }
  }
  const publishBlocker = imageDirty
    ? 'Salve as alterações da imagem antes de publicar.'
    : dirty
      ? 'Salve os textos do banner antes de publicar.'
      : !imageVersion
        ? 'Envie a imagem do banner para poder publicar.'
        : !savedImageAlt
          ? 'Salve a descrição da imagem antes de publicar.'
          : '';

  function updatePreview(event: FormEvent<HTMLFormElement>) {
    const values = new FormData(event.currentTarget);
    setPreview({
      label: String(values.get('label') ?? ''),
      title: String(values.get('title') ?? ''),
      description: String(values.get('description') ?? ''),
      buttonLabel: String(values.get('buttonLabel') ?? ''),
      destination: String(values.get('destination') ?? ''),
    });
    setDirty(true);
  }

  function selectImage(file: File | null) {
    setSelection(file ? { file, url: URL.createObjectURL(file) } : null);
    setUploadFeedback(undefined);
  }

  function clearSelection() {
    selectImage(null);
    if (fileInput.current) {
      fileInput.current.value = '';
    }
  }

  async function saveImage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const alt = String(values.get('alt') ?? '').trim();
    setUploading(true);
    setUploadFeedback(undefined);

    try {
      const response = await fetch(mediaPath, {
        method: 'POST',
        body: values,
        signal: AbortSignal.timeout(IMAGE_UPLOAD_TIMEOUT_MS),
      });
      const result: unknown = await response.json();
      // Sem objeto na resposta, cai no mesmo aviso de falha do `catch` abaixo.
      if (typeof result !== 'object' || result === null) throw new Error('Resposta inválida.');
      const message = responseMessage(result) ?? '';
      const { imageVersion: newVersion } = asRecord(result);
      if (!response.ok || typeof newVersion !== 'string' || !newVersion) {
        setUploadFeedback({ text: message, error: true });
        return;
      }

      clearSelection();
      setImageAlt(alt);
      setUploaded({ version: newVersion, alt });
      setUploadFeedback({ text: message, error: false });
      router.refresh();
    } catch (error) {
      setUploadFeedback({
        text: isTimeout(error)
          ? 'O envio demorou demais. Confira a internet e tente de novo.'
          : 'Não consegui enviar a imagem agora. Tente de novo.',
        error: true,
      });
    } finally {
      setUploading(false);
    }
  }

  const CopyHeading = banner ? 'h3' : 'h2';
  const editor = (
    <>
      {banner ? (
        <form
          action={mediaPath}
          aria-labelledby={`banner-media-${bannerId}`}
          className="flex flex-col gap-4"
          encType="multipart/form-data"
          method="post"
          onSubmit={saveImage}
        >
          <h3 id={`banner-media-${bannerId}`} className="text-headline font-semibold">
            Imagem do banner
          </h3>
          <FileField
            accept="image/png,image/jpeg,image/webp"
            buttonLabel={imageVersion ? 'Escolher nova imagem' : 'Escolher imagem'}
            disabled={uploading || actionPending}
            file={selection?.file ?? null}
            hint="PNG, JPG ou WebP de até 20 MB. Para um melhor encaixe, use 2400 × 1200 px."
            id={`banner-file-${bannerId}`}
            inputRef={fileInput}
            label="Arquivo do banner"
            name="file"
            onFile={selectImage}
            required={!imageVersion}
          />
          <FloatingLabelInput
            disabled={uploading || actionPending}
            id={`banner-alt-${bannerId}`}
            label="Descrição da imagem"
            maxLength={300}
            name="alt"
            onChange={(event) => setImageAlt(event.currentTarget.value)}
            required
            value={imageAlt}
          />
          {uploadFeedback ? (
            <p
              className={
                uploadFeedback.error ? 'text-body text-destructive' : 'text-body text-foreground'
              }
              role={uploadFeedback.error ? 'alert' : undefined}
            >
              {uploadFeedback.text}
            </p>
          ) : null}
          <LiveRegion>{uploadFeedback?.error ? null : uploadFeedback?.text}</LiveRegion>
          <div className="flex flex-wrap gap-2">
            <Button
              className="w-fit"
              disabled={actionPending}
              loading={uploading}
              loadingText="Salvando imagem…"
              type="submit"
              variant="soft"
            >
              <Upload aria-hidden="true" />
              Salvar imagem no rascunho
            </Button>
            {selection ? (
              <Button
                className="w-fit"
                disabled={uploading}
                type="button"
                variant="ghost"
                onClick={clearSelection}
              >
                Cancelar seleção
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}

      <form
        action={formAction}
        aria-labelledby={`banner-copy-${bannerId || 'new'}`}
        className={
          banner ? 'flex flex-col gap-4 border-t border-border pt-4' : 'flex flex-col gap-4'
        }
        onChange={updatePreview}
      >
        <CopyHeading
          id={`banner-copy-${bannerId || 'new'}`}
          className="text-headline font-semibold"
        >
          Texto e botão do banner
        </CopyHeading>
        {banner ? <input name="id" type="hidden" value={banner.id} /> : null}
        <FloatingLabelInput
          defaultValue={initial.label}
          id={`banner-label-${bannerId || 'new'}`}
          label="Etiqueta (opcional)"
          maxLength={80}
          name="label"
        />
        <FloatingLabelInput
          defaultValue={initial.title}
          id={`banner-title-${bannerId || 'new'}`}
          label="Título do banner"
          maxLength={160}
          name="title"
          required
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor={`banner-description-${bannerId || 'new'}`}>Texto do banner</Label>
          <Textarea
            className="min-h-24"
            defaultValue={initial.description}
            id={`banner-description-${bannerId || 'new'}`}
            maxLength={600}
            name="description"
            required
          />
        </div>
        <FloatingLabelInput
          defaultValue={initial.buttonLabel}
          id={`banner-button-${bannerId || 'new'}`}
          label="Texto do botão"
          maxLength={80}
          name="buttonLabel"
          required
        />
        <FloatingLabelInput
          defaultValue={initial.destination}
          id={`banner-destination-${bannerId || 'new'}`}
          label="Destino (rota ou link https://)"
          maxLength={500}
          name="destination"
          required
        />
        <input name="position" type="hidden" value={banner?.position ?? 999} />
        {state.message ? (
          <p
            className={state.saved ? 'text-body text-foreground' : 'text-body text-destructive'}
            role={state.saved ? undefined : 'alert'}
          >
            {state.message}
          </p>
        ) : null}
        {/* Sempre presente: regiões criadas junto com o texto costumam não ser anunciadas. */}
        <LiveRegion>{state.saved ? state.message : null}</LiveRegion>
        <Button
          disabled={uploading || actionPending}
          loading={pending}
          loadingText="Salvando…"
          type="submit"
        >
          <Save aria-hidden="true" />
          {banner ? 'Salvar textos do rascunho' : 'Criar rascunho'}
        </Button>
      </form>

      {banner && action ? (
        // Um formulário só: cada botão manda a ação em `intent`, e a resposta aparece abaixo do
        // editor. Funciona também sem JavaScript.
        <form
          action={action}
          aria-busy={actionPending}
          className="flex flex-col gap-3 border-t border-border pt-4"
        >
          <input name="id" type="hidden" value={banner.id} />
          <div className="flex flex-wrap gap-2">
            <Button
              className="!w-fit"
              aria-describedby={publishBlocker ? `banner-publish-hint-${banner.id}` : undefined}
              disabled={
                uploading ||
                pending ||
                actionPending ||
                Boolean(publishBlocker) ||
                (banner.status === 'published' && !banner.draft && !uploaded)
              }
              name="intent"
              type="submit"
              value="publish"
            >
              <Send aria-hidden="true" data-icon="inline-start" />
              Publicar para alunas
            </Button>
            {banner.draft ? (
              <Button className="!w-fit" name="intent" type="submit" value="discard" variant="soft">
                <FileX aria-hidden="true" data-icon="inline-start" />
                Descartar rascunho
              </Button>
            ) : null}
            {banner.hasHistory && !banner.draft ? (
              <Button className="!w-fit" name="intent" type="submit" value="restore" variant="soft">
                <History aria-hidden="true" data-icon="inline-start" />
                Voltar à versão anterior
              </Button>
            ) : null}
            <Button
              aria-label="Mover banner para cima"
              disabled={isFirst}
              name="intent"
              size="icon"
              type="submit"
              value="up"
              variant="soft"
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              aria-label="Mover banner para baixo"
              disabled={isLast}
              name="intent"
              size="icon"
              type="submit"
              value="down"
              variant="soft"
            >
              <ArrowDown aria-hidden="true" />
            </Button>
            <Button className="!w-fit" name="intent" type="submit" value="archive" variant="soft">
              <Archive aria-hidden="true" data-icon="inline-start" />
              Arquivar banner
            </Button>
          </div>
          {publishBlocker ? (
            <p className="text-body text-muted-foreground" id={`banner-publish-hint-${banner.id}`}>
              {publishBlocker}
            </p>
          ) : null}
        </form>
      ) : null}
    </>
  );
  return (
    <article
      className={
        banner ? `${adminCard} @container gap-5` : '@container flex min-w-0 flex-col gap-5'
      }
    >
      <div>
        {banner ? (
          <>
            <h2
              id="banner-editor"
              tabIndex={-1}
              className="scroll-mt-10 text-title font-semibold wrap-anywhere"
            >
              Editar {banner.draft?.title ?? banner.title}
            </h2>
            <Button asChild size="inline" variant="ghost" className="w-fit px-3 whitespace-normal">
              <Link href="/admin/banners#banner-list">
                <ArrowLeft aria-hidden="true" />
                Voltar aos banners
              </Link>
            </Button>
          </>
        ) : null}
        <p className="text-body text-muted-foreground">
          {banner?.status === 'published'
            ? 'O banner atual continua visível até você publicar as mudanças.'
            : 'Salve o rascunho e a imagem antes de publicar.'}
        </p>
      </div>
      <div className="grid items-start gap-6 @3xl:grid-cols-2">
        <div className="flex flex-col gap-4">{editor}</div>
        <section
          aria-label="Prévia para alunas"
          className="rounded-2xl border border-border bg-background p-5"
        >
          <p className="flex items-start gap-2 text-body font-semibold text-foreground">
            <Eye
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0"
              size={20}
              absoluteStrokeWidth
            />
            <span className="min-w-0">
              Prévia para alunas{' '}
              {dirty || imageDirty
                ? '· alterações não salvas'
                : banner?.draft
                  ? '· rascunho salvo'
                  : ''}
            </span>
          </p>
          <div className="mt-4 overflow-hidden rounded-2xl bg-card shadow-card forced-colors:border forced-colors:border-[CanvasText]">
            {imageSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img alt={imageAlt} className="aspect-[2/1] w-full object-cover" src={imageSrc} />
            ) : (
              <div className="flex aspect-[2/1] items-center justify-center bg-muted p-5 text-center text-body text-muted-foreground">
                Imagem do banner ainda não enviada
              </div>
            )}
            <div className="p-5">
              <p className="text-sm text-muted-foreground">{preview.label}</p>
              <p className="mt-2 text-title font-semibold wrap-anywhere text-foreground">
                {preview.title || 'Título do banner'}
              </p>
              <p className="mt-2 text-body wrap-anywhere text-muted-foreground">
                {preview.description || 'O aviso aparece aqui.'}
              </p>
              <p className="mt-4 text-body font-semibold text-link">
                {preview.buttonLabel || 'Botão do banner'}
              </p>
            </div>
          </div>
        </section>
      </div>
    </article>
  );
}
