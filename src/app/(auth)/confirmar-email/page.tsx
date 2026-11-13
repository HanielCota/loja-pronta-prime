import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { BrandCard } from '@/components/brand/brand-card';
import { CardHeading } from '@/components/brand/card-heading';
import { AuthErrorAlert } from '@/features/auth/components/auth-error-alert';
import { ConfirmEmailButton } from '@/features/auth/components/confirm-email-button';
import { emailVerificationResultHref } from '@/features/auth/links';
import { sanitizeRedirect } from '@/features/auth/redirect';
import { submitEmailConfirmation } from '@/features/auth/server/confirm-email';
import { getParam, type SearchParams } from '@/lib/search-params';
import { EMAIL_VERIFICATION_TOKEN_PATTERN } from '@/server/auth/email-verification-token';

export const metadata: Metadata = {
  title: 'Confirmar email',
  robots: { index: false, follow: false },
};

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const token = getParam(params.token);
  const next = sanitizeRedirect(getParam(params.next));
  if (!token || !EMAIL_VERIFICATION_TOKEN_PATTERN.test(token)) {
    redirect(emailVerificationResultHref(false, next));
  }

  const error = getParam(params.error);
  return (
    <BrandCard>
      <CardHeading
        title="Confirme seu email"
        description="Depois, entre com seu email e sua senha."
      />
      <form action={submitEmailConfirmation} className="flex flex-col gap-5">
        {error === 'rate_limited' || error === 'unknown' ? <AuthErrorAlert code={error} /> : null}
        <input type="hidden" name="token" value={token} />
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <ConfirmEmailButton />
      </form>
    </BrandCard>
  );
}
