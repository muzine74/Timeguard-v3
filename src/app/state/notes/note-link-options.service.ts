import { Injectable, computed, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../auth/auth.service';
import { EmployeesService } from '../employees/employees.service';
import { CompanyService } from '../compagny/Company.service';
import { InvoiceService } from '../invoice/invoice.service';
import { NoteLinkType } from './notes.service';
import { httpErrorMessage } from '../../vue/shared/http-error';

export interface NoteLinkOption { id: string; label: string; }

/**
 * Listes des entités auxquelles une note peut être liée (employés, compagnies, factures).
 * Chargées une seule fois à la demande via les services existants, partagées entre
 * l'éditeur de liens et les filtres de la page Notes.
 *
 * Session employé (sans « employees.edit ») : employés = lui-même + ceux dont il est responsable,
 * compagnies = celles auxquelles il est associé (`GET api/notes/link-options`), aucune facture.
 * L'API applique les mêmes limites à l'enregistrement.
 */
@Injectable({ providedIn: 'root' })
export class NoteLinkOptionsService {
  // Liste mémorisée : mêmes objets tant que la liste des employés ne change pas
  // (sinon les <option> sont recréées à chaque rendu et le <select> perd sa sélection).
  private readonly allEmployees = computed<NoteLinkOption[]>(() =>
    this.empSvc.list()
      .map(e => ({ id: e.employeeId, label: e.employeeName }))
      .sort((a, b) => a.label.localeCompare(b.label)));
  private readonly scoped = signal<{ key: string; employees: NoteLinkOption[]; companies: NoteLinkOption[] } | null>(null);
  private scopedLoading = '';
  private readonly employees = computed<NoteLinkOption[]>(() =>
    this.employeeSession() ? (this.scoped()?.employees ?? []) : this.allEmployees());
  private readonly companies = signal<NoteLinkOption[] | null>(null);
  private readonly bills     = signal<NoteLinkOption[] | null>(null);
  /** Dernière erreur de chargement (affichée par l'éditeur ; ignorée par les filtres). */
  readonly error = signal('');

  constructor(
    private empSvc:     EmployeesService,
    private companySvc: CompanyService,
    private invoiceSvc: InvoiceService,
    private auth:       AuthService,
    private http:       HttpClient,
  ) {}

  /** Session employé : liens limités, pas de lien vers une facture. */
  readonly employeeSession = computed(() => !this.auth.hasPerm('employees.edit'));

  /** Types de lien proposés (éditeur et filtres) : sans « factures » en session employé. */
  linkTypes(): NoteLinkType[] {
    return this.employeeSession() ? ['employee', 'company'] : ['employee', 'company', 'bill'];
  }

  options(type: NoteLinkType | ''): NoteLinkOption[] {
    switch (type) {
      case 'employee': return this.employees();
      case 'company':  return this.employeeSession() ? (this.scoped()?.companies ?? []) : (this.companies() ?? []);
      case 'bill':     return this.employeeSession() ? [] : (this.bills() ?? []);
      default:         return [];
    }
  }

  /** trackBy des <option> : garde les éléments DOM (et donc la sélection) entre deux rendus. */
  readonly trackById = (_: number, o: NoteLinkOption) => o.id;

  label(type: NoteLinkType, id: string): string | undefined {
    const key = id.toLowerCase();
    return this.options(type).find(o => o.id.toLowerCase() === key)?.label;
  }

  /** silent : pas de message d'erreur (préchargement des filtres, droits variables selon l'utilisateur). */
  ensure(type: NoteLinkType, silent = false): void {
    const fail = (err: { status?: number }) => {
      if (!silent) this.error.set(httpErrorMessage(err, `Impossible de charger la liste`));
    };

    if (this.employeeSession()) {
      if (type !== 'bill') this.ensureScoped(fail);
      return;
    }
    if (type === 'employee' && this.empSvc.list().length === 0) {
      this.empSvc.loadList();
    } else if (type === 'company' && this.companies() === null) {
      this.companies.set([]);   // évite les appels concurrents
      this.companySvc.getAll().subscribe({
        next: list => this.companies.set(list
          .map(c => ({ id: c.companyId, label: c.companyName }))
          .sort((a, b) => a.label.localeCompare(b.label))),
        error: err => { this.companies.set(null); fail(err); },
      });
    } else if (type === 'bill' && this.bills() === null) {
      this.bills.set([]);
      this.invoiceSvc.getAll().subscribe({
        next: list => this.bills.set(list
          .filter(b => b.parentBillIdentifier === null)
          .map(b => ({ id: b.billId, label: `${b.billNumber} — ${b.companyName}` }))),
        error: err => { this.bills.set(null); fail(err); },
      });
    }
  }

  /** Listes de la session employé, rechargées si l'utilisateur connecté change. */
  private ensureScoped(fail: (err: { status?: number }) => void): void {
    const key = this.auth.employeeId() ?? '';
    if (this.scoped()?.key === key || this.scopedLoading === key) return;
    this.scopedLoading = key;
    const map = (l: { id: string; label: string }[] | undefined) => (l ?? []).map(o => ({ id: o.id, label: o.label }));
    this.http.get<{ managed: boolean; employees?: { id: string; label: string }[]; companies?: { id: string; label: string }[] }>(
      '/api/notes/link-options').subscribe({
      next: r => { this.scopedLoading = ''; this.scoped.set({ key, employees: map(r.employees), companies: map(r.companies) }); },
      error: err => { this.scopedLoading = ''; fail(err); },
    });
  }
}
