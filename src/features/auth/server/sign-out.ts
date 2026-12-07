'use server';

import { runAsStudent } from '@/features/staff/server/impersonation';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/server/auth/auth';

/** Clear the stored session and session cookie, then return to sign-in. */
export async function signOut() {
  return runAsStudent('signOut', async () => {
    await auth.api.signOut({ headers: await headers() });
    redirect('/entrar');
  });
}
