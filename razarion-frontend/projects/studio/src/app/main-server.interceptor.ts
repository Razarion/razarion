import {HttpInterceptorFn} from '@angular/common/http';
import {PLANET_PATH} from '../../../../src/app/auth/planet-path';

/**
 * The studio asks the main server unless a call names a planet. Otherwise AuthInterceptor would send it to
 * the planet this browser last played on: the game keeps that in the localStorage both pages share.
 */
export const mainServerInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.context.get(PLANET_PATH) === null) {
    request.context.set(PLANET_PATH, '');
  }
  return next(request);
};
