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
