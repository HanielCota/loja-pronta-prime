import { PROFILE_PHOTO_MAX_BYTES } from '@/config/profile-photo';
import { profilePhotoId, profilePhotoKey } from '@/features/auth/profile-photo';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { privateImageNotFound, privateImageResponse } from '@/server/storage/private-image';

/** Serve the current profile photo for the authenticated account. */
export async function GET(request: Request, { params }: { params: Promise<{ foto: string }> }) {
  const session = await getActiveSession();
  const { foto } = await params;
  if (!session || needsFirstPassword(session.user) || profilePhotoId(session.user.image) !== foto) {
    return privateImageNotFound();
  }

  return privateImageResponse(request, profilePhotoKey(session.user.id, foto), {
    type: 'image/webp',
    maxBytes: PROFILE_PHOTO_MAX_BYTES,
  });
}
