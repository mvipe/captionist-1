'use client';

const VIDEO = /\.(mp4|mov|m4v|webm|mkv)$/i, AUDIO = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;
/** Windows often reports no type at all for .mov and .m4a, so trust the name too. */
export function mediaKind(f: File): 'video' | 'audio' | null {
  if (f.type.startsWith('video/') || VIDEO.test(f.name)) return 'video';
  if (f.type.startsWith('audio/') || AUDIO.test(f.name)) return 'audio';
  return null;
}
export const MEDIA_ACCEPT = 'video/mp4,video/quicktime,video/webm,.mov,.m4v,.mkv,audio/*,.mp3,.wav,.m4a';
export const contentTypeOf = (f: File) => f.type || (/\.mov$/i.test(f.name) ? 'video/quicktime' : mediaKind(f) === 'audio' ? 'audio/mpeg' : 'video/mp4');

export async function mediaDuration(f: File): Promise<number> {
  const url = URL.createObjectURL(f);
  try {
    return await new Promise<number>((ok) => {
      const v = document.createElement('video'); v.preload = 'metadata';
      const end = (n: number) => { v.removeAttribute('src'); ok(n); };
      v.onloadedmetadata = () => end(isFinite(v.duration) ? v.duration : 0); v.onerror = () => end(0); setTimeout(() => end(0), 8000); v.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}

/** A small JPEG for the project card, so the dashboard does not have to
 *  stream every full video just to show a picture. */
export async function thumbnail(f: File): Promise<Blob | null> {
  const url = URL.createObjectURL(f);
  try {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(); setTimeout(bad, 8000); });
    await new Promise<void>((ok) => { v.onseeked = () => ok(); setTimeout(ok, 3000); v.currentTime = Math.min(1, (v.duration || 2) / 3); });
    if (!v.videoWidth) return null;
    const c = document.createElement('canvas'), k = 480 / Math.max(v.videoWidth, v.videoHeight);
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.78));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
