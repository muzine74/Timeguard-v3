import { Component, OnInit, ChangeDetectionStrategy, DestroyRef, EventEmitter, Input, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { WeekService } from '../../../state/pointage/week.service';
import {
  DayKey, DaysResult, ValidationCompany, ValidationDay, ValidationEmployee, WeekValidationService, WeekValidationStatus,
} from '../../../state/pointage/week-validation.service';
import { ConfirmService } from '../../../state/ui/confirm.service';
import { NoteAlertService } from '../../../state/notes/note-alert.service';
import { DatePickerComponent } from '../../components/date-picker/date-picker.component';
import { httpErrorMessage } from '../../shared/http-error';
import { matchesAll, searchTerms } from '../../shared/multi-search';
import { todayIso } from '../../shared/dates';

type StatusFilter = 'all' | WeekValidationStatus;
interface Cell { employeeId: string; companyId: string; day: ValidationDay; }

/**
 * « Valider les semaines » : tous les employés pointés dans la semaine, dépliables en grille compagnie × jour.
 * Les journées à valider sont cochées au départ ; on décoche ce qui pose problème, puis on valide la sélection.
 * Avec `employeeId` : intégrée à la page Pointage, pour cet employé seulement.
 * Seules les lignes AFFICHÉES (recherche + filtre) sont validées : rien de masqué ne part avec la sélection.
 */
@Component({
    selector: 'app-week-validation',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule, RouterLink, DatePickerComponent],
    templateUrl: './week-validation.component.html',
    styleUrls: ['./week-validation.component.scss']
})
export class WeekValidationComponent implements OnInit {
  /** Mode intégré : un seul employé, sans en-tête ni filtres. */
  @Input() employeeId: string | null = null;
  /** Journées validées ou rouvertes (message à afficher). */
  @Output() readonly changed = new EventEmitter<string>();

  readonly weekSvc = inject(WeekService);
  private readonly svc        = inject(WeekValidationService);
  private readonly confirm    = inject(ConfirmService);
  private readonly noteAlerts = inject(NoteAlertService);
  private readonly route      = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly employees = signal<ValidationEmployee[]>([]);
  readonly loading   = signal(false);
  readonly busy      = signal(false);
  readonly error     = signal('');
  readonly toast     = signal<{ text: string; error: boolean } | null>(null);

  readonly search = signal('');
  readonly filter = signal<StatusFilter>('all');
  private readonly selected = signal<ReadonlySet<string>>(new Set());
  private readonly opened   = signal<ReadonlySet<string>>(new Set());

  readonly filters: { key: StatusFilter; label: string }[] = [
    { key: 'all',       label: 'Tous' },
    { key: 'pending',   label: 'À valider' },
    { key: 'partial',   label: 'Partielles' },
    { key: 'validated', label: 'Validées' },
  ];

  private _week = '';
  private _seq  = 0;
  private _toastTimer?: ReturnType<typeof setTimeout>;

  private readonly searched = computed(() => {
    const q = searchTerms(this.search());
    return this.employees().filter(e => matchesAll(q, e.employeeName, ...e.companies.map(c => c.companyName)));
  });
  readonly visible = computed(() => this.searched().filter(e => this.filter() === 'all' || e.status === this.filter()));
  readonly counts  = computed(() => {
    const list = this.searched();
    const n = (s: WeekValidationStatus) => list.filter(e => e.status === s).length;
    return { all: list.length, pending: n('pending'), partial: n('partial'), validated: n('validated') } as Record<StatusFilter, number>;
  });

  /** Journées à valider des employés affichés. */
  readonly pendingCells  = computed(() => this.visible().flatMap(e => this.cells(e)).filter(c => !c.day.isValidated));
  readonly selectedCells = computed(() => this.pendingCells().filter(c => this.selected().has(this._key(c))));
  readonly selectedTotal = computed(() => this._sum(this.selectedCells()));
  readonly allOpen       = computed(() => this.visible().length > 0 && this.visible().every(e => this.opened().has(e.employeeId)));

  ngOnInit(): void {
    const asked = this.route.snapshot.queryParamMap.get('semaine');
    if (!this.employeeId && asked && /^\d{4}-\d{2}-\d{2}$/.test(asked)) this.weekSvc.setDate(new Date(asked + 'T00:00:00'));
    this.load();
  }

  onWeekChange(): void { if (this.weekSvc.weekKey() !== this._week) this.load(); }

  load(): void {
    const week = this.weekSvc.weekKey();
    const n = ++this._seq;
    if (week !== this._week) { this.employees.set([]); this.opened.set(new Set()); this.selected.set(new Set()); }
    this._week = week;
    this.loading.set(true);
    this.error.set('');
    this.svc.load(week).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: r => {
        if (n !== this._seq) return;   // une autre semaine a été demandée depuis
        const list = this.employeeId ? r.employees.filter(e => e.employeeId === this.employeeId) : r.employees;
        this.employees.set(list);
        // Tout est coché au départ, sauf les journées pas encore passées
        const today = todayIso();
        this.selected.set(new Set(list.flatMap(e => this.cells(e))
          .filter(c => !c.day.isValidated && c.day.date <= today).map(c => this._key(c))));
        this.loading.set(false);
      },
      error: err => {
        if (n !== this._seq) return;
        this.employees.set([]);
        this.selected.set(new Set());
        this.error.set(httpErrorMessage(err, 'Impossible de charger les pointages'));
        this.loading.set(false);
      },
    });
  }

  // ── Lecture ─────────────────────────────────────────────────────────────
  cells(e: ValidationEmployee): Cell[] {
    return e.companies.flatMap(c => this.companyCells(e, c));
  }
  companyCells(e: ValidationEmployee, c: ValidationCompany): Cell[] {
    return c.days.map(day => ({ employeeId: e.employeeId, companyId: c.companyId, day }));
  }
  dayOf(c: ValidationCompany, date: string): ValidationDay | undefined { return c.days.find(d => d.date === date); }
  total(e: ValidationEmployee): number { return this._sum(this.cells(e)); }
  validatedCount(e: ValidationEmployee): number { return this.cells(e).filter(c => c.day.isValidated).length; }
  isOpen(e: ValidationEmployee): boolean { return !!this.employeeId || this.opened().has(e.employeeId); }
  isSelected(e: ValidationEmployee, c: ValidationCompany, day: ValidationDay): boolean {
    return this.selected().has(this._key({ employeeId: e.employeeId, companyId: c.companyId, day }));
  }
  pending(cells: Cell[]): Cell[] { return cells.filter(c => !c.day.isValidated); }
  /** État d'une case de groupe (employé, compagnie, tout) : toutes / certaines de ses journées à valider. */
  state(cells: Cell[]): 'all' | 'some' | 'none' {
    const open = this.pending(cells);
    const n = open.filter(c => this.selected().has(this._key(c))).length;
    return n === 0 ? 'none' : n === open.length ? 'all' : 'some';
  }
  /** Journées validées dont la validation peut encore être annulée. */
  cancellable(e: ValidationEmployee): Cell[] { return this.cells(e).filter(c => c.day.isValidated && !c.day.lockReason); }

  lockedTitle(d: ValidationDay): string {
    return d.lockReason === 'paid'   ? 'Validée et déjà payée'
         : d.lockReason === 'billed' ? 'Validée et déjà facturée'
         : 'Validée — cliquer pour annuler la validation';
  }

  // ── Sélection ───────────────────────────────────────────────────────────
  toggle(cells: Cell[]): void {
    const open = this.pending(cells);
    const next = new Set(this.selected());
    const check = this.state(cells) !== 'all';
    for (const c of open) check ? next.add(this._key(c)) : next.delete(this._key(c));
    this.selected.set(next);
  }
  toggleDay(e: ValidationEmployee, c: ValidationCompany, day: ValidationDay): void {
    this.toggle([{ employeeId: e.employeeId, companyId: c.companyId, day }]);
  }
  toggleOpen(e: ValidationEmployee): void {
    const next = new Set(this.opened());
    next.has(e.employeeId) ? next.delete(e.employeeId) : next.add(e.employeeId);
    this.opened.set(next);
  }
  toggleOpenAll(): void {
    this.opened.set(this.allOpen() ? new Set() : new Set(this.visible().map(e => e.employeeId)));
  }

  // ── Actions ─────────────────────────────────────────────────────────────
  validateSelection(): void {
    const cells = this.selectedCells();
    if (!cells.length || this.busy()) return;
    this.noteAlerts.check({ employeeIds: [...new Set(cells.map(c => c.employeeId))] }, 'Validation du pointage');
    this._run(this.svc.validate(this._keys(cells)), n => n > 1 ? `✓ ${n} journées validées.` : '✓ 1 journée validée.', 'Impossible de valider');
  }

  async cancelDay(e: ValidationEmployee, c: ValidationCompany, day: ValidationDay): Promise<void> {
    if (day.lockReason || this.busy()) return;
    if (!await this.confirm.ask({
      title: 'Annuler la validation de cette journée ?',
      message: `${e.employeeName} — ${c.companyName} — ${day.date}`, confirmLabel: 'Annuler la validation', cancelLabel: 'Retour',
    })) return;
    this._cancel([{ employeeId: e.employeeId, companyId: c.companyId, day }]);
  }

  async cancelEmployee(e: ValidationEmployee): Promise<void> {
    const cells = this.cancellable(e);
    if (!cells.length || this.busy()) return;
    if (!await this.confirm.ask({
      title: 'Annuler la validation de ces journées ?',
      message: `${e.employeeName} — ${cells.length} journée(s). Les journées déjà payées ou facturées restent validées.`,
      confirmLabel: 'Annuler la validation', cancelLabel: 'Retour',
    })) return;
    this._cancel(cells);
  }

  private _cancel(cells: Cell[]): void {
    this._run(this.svc.cancel(this._keys(cells)), () => '🔓 Validation annulée.', "Impossible d'annuler la validation");
  }

  private _run(request: Observable<DaysResult>, message: (n: number) => string, failure: string): void {
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next:  r   => { this.busy.set(false); this._toast(message(r.count), false); this.load(); this.changed.emit(message(r.count)); },
      error: err => { this.busy.set(false); this._toast(httpErrorMessage(err, failure), true); },
    });
  }

  private _toast(text: string, error: boolean): void {
    this.toast.set({ text, error });
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.toast.set(null), error ? 7000 : 4000);
  }

  private _key(c: Cell): string { return `${c.employeeId}|${c.companyId}|${c.day.date}`; }
  private _keys(cells: Cell[]): DayKey[] {
    return cells.map(c => ({ employeeId: c.employeeId, companyId: c.companyId, date: c.day.date }));
  }
  private _sum(cells: Cell[]): number { return Math.round(cells.reduce((s, c) => s + c.day.amount, 0) * 100) / 100; }

  trackEmployee(_: number, e: ValidationEmployee): string { return e.employeeId; }
  trackCompany(_: number, c: ValidationCompany): string { return c.companyId; }
  trackDay(_: number, d: { dateKey: string }): string { return d.dateKey; }
}
