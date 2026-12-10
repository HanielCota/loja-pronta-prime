import { getActiveSession } from '@/features/auth/server/session';
import { StoreProgressCard } from '../components/store-progress-card';
import { automaticStoreEnabled } from './flow';
import { readStoreProgress } from './progress';

/** O card da montagem em toda página da área da aluna, enquanto houver o que mostrar. */
export async function StoreProgressSlot() {
  if (automaticStoreEnabled() === false) return null;
  const session = await getActiveSession();
  if (session === null) return null;
  const progress = await readStoreProgress(session.user.id).catch(() => null);
  if (progress === null || (progress.step !== 'building' && progress.noticePending === false)) {
    return null;
  }
  return <StoreProgressCard initial={progress} />;
}
