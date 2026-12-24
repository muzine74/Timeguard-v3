import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';

export interface T4ASaveResponse {
  savedPath: string;
  /** Copie ajoutée aux Documents de l'employé. */
  fileId: string;
  fileName: string;
  emailSent: boolean;
  emailError: string | null;
}

export interface T4AData {
  employeeId: string;
  year: number;
  payerName: string;
  payerAddressLine1: string;
  payerAddressLine2: string;
  payerAddressLine3: string;
  payerAccountNumber: string;
  lastName: string;
  firstName: string;
  initials: string;
  addressLine1: string;
  addressLine2: string;
  addressLine3: string;
  sin: string;
  recipientAccountNumber: string;
  dentalBenefitsCode: string;
  pension: number;
  lumpSum: number;
  commissions: number;
  incomeTaxDeducted: number;
  annuities: number;
  feesForServices: number;
}

@Injectable({ providedIn: 'root' })
export class T4AService {
  constructor(private http: HttpClient) {}

  suggest(employeeId: string, year: number) {
    return this.http.get<T4AData & { error?: string }>('/api/t4a/suggest', {
      params: { employeeId, year: year.toString() },
    });
  }

  /** keepCopy : garde aussi une copie dans les Documents de l'employé (aperçu : non). */
  generate(data: T4AData, keepCopy = false) {
    return this.http.post('/api/t4a/generate', data, {
      responseType: 'blob' as const, params: { keepCopy: keepCopy.toString() },
    });
  }

  save(data: T4AData, send: boolean) {
    return this.http.post<T4ASaveResponse>('/api/t4a/save', data, { params: { send: send.toString() } });
  }
}
