import {HttpContextToken} from '@angular/common/http';

/**
 * The path of the server that runs the player's planet, "" for the root - set by the WASM client
 * (PlanetPath.java) when a server answers that the planet runs elsewhere. See
 * docs/game-design/planet-split.md.
 */
export function getPlanetPath(): string {
  try {
    return localStorage.getItem('razarion.planetPath') ?? '';
  } catch (e) {
    return '';
  }
}

/** The next page starts at the server with this path, as PlanetPath.set does on the WASM side. */
export function setPlanetPath(path: string): void {
  if (path) {
    localStorage.setItem('razarion.planetPath', path);
  } else {
    localStorage.removeItem('razarion.planetPath');
  }
}

/**
 * The server a request is for, by its path; null: the one of the player's planet. For the backend page,
 * which asks the servers of all planets.
 */
export const PLANET_PATH = new HttpContextToken<string | null>(() => null);
