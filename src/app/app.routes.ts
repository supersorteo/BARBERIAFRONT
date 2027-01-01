import { Routes } from '@angular/router';
import { adminGuard, barberoGuard, superAdminGuard, alreadyLoggedInGuard } from './auth.guard';
import { superAdminDeactivateGuard } from './guards/superadmin-deactivate.guard';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/corteo-home/corteo-home.component').then(m => m.CorteoHomeComponent) },
  { path: 'registro', loadComponent: () => import('./pages/registro/registro.component').then(m => m.RegistroComponent) },
  { path: 'terminos', loadComponent: () => import('./pages/terminos/terminos.component').then(m => m.TerminosComponent) },
  { path: 'pago/resultado', data: { noindex: true }, loadComponent: () => import('./pages/pago-resultado/pago-resultado.component').then(m => m.PagoResultadoComponent) },
  { path: 'pago/renovar', data: { noindex: true }, loadComponent: () => import('./pages/pago-renovar/pago-renovar.component').then(m => m.PagoRenovarComponent) },
  { path: 'login', data: { noindex: true }, loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent), canActivate: [alreadyLoggedInGuard] },
  { path: 'entrar', data: { noindex: true, entrar: true }, loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent), canActivate: [alreadyLoggedInGuard] },
  { path: 'admin', data: { noindex: true }, loadComponent: () => import('./pages/admin/admin.component').then(m => m.AdminComponent), canActivate: [adminGuard] },
  { path: 'mi-agenda', data: { noindex: true }, loadComponent: () => import('./pages/mi-agenda/mi-agenda.component').then(m => m.MiAgendaComponent), canActivate: [barberoGuard] },
  { path: 'superadmin', data: { noindex: true }, loadComponent: () => import('./pages/superadmin/superadmin.component').then(m => m.SuperAdminComponent), canActivate: [superAdminGuard], canDeactivate: [superAdminDeactivateGuard] },
  { path: ':slug/login', data: { noindex: true }, loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent), canActivate: [alreadyLoggedInGuard] },
  { path: ':slug/admin', data: { noindex: true }, loadComponent: () => import('./pages/admin/admin.component').then(m => m.AdminComponent), canActivate: [adminGuard] },
  { path: ':slug/mi-agenda', data: { noindex: true }, loadComponent: () => import('./pages/mi-agenda/mi-agenda.component').then(m => m.MiAgendaComponent), canActivate: [barberoGuard] },
  { path: ':slug', loadComponent: () => import('./pages/landing/landing.component').then(m => m.LandingComponent) },
  { path: '**', data: { noindex: true }, loadComponent: () => import('./pages/corteo-home/corteo-home.component').then(m => m.CorteoHomeComponent) }
];
