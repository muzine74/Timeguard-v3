import { Routes } from '@angular/router';
import { permGuard, anyPermGuard, homeGuard, superUserGuard, authGuard } from './state/auth/auth.guard';
import { PERM } from './state/auth/permissions';

export const routes: Routes = [
  // Redirection par permission
  {
    path: '',
    canActivate: [homeGuard],
    loadComponent: () => import('./vue/pages/not-found/not-found.component').then(m => m.NotFoundComponent)
  },
  {
    path: 'login',
    loadComponent: () => import('./vue/pages/login/login.component').then(m => m.LoginComponent)
  },
  {
    // Page de présentation publique
    path: 'bienvenue',
    loadComponent: () => import('./vue/pages/landing/landing.component').then(m => m.LandingComponent)
  },
  {
    path: 'register',
    loadComponent: () => import('./vue/pages/register/register.component').then(m => m.RegisterComponent)
  },
  {
    path: 'nouveau-mot-de-passe',
    loadComponent: () => import('./vue/pages/reset-password/reset-password.component').then(m => m.ResetPasswordComponent)
  },
  {
    path: 'providers',
    canActivate: [superUserGuard],
    loadComponent: () => import('./vue/pages/providers/providers.component').then(m => m.ProvidersComponent)
  },
  {
    // Historique des requêtes envoyées à la base : chaque entreprise voit le sien (droit « journal.view ») ;
    // le super utilisateur voit toutes les entreprises. L'API impose la limite, pas seulement cette garde.
    path: 'journal',
    canActivate: [permGuard(PERM.journalView)],
    loadComponent: () => import('./vue/pages/query-log/query-log.component').then(m => m.QueryLogComponent)
  },
  {
    // Suppression définitive (facture / employé / compagnie + toutes leurs références) :
    // permission « data.purge » (sa propre entreprise) ou super utilisateur (toutes)
    path: 'purge',
    canActivate: [permGuard(PERM.dataPurge)],
    loadComponent: () => import('./vue/pages/purge/purge.component').then(m => m.PurgeComponent)
  },

  // ── Accueil : ce qui demande l'attention (sections selon les permissions) ─
  {
    path: 'accueil',
    canActivate: [authGuard],
    loadComponent: () => import('./vue/pages/dashboard/dashboard.component').then(m => m.DashboardComponent)
  },

  // ── Pointage ─────────────────────────────────────────────────────────────
  {
    path: 'pointage',
    canActivate: [permGuard(PERM.pointageView)],
    loadComponent: () => import('./vue/pages/pointage/pointage.page').then(m => m.PointagePage)
  },

  // ── Employés ─────────────────────────────────────────────────────────────
  {
    path: 'employees',
    canActivate: [permGuard(PERM.employeesView)],
    loadComponent: () => import('./vue/pages/employee-details/employee-details.component').then(m => m.EmployeeDetailsComponent)
  },
  // Ancienne page « Profil employé » : fusionnée dans « Modifier employé »
  { path: 'employees/validation', redirectTo: 'employees/edit', pathMatch: 'full' },
  {
    // Validation par employé, compagnie et jour (même droit de page que la liste des pointages)
    path: 'employees/valider-semaines',
    canActivate: [permGuard(PERM.pointageValidate)],
    loadComponent: () => import('./vue/pages/week-validation/week-validation.component').then(m => m.WeekValidationComponent)
  },
  // Ancienne page « Hiérarchie » : fusionnée dans « Équipe » (/team)
  { path: 'employees/hierarchy', redirectTo: 'team', pathMatch: 'full' },
  {
    path: 'employees/new',
    canActivate: [permGuard(PERM.employeesCreate)],
    loadComponent: () => import('./vue/pages/employee-create/employee-create.component').then(m => m.EmployeeCreateComponent)
  },
  {
    path: 'employees/edit',
    canActivate: [permGuard(PERM.employeesEdit)],
    loadComponent: () => import('./vue/pages/employee-edit/employee-edit.component').then(m => m.EmployeeEditComponent)
  },
  {
    // Page « Lier employés et compagnies », mode « Par compagnie » (le mode « Par employé » est /companies/assign)
    path: 'employees/assign',
    canActivate: [permGuard(PERM.employeesEdit)],
    data: { mode: 'company' },
    loadComponent: () => import('./vue/pages/link-assign/link-assign.component').then(m => m.LinkAssignComponent)
  },
  {
    path: 'employees/t4a',
    canActivate: [permGuard(PERM.employeesEdit)],
    loadComponent: () => import('./vue/pages/t4a-generate/t4a-generate.component').then(m => m.T4aGenerateComponent)
  },
  {
    path: 'employees/pricing',
    canActivate: [permGuard(PERM.employeesEdit)],
    loadComponent: () => import('./vue/pages/employee-pricing/employee-pricing.component').then(m => m.EmployeePricingComponent)
  },
  {
    // Page unique « Paiements employés » (fusion avec « Jours travaillés / Revenus », 2026-10)
    path: 'employees/payments',
    canActivate: [permGuard(PERM.paymentsManage)],
    loadComponent: () => import('./vue/pages/employee-worked-days/employee-worked-days.component').then(m => m.EmployeeWorkedDaysComponent)
  },
  {
    path: 'bank-statement',
    canActivate: [permGuard(PERM.paymentsManage)],
    loadComponent: () => import('./vue/pages/bank-statement/bank-statement.component').then(m => m.BankStatementComponent)
  },
  { path: 'employees/worked-days', redirectTo: 'employees/payments', pathMatch: 'full' },
  {
    path: 'employees/credentials',
    canActivate: [permGuard(PERM.credentialsManage)],
    loadComponent: () => import('./vue/pages/employee-credentials/employee-credentials.component').then(m => m.EmployeeCredentialsComponent)
  },
  {
    path: 'employees/:id',
    canActivate: [permGuard(PERM.employeesView)],
    loadComponent: () => import('./vue/pages/employee-details/employee-details.component').then(m => m.EmployeeDetailsComponent)
  },
  {
    path: 'employees/:id/edit',
    canActivate: [permGuard(PERM.employeesEdit)],
    loadComponent: () => import('./vue/pages/employee-edit/employee-edit.component').then(m => m.EmployeeEditComponent)
  },

  // ── Compagnies ────────────────────────────────────────────────────────────
  {
    path: 'companies/new',
    canActivate: [permGuard(PERM.companiesEdit)],
    loadComponent: () => import('./vue/pages/company-form/company-form.component').then(m => m.CompanyFormComponent)
  },
  {
    path: 'companies/edit',
    canActivate: [permGuard(PERM.companiesEdit)],
    loadComponent: () => import('./vue/pages/Company-edit/Company-edit.component').then(m => m.CompanyEditComponent)
  },
  {
    // Calendrier du mois : compagnies à travailler chaque jour, d'après leur planning
    path: 'companies/calendrier',
    canActivate: [permGuard(PERM.companiesEdit)],
    loadComponent: () => import('./vue/pages/company-calendar/company-calendar.component').then(m => m.CompanyCalendarComponent)
  },
  {
    // Page « Lier employés et compagnies », mode « Par employé » (le mode « Par compagnie » est /employees/assign)
    path: 'companies/assign',
    canActivate: [permGuard(PERM.companiesEdit)],
    data: { mode: 'employee' },
    loadComponent: () => import('./vue/pages/link-assign/link-assign.component').then(m => m.LinkAssignComponent)
  },
  {
    path: 'companies/:id/edit',
    canActivate: [permGuard(PERM.companiesEdit)],
    loadComponent: () => import('./vue/pages/Company-edit/Company-edit.component').then(m => m.CompanyEditComponent)
  },

  // ── Communications (historique par compagnie et par employé) ─────────────
  {
    // Compagnies : « companies.edit » ; employés : « employees.edit » (l'API ne renvoie que ce qui est permis)
    path: 'communications',
    canActivate: [anyPermGuard(PERM.companiesEdit, PERM.employeesEdit)],
    loadComponent: () => import('./vue/pages/communications/communications.component').then(m => m.CommunicationsComponent)
  },

  // ── Factures ─────────────────────────────────────────────────────────────
  {
    path: 'invoices',
    canActivate: [permGuard(PERM.invoicesView)],
    loadComponent: () => import('./vue/pages/invoice-manage/invoice-manage.component').then(m => m.InvoiceManageComponent)
  },
  {
    path: 'invoices/new',
    canActivate: [permGuard(PERM.invoicesEdit)],
    loadComponent: () => import('./vue/pages/invoice-generate/invoice-generate.component').then(m => m.InvoiceGenerateComponent)
  },
  {
    path: 'invoices/from-timesheets',
    canActivate: [permGuard(PERM.invoicesEdit)],
    loadComponent: () => import('./vue/pages/invoice-from-timesheets/invoice-from-timesheets.component').then(m => m.InvoiceFromTimesheetsComponent)
  },
  {
    path: 'invoices/send',
    canActivate: [permGuard(PERM.invoicesSend)],
    loadComponent: () => import('./vue/pages/invoice-send/invoice-send.component').then(m => m.InvoiceSendComponent)
  },

  // ── Rapports ──────────────────────────────────────────────────────────
  {
    path: 'invoices/report',
    canActivate: [permGuard(PERM.invoicesView)],
    loadComponent: () =>
      import('./vue/pages/invoice-report/invoice-report.component')
        .then(m => m.InvoiceReportComponent)
  },
  // Ancienne page « Téléchargement des factures » : remplacée par le Rapport de factures
  { path: 'invoices/download', redirectTo: 'invoices/report', pathMatch: 'full' },
  // Deux sous-pages : Calcul de prix (/prix) et Calculateur de taxes (/prix/taxes)
  {
    path: 'prix',
    canActivate: [permGuard(PERM.invoicesView)],
    data: { view: 'price' },
    loadComponent: () =>
      import('./vue/pages/price-calculator/price-calculator.component')
        .then(m => m.PriceCalculatorComponent)
  },
  {
    path: 'prix/taxes',
    canActivate: [permGuard(PERM.invoicesView)],
    data: { view: 'tax' },
    loadComponent: () =>
      import('./vue/pages/price-calculator/price-calculator.component')
        .then(m => m.PriceCalculatorComponent)
  },
  {
    path: 'cheques',
    canActivate: [permGuard(PERM.paymentsManage)],
    loadComponent: () => import('./vue/pages/cheques/cheques.component').then(m => m.ChequesComponent)
  },
  {
    path: 'charges',
    canActivate: [permGuard(PERM.invoicesView)],
    loadComponent: () =>
      import('./vue/pages/charges/charges.component')
        .then(m => m.ChargesComponent)
  },

  // ── Statistiques ─────────────────────────────────────────────────────────
  {
    path: 'stats',
    canActivate: [permGuard(PERM.statsView)],
    loadComponent: () => import('./vue/pages/stats/stats.component').then(m => m.StatsComponent)
  },
  {
    path: 'stats/card/:key',
    canActivate: [permGuard(PERM.statsView)],
    loadComponent: () => import('./vue/pages/stats-card-detail/stats-card-detail.component').then(m => m.StatsCardDetailComponent)
  },
  {
    path: 'stats/employee/:id',
    canActivate: [permGuard(PERM.statsView)],
    loadComponent: () => import('./vue/pages/stats-employee-detail/stats-employee-detail.component').then(m => m.StatsEmployeeDetailComponent)
  },
  {
    path: 'stats/company/:id',
    canActivate: [permGuard(PERM.statsView)],
    loadComponent: () => import('./vue/pages/stats-company-detail/stats-company-detail.component').then(m => m.StatsCompanyDetailComponent)
  },

  // ── Notes ────────────────────────────────────────────────────────────────
  {
    path: 'notes',
    canActivate: [authGuard],
    loadComponent: () => import('./vue/pages/notes/notes.component').then(m => m.NotesComponent)
  },
  {
    // Calendrier personnel (événements, rendez-vous, rencontres) : tout utilisateur lié à un employé.
    // « calendar.manage » : calendriers de tous les employés.
    path: 'calendrier',
    canActivate: [authGuard],
    loadComponent: () => import('./vue/pages/calendar/calendar.component').then(m => m.CalendarComponent)
  },
  {
    // Mon travail → Session employé → Documents : feuillets T4A de l'employé connecté
    path: 'mes-documents',
    canActivate: [authGuard],
    loadComponent: () => import('./vue/pages/my-documents/my-documents.component').then(m => m.MyDocumentsComponent)
  },
  {
    path: 'team',
    canActivate: [authGuard],
    loadComponent: () => import('./vue/pages/team/team.component').then(m => m.TeamComponent)
  },
  // Mes entreprises : comptes reliés dans plusieurs entreprises et bascule (chacun gère ses propres comptes).
  // Pas en session employé (sans employees.edit) : lien masqué dans le menu et page fermée.
  {
    path: 'mes-entreprises',
    canActivate: [permGuard(PERM.employeesEdit)],
    loadComponent: () => import('./vue/pages/my-companies/my-companies.component').then(m => m.MyCompaniesComponent)
  },
  {
    path: 'aide',
    canActivate: [authGuard],
    loadComponent: () => import('./vue/pages/help/help.component').then(m => m.HelpComponent)
  },

  // ── Groupes & accès ───────────────────────────────────────────────────────
  {
    path: 'groups',
    canActivate: [permGuard(PERM.groupsManage)],
    loadComponent: () => import('./vue/pages/groups-manage/groups-manage.component').then(m => m.GroupsManageComponent)
  },

  // ── Configuration ─────────────────────────────────────────────────────────
  {
    path: 'config',
    canActivate: [permGuard(PERM.configManage)],
    loadComponent: () => import('./vue/pages/app-config/app-config.component').then(m => m.AppConfigComponent)
  },

  { path: '**', loadComponent: () => import('./vue/pages/not-found/not-found.component').then(m => m.NotFoundComponent) }
];
