import { Injectable, signal, isDevMode } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, tap } from 'rxjs';
import { CompanyForm } from '../../models';
import { httpErrorMessage } from '../../vue/shared/http-error';

export interface ContactItem {
  contactId: string;
  name:      string;
  mail?:     string;
  phone?:    string;
  notes?:    string;
  isActive:  boolean;
}

export interface ContactRequest {
  name:     string;
  mail?:    string;
  phone?:   string;
  notes?:   string;
  isActive: boolean;
}

export interface CompanySummary {
  companyId:   string;
  companyName: string;
  isActive:    boolean;
}

export interface CompanyCreateResponse {
  companyId: string;
  message:   string;
}

@Injectable({ providedIn: 'root' })
export class CompanyService {
  private _saving = signal(false);
  private _error  = signal<string | null>(null);
  private _lastId = signal<string | null>(null);

  readonly saving = this._saving.asReadonly();
  readonly error  = this._error.asReadonly();
  readonly lastId = this._lastId.asReadonly();

  private get _dev() { return isDevMode(); }
  private log(...a: unknown[])  { if (this._dev) console.log('[CompanyService]', ...a); }
  private warn(...a: unknown[]) { if (this._dev) console.warn('[CompanyService]', ...a); }

  constructor(private http: HttpClient) {}

  // ── GET /api/companies ─────────────────────────────────
  getAll() {
    this.log('getAll() → GET /api/companies');
    return this.http.get<CompanySummary[]>('/api/companies').pipe(
      tap({
        next:  list => this.log(`✓ ${list.length} compagnie(s)`),
        error: err  => this.warn(`✕ GET /api/companies échoué (${err.status})`),
      })
    );
  }

  // ── GET /api/companies/{id} ─────────────────────────────
  getById(id: string) {
    this.log(`getById(${id}) → GET /api/companies/${id}`);
    return this.http.get<any>(`/api/companies/${id}`).pipe(
      tap({ error: err => this.warn(`✕ GET /api/companies/${id} échoué (${err.status})`, err.error) }),
      map((d: any): CompanyForm => ({
        companyName:       d.name        ?? d.companyName        ?? '',
        companyCode:       d.code        ?? d.companyCode        ?? '',
        isActive:          d.isActive    ?? false,
        note:              d.note        ?? '',
        civicNumber:       d.address?.civicNumber  ?? d.civicNumber  ?? '',
        suite:             d.address?.suite        ?? d.suite        ?? '',
        city:              d.address?.city         ?? d.city         ?? '',
        state:             d.address?.state        ?? d.state        ?? '',
        country:           d.address?.country      ?? d.country      ?? '',
        zipCode:           d.address?.zipCode      ?? d.zipCode      ?? '',
        addressNote:       d.address?.note         ?? d.addressNote  ?? '',
        tps:               d.taxes?.tps            ?? d.tps          ?? '',
        tvq:               d.taxes?.tvq            ?? d.tvq          ?? '',
        supplierCode:      d.supplierCode          ?? '',
        frequencePaiement: this._mapFreq(d.planning?.frequencePaiement ?? d.frequencePaiement),
        frequenceTravail:  this._mapFreq(d.planning?.frequenceTravail  ?? d.frequenceTravail),
        semaine1:          d.planning?.semaine1    ?? d.semaine1    ?? this._emptySemaine(),
        semaine2:          d.planning?.semaine2    ?? d.semaine2    ?? this._emptySemaine(),
        joursBiMensuel:    d.planning?.joursBiMensuel ?? d.joursBiMensuel ?? [],
        joursMensuel:      d.planning?.joursMensuel   ?? d.joursMensuel   ?? [],
        debutSemaine1:     d.planning?.debutSemaine1  ?? d.debutSemaine1  ?? null,
        modeFacturation:   (d.planning?.modeFacturation ?? d.modeFacturation) === 'Heure' ? 'Heure' : 'Visite',
        tauxHoraireClient:  d.planning?.tauxHoraireClient  ?? d.tauxHoraireClient  ?? null,
        tauxHoraireEmploye: d.planning?.tauxHoraireEmploye ?? d.tauxHoraireEmploye ?? null,
      }))
    );
  }

  /** Convertit les chaînes vides en null pour les champs validés côté API ([EmailAddress], [Phone]). */
  /** Même règle que l'API (CompanyService.HourlyRatesError) : en mode « Heure », taux client obligatoire (> 0) ;
   *  taux employé par défaut facultatif ; jamais négatifs. */
  static hourlyRatesError(form: CompanyForm): string | null {
    const client = form.tauxHoraireClient, emp = form.tauxHoraireEmploye;
    if ((client ?? 0) < 0 || (emp ?? 0) < 0) return 'Les taux horaires ne peuvent pas être négatifs.';
    if (form.modeFacturation === 'Heure' && !(Number(client) > 0))
      return 'Facturation par heure : indiquez le taux horaire client (supérieur à 0).';
    return null;
  }

  /** Courriel plausible (une arobase, un domaine avec un point, sans espace) — contrôle de saisie, l'API revalide. */
  static isEmail(value: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  }

  private _sanitize(form: CompanyForm): any {
    return { ...form };
  }

  private _mapFreq(val: any): CompanyForm['frequencePaiement'] {
    const map: Record<number, string> = { 0: 'hebdomadaire', 1: 'biHebdomadaire', 2: 'biMensuel', 3: 'mensuel' };
    if (typeof val === 'number') return (map[val] ?? 'hebdomadaire') as any;
    return val ?? 'hebdomadaire';
  }

  private _emptySemaine() {
    const j = () => ({ actif: false, compagnie: 0, employe: 0 });
    return { lundi:j(), mardi:j(), mercredi:j(), jeudi:j(), vendredi:j(), samedi:j(), dimanche:j() };
  }

  // ── POST /api/companies ─────────────────────────────────
  create(form: CompanyForm) {
    this.log('create() → POST /api/companies', form);
    this._saving.set(true);
    this._error.set(null);

    return this.http.post<CompanyCreateResponse>('/api/companies', this._sanitize(form)).pipe(
      tap({
        next: res => {
          this.log('✓ créée:', res);
          this._lastId.set(res?.companyId ?? null);
          this._saving.set(false);
        },
        error: err => {
          this.warn(`✕ POST échoué (${err.status})`, err.error);
          // Message du serveur (ex. code déjà utilisé) plutôt que le statut HTTP brut
          this._error.set(httpErrorMessage(err));
          this._saving.set(false);
        }
      })
    );
  }

  // ── PUT /api/companies/{id} ─────────────────────────────
  update(id: string, form: CompanyForm) {
    this.log(`update(${id}) → PUT /api/companies/${id}`, form);
    this._saving.set(true);
    this._error.set(null);

    return this.http.put<CompanyCreateResponse>(`/api/companies/${id}`, this._sanitize(form)).pipe(
      tap({
        next: res => {
          this.log('✓ mise à jour:', res);
          this._saving.set(false);
        },
        error: err => {
          this.warn(`✕ PUT /api/companies/${id} échoué (${err.status})`, err.error);
          // Message du serveur (ex. code déjà utilisé) plutôt que le statut HTTP brut
          this._error.set(httpErrorMessage(err));
          this._saving.set(false);
        }
      })
    );
  }

  reset(): void { this._error.set(null); this._lastId.set(null); }

  // ── GET /api/companies/{id}/contacts ───────────────────
  getContacts(companyId: string) {
    return this.http.get<ContactItem[]>(`/api/companies/${companyId}/contacts`);
  }

  // ── POST /api/companies/{id}/contacts ──────────────────
  addContact(companyId: string, req: ContactRequest) {
    return this.http.post<ContactItem>(`/api/companies/${companyId}/contacts`, req);
  }

  // ── PUT /api/companies/{id}/contacts/{contactId} ───────
  updateContact(companyId: string, contactId: string, req: ContactRequest) {
    return this.http.put<void>(`/api/companies/${companyId}/contacts/${contactId}`, req);
  }

  // ── PATCH /api/companies/{id}/contacts/{contactId}/toggle ─
  toggleContact(companyId: string, contactId: string) {
    return this.http.patch<void>(`/api/companies/${companyId}/contacts/${contactId}/toggle`, {});
  }

  // ── DELETE /api/companies/{id}/contacts/{contactId} ────
  deleteContact(companyId: string, contactId: string) {
    return this.http.delete<void>(`/api/companies/${companyId}/contacts/${contactId}`);
  }
}