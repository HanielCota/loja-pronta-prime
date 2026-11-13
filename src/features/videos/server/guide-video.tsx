import { VIDEOS, type VideoSlot } from '@/config/videos';
import { storageKeyVersion, versionedSrc } from '@/lib/storage-version';
import { getVideo } from './videos';

/** Render the optional guide video next to the written instructions. */
export async function GuideVideo({ slot }: { slot: VideoSlot }) {
  const video = await getVideo(slot);
  if (!video) {
    return null;
  }

  const path = `/loja-pronta/videos/${slot}`;
  return (
    // The rule cannot detect the optional track below.
    // eslint-disable-next-line jsx-a11y/media-has-caption
    <video
      src={versionedSrc(path, storageKeyVersion(video.key))}
      title={VIDEOS[slot].title}
      controls
      playsInline
      preload="metadata"
      className="aspect-video w-full rounded-3xl shadow-card"
    >
      {video.captionsKey ? (
        <track
          kind="captions"
          src={`${versionedSrc(path, storageKeyVersion(video.captionsKey))}&legenda=1`}
          srcLang="pt-BR"
          label="Português"
          default
        />
      ) : null}
    </video>
  );
}
