import { Component, ChangeDetectionStrategy, DestroyRef, Input, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { EmployeesService } from '../../../../state/employees/employees.service';
import { I18nService } from '../../../../state/i18n/i18n.service';
import { EmployeeFile } from '../../../../models';
import { openBlob, downloadBlob } from '../../../shared/download';
import { httpErrorMessage } from '../../../shared/http-error';

/**
 * Documents de l'employé sélectionné (mêmes fichiers que « Modifier employé ») : ouvrir ou
 * télécharger. Les feuillets T4A enregistrés y sont ajoutés automatiquement.
 * Ajout / suppression : dans la fiche (« Modifier employé »).
 */
@Component({
    selector: 'app-employee-documents-panel',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule, RouterLink],
    templateUrl: './employee-documents-panel.component.html',
    styleUrls: ['./employee-documents-panel.component.scss']
})
export class EmployeeDocumentsPanelComponent {
  private readonly empSvc = inject(EmployeesService);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  /** Droit employees.edit : lien vers le feuillet T4A et vers la fiche. */
  @Input() canEdit = false;
  @Input() set employeeId(id: string | null) {
    this._id = id;
    this.showAll.set(false);
    this.load();
  }
  get employeeId(): string | null { return this._id; }
  private _id: string | null = null;
  private _seq = 0;

  readonly files = signal<EmployeeFile[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly showAll = signal(false);
  readonly previewSize = 6;

  get visibleFiles(): EmployeeFile[] {
    return this.showAll() ? this.files() : this.files().slice(0, this.previewSize);
  }

  isT4a(f: EmployeeFile): boolean { return /_T4A_\d{4}\.pdf$/i.test(f.originalName); }

  load(): void {
    const id = this._id;
    const seq = ++this._seq;
    this.files.set([]);
    this.error.set('');
    if (!id) return;
    this.loading.set(true);
    this.empSvc.getFiles(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: list => { if (seq !== this._seq) return; this.files.set(list); this.loading.set(false); },
      error: err => {
        if (seq !== this._seq) return;
        this.loading.set(false);
        this.error.set(httpErrorMessage(err, 'Impossible de charger les documents'));
      },
    });
  }

  open(f: EmployeeFile): void {
    if (!this._id) return;
    this.error.set('');
    // Onglet ouvert tout de suite (sinon bloqué comme fenêtre surgissante), rempli à la réception
    const win = window.open('', '_blank');
    this.empSvc.downloadFile(this._id, f.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => openBlob(win, res.body!, f.originalName, this.i18n.t('⬇ Télécharger')),
      error: err => { win?.close(); this.error.set(httpErrorMessage(err, "Impossible d'ouvrir le document")); },
    });
  }

  download(f: EmployeeFile): void {
    if (!this._id) return;
    this.error.set('');
    this.empSvc.downloadFile(this._id, f.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => downloadBlob(res.body!, f.originalName),
      error: err => this.error.set(httpErrorMessage(err, 'Impossible de télécharger le document')),
    });
  }
}
