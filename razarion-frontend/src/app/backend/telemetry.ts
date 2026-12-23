import {RemoteLogging} from './remote-logging';

/**
 * Periodic measurement lines - [RenderTelemetry] from the renderer, [PlanetServiceTracker] and
 * [PathingServiceTracker] from the worker - go to the server through their own endpoint, not
 * through the console.
 *
 * They used to be console.warn lines that AppComponent's console hook forwarded. That put a
 * measurement into every warning filter, and it spent the forwarding budget (20 lines per 10 s)
 * that real warnings and errors need. They no longer appear on the console at all - the server log
 * is where they are read. The server writes each line to its log unchanged, so
 * render-telemetry-report.ps1 and the Cloud Logging queries read them as before.
 */
export class Telemetry {
  static readonly URL = '/rest/remote_logging/telemetry';

  /** Installs the entry point the TeaVM client hands worker lines to (TeaVMClientGameEngineControl). */
  static install(): void {
    (window as any).RAZ_telemetry = (line: string) => Telemetry.send(line);
  }

  static send(line: string): void {
    if (!Telemetry.allow()) {
      return;
    }
    try {
      const nav = navigator as Navigator & { deviceMemory?: number };
      fetch(Telemetry.URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          message: line,
          userAgent: nav.userAgent ?? null,
          hardwareConcurrency: nav.hardwareConcurrency ?? null,
          deviceMemory: nav.deviceMemory ?? null
        }),
        keepalive: true
      }).catch(() => {
      });
    } catch (e) {
    }
  }

  /**
   * Not while the server is known to be gone, and not from the director page: that is the social
   * pipeline filming PROD, not a player, and its numbers would pass for a player's.
   */
  static allow(): boolean {
    return !RemoteLogging.isSuspended() && !RemoteLogging.isDirectorPage();
  }
}
