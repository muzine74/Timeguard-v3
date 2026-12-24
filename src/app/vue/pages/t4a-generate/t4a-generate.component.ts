import { Component, OnInit, signal, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, ElementRef, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EmployeesService } from '../../../state/employees/employees.service';
import { T4AService, T4AData } from '../../../state/t4a/t4a.service';

import { downloadBlob } from '../../shared/download';
import { httpErrorMessage } from '../../shared/http-error';
// Rendu du PDF fait nous-mêmes (canvas) plutôt que via le lecteur PDF natif du navigateur
// (iframe) : certains navigateurs (ex. Chrome avec "toujours télécharger les PDF" activé)
// n'affichent pas les PDF intégrés et montrent un simple bouton "Open" à la place. PDF.js
// garantit un rendu identique partout, peu importe les réglages du navigateur. Chargé en
// import() dynamique (pas au niveau du module) pour que la page reste utilisable même si
// cette bibliothèque échoue à s'initialiser dans un navigateur donné.

@Component({
    selector: 'app-t4a-generate',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule, FormsModule, RouterLink],
    templateUrl: './t4a-generate.component.html',
    styleUrls: ['./t4a-generate.component.scss']
})
export class T4aGenerateComponent implements OnInit {
  employeeId = '';
  year       = new Date().getFullYear();

  loading   = signal(false);
  downloading = signal(false);
  previewing  = signal(false);
  error     = signal('');
  loaded    = signal(false);

  previewOpen = signal(false);
  savingOnly    = signal(false);
  savingAndSending = signal(false);
  saveMessage = signal('');

  @ViewChild('pdfContainer', { static: true }) pdfContainerRef!: ElementRef<HTMLDivElement>;

  data: T4AData = this._emptyData();

  private destroyRef = inject(DestroyRef);
  private route      = inject(ActivatedRoute);
  /** Employé dont la copie vient d'être ajoutée aux Documents (lien vers Pointage employé). */
  savedFor = signal('');

  constructor(
    public  employeesSvc: EmployeesService,
    private t4aSvc:       T4AService,
    private cdr:          ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.employeesSvc.loadList(true);
    // Depuis Pointage employé → Documents → « Feuillet T4A » : employé choisi d'office,
    // année précédente par défaut (le feuillet se prépare après la fin de l'année).
    const q = this.route.snapshot.queryParamMap;
    const emp = q.get('employee');
    if (emp) {
      this.employeeId = emp;
      const y = Number(q.get('year'));
      this.year = Number.isInteger(y) && y > 2000 ? y : new Date().getFullYear() - 1;
      this.suggest();
    }
  }

  suggest(): void {
    if (!this.employeeId) { this.error.set('Sélectionnez un employé.'); return; }
    if (!this.year) { this.error.set('Indiquez une année.'); return; }

    this.error.set('');
    this.loading.set(true);
    this.t4aSvc.suggest(this.employeeId, this.year).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        this.data = { ...res };
        this.loading.set(false);
        this.loaded.set(true);
        this.cdr.markForCheck();
      },
      error: err => {
        this.error.set(httpErrorMessage(err));
        this.loading.set(false);
        this.cdr.markForCheck();
      },
    });
  }

  get total(): number {
    return +(this.data.pension + this.data.lumpSum + this.data.commissions
      + this.data.incomeTaxDeducted + this.data.annuities + this.data.feesForServices).toFixed(2);
  }

  generate(): void {
    this.error.set('');
    this.saveMessage.set('');
    this.downloading.set(true);
    this.t4aSvc.generate(this.data, true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => {
        this.downloading.set(false);
        downloadBlob(blob, `T4A_${this.data.year}_${this.data.firstName}_${this.data.lastName}.pdf`);
        this.saveMessage.set("✓ PDF généré. Une copie est ajoutée aux Documents de l'employé.");
        this.savedFor.set(this.data.employeeId);
        this.cdr.markForCheck();
      },
      error: err => {
        this.error.set(httpErrorMessage(err));
        this.downloading.set(false);
        this.cdr.markForCheck();
      },
    });
  }

  previewPdf(): void {
    this.error.set('');
    this.saveMessage.set('');
    this.previewing.set(true);
    this.t4aSvc.generate(this.data).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: async blob => {
        this.previewing.set(false);
        this.previewOpen.set(true);
        this.cdr.markForCheck();
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          await this._renderPdf(bytes);
        } catch {
          this.error.set("Impossible d'afficher l'aperçu du PDF.");
          this.cdr.markForCheck();
        }
      },
      error: err => {
        this.error.set(httpErrorMessage(err));
        this.previewing.set(false);
        this.cdr.markForCheck();
      },
    });
  }

  private async _renderPdf(bytes: Uint8Array): Promise<void> {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/assets/pdf.worker.min.js';

    const container = this.pdfContainerRef.nativeElement;
    container.innerHTML = '';

    // isEvalSupported: false — correctif officiel CVE-2024-4367 (exécution de JavaScript via une police PDF piégée)
    const pdf = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.5 });

      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.className = 'pdf-page';
      container.appendChild(canvas);

      const ctx = canvas.getContext('2d')!;
      await page.render({ canvasContext: ctx, viewport }).promise;
    }
  }

  closePreview(): void {
    this.previewOpen.set(false);
    this.pdfContainerRef.nativeElement.innerHTML = '';
  }

  saveOnly(): void {
    this._save(false);
  }

  saveAndSend(): void {
    this._save(true);
  }

  private _save(send: boolean): void {
    const savingSignal = send ? this.savingAndSending : this.savingOnly;
    this.error.set('');
    savingSignal.set(true);
    this.t4aSvc.save(this.data, send).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        savingSignal.set(false);
        this.closePreview();
        this.savedFor.set(this.data.employeeId);
        if (send) {
          this.saveMessage.set(res.emailSent
            ? `✓ Feuillet enregistré dans les Documents de l'employé et envoyé par courriel.`
            : `✓ Feuillet enregistré dans les Documents de l'employé. ⚠ Courriel non envoyé : ${res.emailError}`);
        } else {
          this.saveMessage.set("✓ Feuillet enregistré dans les Documents de l'employé.");
        }
        this.cdr.markForCheck();
      },
      error: err => {
        this.error.set(httpErrorMessage(err));
        savingSignal.set(false);
        this.cdr.markForCheck();
      },
    });
  }

  private _emptyData(): T4AData {
    return {
      employeeId: '', year: this.year,
      payerName: '', payerAddressLine1: '', payerAddressLine2: '', payerAddressLine3: '', payerAccountNumber: '',
      lastName: '', firstName: '', initials: '', addressLine1: '', addressLine2: '', addressLine3: '',
      sin: '', recipientAccountNumber: '', dentalBenefitsCode: '',
      pension: 0, lumpSum: 0, commissions: 0, incomeTaxDeducted: 0, annuities: 0, feesForServices: 0,
    };
  }
}
