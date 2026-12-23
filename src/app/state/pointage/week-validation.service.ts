import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { PointageEmployeeService } from './pointage-employee.service';

export type WeekValidationStatus = 'validated' | 'partial' | 'pending';

export interface ValidationDay {
  date:        string;          // yyyy-MM-dd
  amount:      number;          // paie de l'employé
  hours:       number | null;   // pointage en heures
  isValidated: boolean;
  /** Validation impossible à annuler : journée payée ou compagnie facturée. */
  lockReason:  'paid' | 'billed' | null;
}
export interface ValidationCompany  { companyId: string; companyName: string; days: ValidationDay[]; }
export interface ValidationEmployee {
  employeeId:   string;
  employeeName: string;
  isLocked:     boolean;        // semaine entière validée
  status:       WeekValidationStatus;
  companies:    ValidationCompany[];
}
export interface WeekValidation { weekStart: string; weekEnd: string; employees: ValidationEmployee[]; }

/** Une journée d'un employé chez une compagnie. */
export interface DayKey { employeeId: string; companyId: string; date: string; }
export interface DaysResult { count: number; skipped: number; }

/** Validation des pointages par employé, compagnie et jour (api/pointage/validation). */
@Injectable({ providedIn: 'root' })
export class WeekValidationService {
  private readonly http  = inject(HttpClient);
  private readonly ptEmp = inject(PointageEmployeeService);

  load(week: string): Observable<WeekValidation> {
    return this.http.get<WeekValidation>(`/api/pointage/validation?week=${week}`);
  }
  validate(items: DayKey[]): Observable<DaysResult> { return this._post('validate', items); }
  cancel(items: DayKey[]):   Observable<DaysResult> { return this._post('cancel', items); }

  private _post(action: string, items: DayKey[]): Observable<DaysResult> {
    // Les semaines en mémoire des pages de pointage ne connaissent pas ce changement : elles seront relues
    return this.http.post<DaysResult>(`/api/pointage/validation/${action}`, { items }).pipe(tap(() => this.ptEmp.clearCache()));
  }
}
