import { clearPeople } from "./db";

// Browser only. Removes the church data saved on the device for offline use:
// the pages the service worker saved and the people list (names and roles).
// Reports waiting to be sent are kept, so logging out never loses one.
export async function clearOfflineData(): Promise<void> {
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("pages-")).map((k) => caches.delete(k)));
    }
    localStorage.removeItem("offline.lastWarm");
  } catch {
    // Storage blocked: nothing to clear.
  }
  await clearPeople().catch(() => {
    // IndexedDB unavailable: nothing was saved there.
  });
}

/**
 * Offline data is kept for a week after the device last reached the server
 * with a valid session. That covers a long stretch without internet, and it
 * also ends the case where a session expires and nobody presses "Sair".
 */
export const OFFLINE_DATA_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
const LAST_SYNC_KEY = "offline.lastSync";

/** Records that the server answered with this session's data just now. */
export function markSynced(): void {
  try {
    localStorage.setItem(LAST_SYNC_KEY, String(Date.now()));
  } catch {}
}

/**
 * Clears the offline data when the device has not synced for a week.
 * Pending reports are kept and are sent at the next login.
 * Returns true when it cleared something.
 */
export async function clearOfflineDataIfStale(): Promise<boolean> {
  let last = 0;
  try {
    last = Number(localStorage.getItem(LAST_SYNC_KEY)) || 0;
  } catch {
    return false; // Storage blocked: no way to know, keep everything.
  }
  if (!last) {
    // First run with this check (or storage was cleared): start counting now
    // instead of wiping a device that may have synced yesterday.
    markSynced();
    return false;
  }
  if (Date.now() - last < OFFLINE_DATA_MAX_AGE_MS) return false;
  await clearOfflineData();
  try {
    // If the app is online, a people download may have synced meanwhile; keep
    // that newer mark. Otherwise the next open starts a fresh week.
    if (localStorage.getItem(LAST_SYNC_KEY) === String(last)) localStorage.removeItem(LAST_SYNC_KEY);
  } catch {}
  return true;
}
