import {Routes} from '@angular/router';
import {ShellComponent} from './shell/shell.component';
import {ThumbnailsTaskComponent} from './tasks/thumbnails-task.component';
import {SceneComposerTaskComponent} from './tasks/scene-composer-task.component';
import {RadiusTaskComponent} from './tasks/radius-task.component';
import {DirectorTaskComponent} from './tasks/director-task.component';
import {TerrainLabTaskComponent} from './tasks/terrain-lab-task.component';
import {PlanetTaskComponent, planetTaskCanDeactivate} from './tasks/planet/planet-task.component';

export const routes: Routes = [
  {
    path: '',
    component: ShellComponent,
    children: [
      {path: 'thumbnails', component: ThumbnailsTaskComponent},
      {path: 'scenes', component: SceneComposerTaskComponent},
      {path: 'radius', component: RadiusTaskComponent},
      {path: 'director', component: DirectorTaskComponent},
      {path: 'terrain-lab', component: TerrainLabTaskComponent},
      {path: 'planet', component: PlanetTaskComponent, canDeactivate: [planetTaskCanDeactivate]},
      {path: '', redirectTo: 'thumbnails', pathMatch: 'full'}
    ]
  },
  {path: '**', redirectTo: ''}
];
