import {Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {HttpClient as HttpClientAdapter, PlanetMgmtControllerClient, PlanetServerInfo} from '../generated/razarion-share';
import {getPlanetPath} from '../auth/planet-path';
import {TypescriptGenerator} from './typescript-generator';

/** What one planet's server answered; result is null when it did not. */
export interface PlanetAnswer<T> {
  server: PlanetServerInfo;
  result: T | null;
  error?: any;
}

/**
 * The servers of all planets, for the backend page. The databases are shared, but who is connected
 * and who has a base is known only to the server that runs the planet (docs/game-design/planet-split.md).
 * A plain call goes to the planet this browser last played on.
 */
@Injectable({providedIn: 'root'})
export class PlanetServersService {
  private known: Promise<PlanetServerInfo[]> | null = null;

  constructor(private httpClient: HttpClient) {
  }

  /** Lowest level first. Asked once; a failure is asked again and answered with the current server alone. */
  servers(): Promise<PlanetServerInfo[]> {
    if (this.known === null) {
      this.known = new PlanetMgmtControllerClient(this.adapter(getPlanetPath())).planetServers()
        .catch(reason => {
          this.known = null;
          console.warn('Planets not available, asking the current server only', reason);
          return [{planetId: 0, name: '', path: getPlanetPath(), minimalLevel: 1}];
        });
    }
    return this.known;
  }

  adapter(planetPath: string): HttpClientAdapter {
    return TypescriptGenerator.generateHttpClientAdapter(this.httpClient, planetPath);
  }

  /** The same call to every planet's server. One that is down does not take the others' answers with it. */
  askAll<T>(call: (adapter: HttpClientAdapter) => Promise<T>): Promise<PlanetAnswer<T>[]> {
    return this.servers().then(servers => Promise.all(servers.map(server =>
      call(this.adapter(server.path))
        .then((result): PlanetAnswer<T> => ({server, result}))
        .catch((error): PlanetAnswer<T> => ({server, result: null, error})))));
  }
}

/** The name of a planet; empty for a record that does not say, the id for a planet that is gone. */
export function planetName(servers: PlanetServerInfo[], planetId: number | null | undefined): string {
  if (planetId === null || planetId === undefined) {
    return '';
  }
  return servers.find(server => server.planetId === planetId)?.name ?? `Planet ${planetId}`;
}
