/** True only for a file inside this user's own folder of our storage bucket. */
export function isOwnStorageUrl(raw: unknown, uid: string): raw is string {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== 'https:' || u.hostname !== 'firebasestorage.googleapis.com') return false;
    const m = u.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!m) return false;
    const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || process.env.FIREBASE_STORAGE_BUCKET;
    if (bucket && m[1] !== bucket) return false;
    const path = decodeURIComponent(m[2]);
    return path.startsWith(`captionist/${uid}/`) && !path.includes('..');
  } catch { return false; }
}
