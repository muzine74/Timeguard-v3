import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { EmployeesService } from '../../../state/employees/employees.service';
import { AuthService } from '../../../state/auth/auth.service';
import { I18nService } from '../../../state/i18n/i18n.service';
import { EmployeeFile } from '../../../models';
import { openBlob, downloadBlob } from '../../shared/download';
import { httpErrorMessage } from '../../shared/http-error';

/**
 * Mon travail → Session employé → Documents : documents de l'employé connecté marqués
 * « Visible par l'employé » (Modifier employé → Documents) ; un feuillet T4A l'est dès son enregistrement.
 */
@Component({
    selector: 'app-my-documents',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule],
    templateUrl: './my-documents.component.html',
    styleUrls: ['./my-documents.component.scss']
})
export class MyDocumentsComponent implements OnInit {
  private readonly empSvc = inject(EmployeesService);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthService);

  readonly files = signal<EmployeeFile[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');

  ngOnInit(): void {
    if (!this.auth.employeeId()) { this.loading.set(false); return; }
    this.empSvc.getMyDocuments().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: list => { this.files.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.error.set(httpErrorMessage(err, 'Impossible de charger les documents')); },
    });
  }

  /** « Jean Tremblay_T4A_2025.pdf » → 2025. */
  yearOf(f: EmployeeFile): string { return /_T4A_(\d{4})\.pdf$/i.exec(f.originalName)?.[1] ?? ''; }

  open(f: EmployeeFile): void {
    this.error.set('');
    // Onglet ouvert tout de suite (sinon bloqué comme fenêtre surgissante), rempli à la réception
    const win = window.open('', '_blank');
    this.empSvc.downloadMyDocument(f.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => openBlob(win, blob, f.originalName, this.i18n.t('⬇ Télécharger')),
      error: err => { win?.close(); this.error.set(httpErrorMessage(err, "Impossible d'ouvrir le document")); },
    });
  }

  download(f: EmployeeFile): void {
    this.error.set('');
    this.empSvc.downloadMyDocument(f.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => downloadBlob(blob, f.originalName),
      error: err => this.error.set(httpErrorMessage(err, 'Impossible de télécharger le document')),
    });
  }
}
