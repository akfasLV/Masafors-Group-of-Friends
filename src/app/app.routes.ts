import { Routes } from '@angular/router';
import { siteConfig } from './core/site-config';

const homeComponent = siteConfig.modules.ownedGames.enabled
  ? () => import('./features/owned-games/owned-games').then(({ OwnedGames }) => OwnedGames)
  : () => import('./features/module-disabled/module-disabled').then(({ ModuleDisabled }) => ModuleDisabled);

export const routes: Routes = [
  {
    path: '',
    loadComponent: homeComponent,
    title: siteConfig.modules.ownedGames.enabled
      ? `${siteConfig.modules.ownedGames.navigationLabel} | ${siteConfig.site.name}`
      : siteConfig.site.name,
  },
  { path: '**', redirectTo: '' },
];
