import { BRAND_NAME_MAX } from '@/config/brand';
import { PERSONAL_TOUCH_MAX } from '@/config/onboarding';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Textarea } from '@/components/ui/textarea';

/** O nome da loja que ela já tem na Shopee (uma linha, obrigatório). */
export function StoreNameField({
  text,
  describedBy,
  invalid,
  onText,
}: {
  text: string;
  describedBy?: string | undefined;
  invalid: boolean;
  onText: (value: string) => void;
}) {
  return (
    <FloatingLabelInput
      id="nome-da-loja"
      label="Nome da loja na Shopee"
      name="value"
      required
      autoComplete="organization"
      maxLength={BRAND_NAME_MAX}
      value={text}
      onChange={(event) => onText(event.target.value)}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      className="scroll-mb-28"
    />
  );
}

/** Texto livre e opcional (o toque pessoal). */
export function LongTextField({
  text,
  describedBy,
  onText,
}: {
  text: string;
  describedBy?: string | undefined;
  onText: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="toque-pessoal" className="text-body font-semibold">
        Seu toque pessoal <span className="font-normal text-muted-foreground">(opcional)</span>
      </label>
      <Textarea
        id="toque-pessoal"
        name="value"
        rows={4}
        maxLength={PERSONAL_TOUCH_MAX}
        value={text}
        onChange={(event) => onText(event.target.value)}
        aria-describedby={describedBy}
        className="scroll-mb-28"
      />
    </div>
  );
}
