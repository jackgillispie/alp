import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { CALLBACK_PATH } from './core/auth.service';

export const routes: Routes = [
  {
    path: '',
    canActivateChild: [authGuard],
    children: [
      {
        path: '',
        title: 'Identify · ALP Field Chemist',
        loadComponent: () =>
          import('./features/identify/identify.page').then((m) => m.IdentifyPage),
      },
      {
        path: 'chemical/:cid',
        title: 'Assessment · ALP Field Chemist',
        loadComponent: () =>
          import('./features/chemical/chemical.page').then((m) => m.ChemicalPage),
      },
      {
        path: 'unknown',
        title: 'Unknown material · ALP Field Chemist',
        loadComponent: () => import('./features/unknown/unknown.page').then((m) => m.UnknownPage),
      },
      {
        path: 'pack',
        title: 'Lab pack · ALP Field Chemist',
        loadComponent: () => import('./features/packing/packing.page').then((m) => m.PackingPage),
      },
      {
        path: 'sources',
        title: 'Sources & limits · ALP Field Chemist',
        loadComponent: () => import('./features/sources/sources.page').then((m) => m.SourcesPage),
      },
    ],
  },
  {
    path: CALLBACK_PATH.slice(1),
    loadComponent: () => import('./core/auth-callback').then((m) => m.AuthCallback),
  },
  { path: '**', redirectTo: '' },
];
