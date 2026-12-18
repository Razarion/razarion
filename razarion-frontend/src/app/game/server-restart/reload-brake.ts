/**
 * When the page last reloaded by itself. The server can answer the health check and still refuse the
 * connection: the page then reloaded every three seconds. The first reload comes at once, as after a
 * restart; the next one waits. Survives the reload in the session storage.
 */
export class ReloadBrake {
  static readonly MIN_GAP_MS = 30000;
  private static readonly KEY = 'raz.lastAutoReload';

  static mayReload(now: number, storage: Storage = sessionStorage): boolean {
    try {
      const last = Number(storage.getItem(ReloadBrake.KEY));
      // Later than now: the clock was set back
      return !last || now < last || now - last >= ReloadBrake.MIN_GAP_MS;
    } catch {
      return true; // no storage, no memory: better reload than never come back
    }
  }

  static onReload(now: number, storage: Storage = sessionStorage): void {
    try {
      storage.setItem(ReloadBrake.KEY, String(now));
    } catch {
      // see mayReload
    }
  }
}
