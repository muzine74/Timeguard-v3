import { Injectable, signal, isDevMode } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { map, tap } from 'rxjs';
import { Employee, EmployeeFile, EmployeeForm } from '../../models';
import { httpErrorMessage } from '../../vue/shared/http-error';

@Injectable({ providedIn: 'root' })
export class EmployeesService {
  private _list    = signal<Employee[]>([]);
  private _loading = signal(false);
  private _error   = signal<string | null>(null);

  readonly list    = this._list.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error   = this._error.asReadonly();

  private log(...args: unknown[]): void {
    if (isDevMode()) console.log('[EmployeesService]', ...args);
  }
  private warn(...args: unknown[]): void {
    if (isDevMode()) console.warn('[EmployeesService]', ...args);
  }

  constructor(private http: HttpClient) {}

  // Mapper adapté au format réel de l'API :
  // { employeeId, nas, name, mail, phone, note, address:{civicNumber,suite,zipCode,city,state,country,note}, companies:[...] }
  private _map(raw: any): Employee {
    const addr = raw['address'] ?? {};
    const rawCompanies: any[] = raw['companies'] ?? raw['employeeCompagnies'] ?? raw['EmployeeCompagnies'] ?? [];
    // companyIds : liste de GUIDs retournée par GetAllEmployees (EmployeeSummaryResponse.CompanyIds)
    const companyIds: string[] = raw['companyIds'] ?? raw['CompanyIds'] ?? [];
    const compagnies = rawCompanies.length > 0
      ? rawCompanies.map((c: any) => ({
          compagnieId:   c['companyId']   ?? c['compagnieId']   ?? c['CompagnieId']   ?? c['id']   ?? '',
          compagnieName: c['companyName'] ?? c['compagnieName'] ?? c['CompagnieName'] ?? c['name'] ?? '',
          isActive:      c['isActive'] ?? c['IsActive'] ?? true,
        }))
      // Fallback depuis companyIds (liste summary) : pas de nom disponible
      : companyIds.map((id: string) => ({ compagnieId: id, compagnieName: '' }));
    return {
      employeeId:          raw['employeeId']      ?? raw['EmployeeId']      ?? '',
      employeeName:        raw['name']            ?? raw['employeeName']    ?? raw['EmployeeName']    ?? '',
      employeeMail:        raw['mail']            ?? raw['employeeMail']    ?? raw['EmployeeMail']    ?? '',
      isActive:            raw['isActive']        ?? raw['IsActive']        ?? true,
      employeePhone:       raw['phone']           ?? raw['employeePhone']   ?? raw['EmployeePhone']   ?? '',
      employeeNote:        raw['note']            ?? raw['employeeNote']    ?? raw['EmployeeNote']    ?? '',
      nas:                 raw['nas']             ?? raw['NAS']             ?? '',
      employeeCivicNumber: addr['civicNumber']    ?? addr['CivicNumber']    ?? raw['employeeCivicNumber'] ?? '',
      employeeSuite:       addr['suite']          ?? addr['Suite']          ?? raw['employeeSuite']   ?? '',
      employeeZipCode:     addr['zipCode']        ?? addr['ZipCode']        ?? raw['employeeZipCode'] ?? '',
      employeeCity:        addr['city']           ?? addr['City']           ?? raw['employeeCity']    ?? '',
      employeeState:       addr['state']          ?? addr['State']          ?? raw['employeeState']   ?? '',
      employeeCountry:     addr['country']        ?? addr['Country']        ?? raw['employeeCountry'] ?? '',
      employeeAdressNote:  addr['note']           ?? addr['Note']           ?? raw['employeeAdressNote'] ?? '',
      employeeType:        raw['employeeType'] ?? raw['EmployeeType'] ?? 'Permanent',
      modeRemuneration:    (raw['modeRemuneration'] ?? raw['ModeRemuneration']) === 'Heure' ? 'Heure' : 'Visite',
      tpsNumber:           raw['tpsNumber'] ?? raw['TpsNumber'] ?? '',
      tvqNumber:           raw['tvqNumber'] ?? raw['TvqNumber'] ?? '',
      isTeamLead:          !!(raw['isTeamLead'] ?? raw['IsTeamLead']),
      managerId:           raw['managerId'] ?? raw['ManagerId'] ?? null,
      managerName:         raw['managerName'] ?? raw['ManagerName'] ?? null,
      employeeCompagnies:  compagnies,
    };
  }

  // ── Liste ──────────────────────────────────────────────
  loadList(onlyActive = false): void {
    this.log('loadList() → GET /api/employee');
    this._loading.set(true);
    this._error.set(null);

    const url = onlyActive ? '/api/employee?onlyActive=true' : '/api/employee';
    this.http.get<unknown>(url).pipe(
      map(raw => {
        const list: any[] = Array.isArray(raw)
          ? raw as any[]
          : Array.isArray((raw as any)?.data)       ? (raw as any).data
          : Array.isArray((raw as any)?.result)     ? (raw as any).result
          : Array.isArray((raw as any)?.employees)  ? (raw as any).employees
          : [];
        return list.map(p => this._map(p));
      }),
    ).subscribe({
      next: d => {
        this._list.set(d);
        this._loading.set(false);
        this.log(`✓ ${d.length} employé(s)`);
      },
      error: err => {
        this.warn('✕ GET /api/employee échoué', err.status);
        this._error.set(httpErrorMessage(err, `Impossible de charger les employés`));
        this._loading.set(false);
      }
    });
  }

  // ── Fiche employé ──────────────────────────────────────
  getOne(id: string) {
    this.log(`getOne(${id}) → GET /api/employee/${id}`);
    return this.http.get<any>(`/api/employee/${id}`).pipe(
      map(p => this._map(p)),
    );
  }

  create(form: EmployeeForm) {
    this.log('create() → POST /api/employee');
    this._loading.set(true);
    this._error.set(null);
    return this.http.post<{ employeeId: string; message: string }>('/api/employee', {
      employeeName:        form.employeeName,
      employeeMail:        form.employeeMail,
      employeePhone:       form.employeePhone,
      employeeNote:        form.employeeNote,
      nas:                 form.nas,
      employeeType:        form.employeeType ?? 'Permanent',
      modeRemuneration:    form.modeRemuneration ?? 'Visite',
      tpsNumber:           (form.tpsNumber ?? '').trim(),
      tvqNumber:           (form.tvqNumber ?? '').trim(),
      isTeamLead:          !!form.isTeamLead,
      managerId:           form.managerId || null,
      employeeCivicNumber: form.employeeCivicNumber,
      employeeSuite:       form.employeeSuite,
      employeeZipCode:     form.employeeZipCode,
      employeeCity:        form.employeeCity,
      employeeState:       form.employeeState,
      employeeCountry:     form.employeeCountry,
      employeeAdressNote:  form.employeeAdressNote,
    }).pipe(
      tap({
        next:  () => this._loading.set(false),
        error: err => { this._error.set(httpErrorMessage(err)); this._loading.set(false); },
      }),
    );
  }

  // Arch #6 : update() (patch partiel mort) supprimé — utiliser updateFull()
  updateFull(id: string, form: EmployeeForm) {
    this.log(`updateFull(${id}) → PUT /api/employee/${id}`);
    this._loading.set(true);
    this._error.set(null);
    const n = (v: string | null | undefined) => (v?.trim() === '' ? null : v);
    return this.http.put<{ employeeId: string; message: string }>(`/api/employee/${id}`, {
      employeeName:        form.employeeName,
      employeeMail:        n(form.employeeMail),
      employeePhone:       n(form.employeePhone),
      employeeNote:        form.employeeNote,
      nas:                 form.nas,
      employeeType:        form.employeeType ?? 'Permanent',
      modeRemuneration:    form.modeRemuneration ?? 'Visite',
      tpsNumber:           (form.tpsNumber ?? '').trim(),
      tvqNumber:           (form.tvqNumber ?? '').trim(),
      isTeamLead:          !!form.isTeamLead,
      managerId:           form.managerId || null,
      employeeCivicNumber: form.employeeCivicNumber,
      employeeSuite:       form.employeeSuite,
      employeeZipCode:     form.employeeZipCode,
      employeeCity:        form.employeeCity,
      employeeState:       form.employeeState,
      employeeCountry:     form.employeeCountry,
      employeeAdressNote:  form.employeeAdressNote,
    }).pipe(
      tap({
        next:  () => this._loading.set(false),
        error: err => { this._error.set(httpErrorMessage(err)); this._loading.set(false); },
      }),
    );
  }

  setActive(id: string, isActive: boolean) {
    this.log(`setActive(${id}, ${isActive}) → PATCH /api/employee/${id}/active`);
    return this.http.patch<{ employeeId: string; isActive: boolean }>(
      `/api/employee/${id}/active`, { isActive }
    );
  }

  // ── Compagnies assignées ───────────────────────────────
  assignCompany(employeeId: string, companyId: string) {
    this.log(`assignCompany(${employeeId}, ${companyId})`);
    return this.http.post<void>(`/api/employee/${employeeId}/companies/${companyId}`, {});
  }

  unassignCompany(employeeId: string, companyId: string) {
    this.log(`unassignCompany(${employeeId}, ${companyId})`);
    return this.http.delete<void>(`/api/employee/${employeeId}/companies/${companyId}`);
  }

  // ── Fichiers ──────────────────────────────────────────
  getFiles(employeeId: string) {
    return this.http.get<EmployeeFile[]>(`/api/employee/${employeeId}/files`);
  }

  uploadFile(employeeId: string, file: File) {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<{ message: string; originalName: string }>(
      `/api/employee/${employeeId}/files`, form
    );
  }

  deleteFile(employeeId: string, fileId: string) {
    return this.http.delete<void>(`/api/employee/${employeeId}/files/${fileId}`);
  }

  /** Document visible ou non dans la session de l'employé. */
  setFileVisibility(employeeId: string, fileId: string, visible: boolean) {
    return this.http.patch<void>(`/api/employee/${employeeId}/files/${fileId}/visibility`, { visible });
  }

  downloadFile(employeeId: string, fileId: string) {
    return this.http.get(
      `/api/employee/${employeeId}/files/${fileId}/download`,
      { responseType: 'blob', observe: 'response' }
    );
  }

  /** Mon travail → Documents : documents partagés avec l'employé connecté (feuillets T4A). */
  getMyDocuments() {
    return this.http.get<EmployeeFile[]>('/api/employee/me/documents');
  }

  downloadMyDocument(fileId: string) {
    return this.http.get(`/api/employee/me/documents/${fileId}/download`, { responseType: 'blob' });
  }

  // ── WorkDates ─────────────────────────────────────────
  getWorkDates(empId: string, month?: string) {
    let p = new HttpParams();
    if (month) p = p.set('month', month);
    return this.http.get<any[]>(`/api/employee/${empId}/timelogs`, { params: p });
  }

  addWorkDate(empId: string, wd: object) {
    return this.http.post<any>(`/api/employee/${empId}/timelogs`, wd);
  }

  updateWorkDate(empId: string, wdId: number, patch: object) {
    return this.http.put<any>(`/api/employee/${empId}/timelogs/${wdId}`, patch);
  }

  deleteWorkDate(empId: string, wdId: number) {
    return this.http.delete<void>(`/api/employee/${empId}/timelogs/${wdId}`);
  }

  getStats(empId: string, month?: string) {
    let p = new HttpParams();
    if (month) p = p.set('month', month);
    return this.http.get<any>(`/api/employee/${empId}/stats`, { params: p });
  }
}
