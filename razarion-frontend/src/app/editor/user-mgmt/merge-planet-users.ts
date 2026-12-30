import {PlanetServerInfo, UserBackendInfo} from '../../generated/razarion-share';
import {PlanetAnswer} from '../../backend/planet-servers.service';

/** A user with the planets his base and his connection are on. */
export type PlanetUser = UserBackendInfo & {
  basePlanet?: PlanetServerInfo;
  onlinePlanet?: PlanetServerInfo;
};

/**
 * The same list from every planet's server, as one. What stands in the database is the same in all of
 * them; base and connection come from the server that has them. For a player on his way, with a base on
 * both, the planet of his level counts.
 */
export function mergePlanetUsers(answers: PlanetAnswer<UserBackendInfo[]>[]): PlanetUser[] {
  const answered = answers.filter(answer => answer.result !== null);
  const merged = new Map<string, PlanetUser>();
  answered.forEach(({server, result}) => result!.forEach(user => {
    let row = merged.get(user.userId);
    if (!row) {
      // Without base and connection, whoever has them adds them below
      row = {...user, baseId: null};
      merged.set(user.userId, row);
    }
    const home = user.planetId === server.planetId;
    if (user.baseId !== null && user.baseId !== undefined && (!row.basePlanet || home)) {
      row.baseId = user.baseId;
      row.basePlanet = server;
    }
    if ((user.systemConnectionOpen || user.gameConnectionOpen) && (!row.onlinePlanet || home)) {
      row.onlinePlanet = server;
      row.systemConnectionOpen = user.systemConnectionOpen;
      row.systemConnectionLastMessageSent = user.systemConnectionLastMessageSent;
      row.systemConnectionLastMessageReceived = user.systemConnectionLastMessageReceived;
      row.gameConnectionOpen = user.gameConnectionOpen;
      row.gameConnectionLastMessageSent = user.gameConnectionLastMessageSent;
      row.gameConnectionLastMessageReceived = user.gameConnectionLastMessageReceived;
    }
  }));
  return [...merged.values()];
}
