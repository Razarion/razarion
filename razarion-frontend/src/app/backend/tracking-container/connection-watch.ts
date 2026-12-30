import {OpenConnectionInfo} from '../../generated/razarion-share';
import {PlanetAnswer} from '../planet-servers.service';

/**
 * Compares who is connected with the poll before, planet by planet.
 *
 * A player counts as connected as soon as either half of the connection is open. A server that did
 * not answer keeps its last picture: read as an empty list it would announce every player leaving at
 * once and their return a minute later. The first answer of a server only establishes who was there.
 */
export class ConnectionWatch {
  /** Planet path -> user id -> label. */
  private known = new Map<string, Map<string, string>>();
  /** Where a player was last seen, to tell a flight to the next planet from an arrival. */
  private lastPlanet = new Map<string, string>();

  update(answers: PlanetAnswer<OpenConnectionInfo[]>[]): { joined: string[], left: string[] } {
    const joined: string[] = [];
    const left: string[] = [];
    const several = answers.length > 1;
    answers.forEach(({server, result}) => {
      if (result === null) {
        return;
      }
      const current = new Map<string, string>();
      result.forEach(info => current.set(info.userId, ConnectionWatch.label(info)));
      const previous = this.known.get(server.path);
      this.known.set(server.path, current);
      current.forEach((label, userId) => {
        if (previous && !previous.has(userId)) {
          const from = this.lastPlanet.get(userId);
          joined.push(!several ? label
            : from && from !== server.name ? `${label} (${from} → ${server.name})` : `${label} (${server.name})`);
        }
      });
      previous?.forEach((label, userId) => {
        if (!current.has(userId)) {
          left.push(several ? `${label} (${server.name})` : label);
        }
      });
    });
    // After all planets: the arrival above must still see where the player came from
    answers.forEach(({server, result}) =>
      result?.forEach(info => this.lastPlanet.set(info.userId, server.name)));
    return {joined, left};
  }

  reset(): void {
    this.known.clear();
    this.lastPlanet.clear();
  }

  /** The name if there is one; a uuid says nothing at tab width, so it is cut to its head. */
  private static label(info: OpenConnectionInfo): string {
    return info.name ? info.name : info.userId.substring(0, 8);
  }
}
