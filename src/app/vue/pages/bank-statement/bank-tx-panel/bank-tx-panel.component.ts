import {
  Component, ChangeDetectionStrategy, DestroyRef, ElementRef, EventEmitter, HostListener, Input, OnInit, Output,
  ViewChild, AfterViewInit, computed, inject, signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, switchMap, catchError, of } from 'rxjs';
import {
  BankTransactionsService, BankTransactionRow, BankTransactionRef, BankMatch, BankMatchCandidate, BankMatchCandidates, BankMatchTarget, txRef,
  BankPayEmployee, BankPayDays, BankPayWeek, BankPayDay,
} from '../../../../state/bank/bank-transactions.service';
import { AttachmentsService, AttachmentItem, AttachmentKind, ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_COUNT } from '../../../../state/attachments/attachments.service';
import { ConfirmService } from '../../../../state/ui/confirm.service';
import { downloadBlob, openBlob } from '../../../shared/download';
import { I18nService } from '../../../../state/i18n/i18n.service';
import { httpErrorMessage } from '../../../shared/http-error';
import { locale } from '../../../../state/i18n/i18n.service';


/**
 * Suivi d'une transaction du relevé : transaction d'annulation / initiale, factures ou charge associées,
 * note, pièces jointes. Chaque modification est enregistrée tout de suite et renvoyée au relevé (changed).
 */
@Component({
  selector: 'app-bank-tx-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  templateUrl: './bank-tx-panel.component.html',
  styleUrls: ['./bank-tx-panel.component.scss'],
})
export class BankTxPanelComponent implements OnInit, AfterViewInit {
  private svc        = inject(BankTransactionsService);
  private files      = inject(AttachmentsService);
  private i18n       = inject(I18nService);
  private confirm    = inject(ConfirmService);
  private destroyRef = inject(DestroyRef);

  /** Ligne affichée ; remplacée par le parent après chaque enregistrement. */
  @Input({ required: true }) set row(r: BankTransactionRow) {
    const prev = this._row();
    this._row.set(r);
    // Note : le brouillon suit la ligne tant qu'il n'est pas modifié
    if (!prev || prev.bankTransactionId !== r.bankTransactionId || this.noteDraft() === (prev.note ?? '')) this.noteDraft.set(r.note ?? '');
  }
  get row(): BankTransactionRow { return this._row()!; }
  /** Associer / retirer une facture change son statut : réservé au droit invoices.edit. */
  @Input() canEditInvoices = false;
  @Output() changed = new EventEmitter<BankTransactionRow>();
  @Output() goTo    = new EventEmitter<BankTransactionRef>();
  @Output() closed  = new EventEmitter<void>();

  @ViewChild('dlg') private dlg?: ElementRef<HTMLElement>;

  private _row = signal<BankTransactionRow | null>(null);
  readonly r = computed(() => this._row()!);
  readonly txRef = txRef;
  readonly accept = ATTACHMENT_EXTENSIONS.join(',');
  readonly maxFiles = ATTACHMENT_MAX_COUNT;
  /** Appareil tactile (téléphone, tablette) : propose « Prendre une photo ». */
  readonly canTakePhoto = typeof window !== 'undefined'
    && (window.matchMedia?.('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

  busy  = signal(false);
  error = signal('');

  ngOnInit(): void {
    this._search$.pipe(
      debounceTime(250),
      switchMap(q => {
        this.candLoading.set(true);
        return this.svc.candidates(this.row.bankTransactionId, q).pipe(
          catchError(err => { this.candError.set(httpErrorMessage(err, `Impossible de charger les propositions`)); return of(null); }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(c => {
      this.candLoading.set(false);
      if (!c) return;
      this.candError.set('');
      // Retrait : seulement les charges libres — un employé se paie par la liste « Payer un employé » (jours travaillés),
      // et une charge déjà associée à une autre transaction n'est plus proposée
      this.cands.set(this.row.matchKind === 'charge'
        ? { ...c, items: c.items.filter(i => i.targetType !== 'employeePayment' && !i.linkedTo) } : c);
    });
    if (this.row.matchKind) this._search$.next('');
    if (this.row.matchKind === 'charge') this._loadPayEmployees();
  }

  ngAfterViewInit(): void { setTimeout(() => this.dlg?.nativeElement.focus()); }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.confirm.current() || this.renaming()) return;   // la fenêtre de confirmation / le renommage d'abord
    this.close();
  }

  async close(): Promise<void> {
    if (this.noteDirty() && !await this.confirm.discard('La note n\'est pas enregistrée.')) return;
    this.closed.emit();
  }

  amount(r: { withdrawal: number | null; deposit: number | null }): number { return r.deposit ?? r.withdrawal ?? 0; }

  fmt(val: number | null | undefined): string {
    return val == null ? '' : val.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $';
  }

  when(iso: string | null | undefined): string {
    return iso ? new Date(iso).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
  }

  /** Le parent garde la ligne à jour (liste, recherche, export). */
  private _emit(row: BankTransactionRow): void { this._row.set(row); this.changed.emit(row); }

  // ── Annulation ────────────────────────────────────────────────────────────
  open(ref: BankTransactionRef): void { this.goTo.emit(ref); }

  // ── Rapprochement ─────────────────────────────────────────────────────────
  private _search$ = new Subject<string>();
  search      = signal('');
  cands       = signal<BankMatchCandidates | null>(null);
  candLoading = signal(false);
  candError   = signal('');

  readonly matched = computed(() => this.r().matches ?? []);
  readonly matchedTotal = computed(() => Math.round(this.matched().reduce((s, m) => s + m.amount, 0) * 100) / 100);
  readonly gap = computed(() => Math.round((this.amount(this.r()) - this.matchedTotal()) * 100) / 100);
  /** Numéros des factures associées : les pièces jointes du suivi s'affichent aussi sur ces factures. */
  readonly linkedBillNumbers = computed(() => (this.r().matches ?? []).filter(m => m.targetType === 'bill').map(m => m.label).join(', '));
  readonly canAdd = computed(() => this.r().matchKind === 'charge' || this.canEditInvoices);

  setSearch(q: string): void { this.search.set(q); this._search$.next(q.trim()); }

  async associate(c: BankMatchCandidate): Promise<void> {
    if (this.busy() || !this.canAdd() || c.linkedTo) return;
    this._run(this.svc.addMatch(this.row.bankTransactionId, c), `L'association n'a pas été enregistrée`, () => this._search$.next(this.search().trim()));
  }

  async unlink(m: BankMatch): Promise<void> {
    if (this.busy()) return;
    const what = m.targetType === 'bill' ? 'Retirer la facture ?' : m.targetType === 'employeePayment' ? 'Retirer le paiement employé ?' : 'Retirer la charge ?';
    const msg = m.targetType === 'bill' && m.setBillPaid && m.isPaid ? 'La facture redeviendra non payée.'
              : m.targetType === 'employeePayment' && m.createdTarget ? 'Le versement créé depuis le relevé sera supprimé de Paiements employés.'
              : m.targetType === 'employeePayment' && m.setTransferred && m.isPaid ? 'Le paiement redeviendra « à transférer ».' : undefined;
    if (!await this.confirm.ask({ title: what, message: msg, confirmLabel: 'Retirer', danger: true })) return;
    this._run(this.svc.removeMatch(this.row.bankTransactionId, m.id), `L'association n'a pas été retirée`, () => {
      this._search$.next(this.search().trim());
      if (m.targetType === 'employeePayment') this._reloadPay();
    });
  }

  targetIcon(t: BankMatchTarget): string { return t === 'bill' ? '🧾' : t === 'employeePayment' ? '👷' : '💼'; }
  /** Libellé d'un élément associé qui n'existe plus. */
  deletedLabel(t: BankMatchTarget): string {
    return t === 'bill' ? 'Facture supprimée' : t === 'employeePayment' ? 'Paiement employé supprimé' : 'Charge supprimée';
  }

  // ── Payer un employé par jours travaillés ───────────────────────────────────
  payEmployees = signal<BankPayEmployee[] | null>(null);
  payEmpId     = signal('');
  payDays      = signal<BankPayDays | null>(null);
  /** Journées cochées (yyyy-MM-dd). */
  paySel       = signal<ReadonlySet<string>>(new Set());
  /** Semaines dépliées (lundi). */
  payOpen      = signal<ReadonlySet<string>>(new Set());
  payLoading   = signal(false);
  payError     = signal('');

  readonly trackEmployee = (_: number, e: BankPayEmployee) => e.employeeId;
  readonly trackWeek     = (_: number, w: BankPayWeek) => w.weekStart;
  readonly trackDay      = (_: number, d: BankPayDay) => d.date;

  private _loadPayEmployees(): void {
    this.svc.payEmployees(this.row.bankTransactionId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: list => {
        this.payEmployees.set(list);
        // Employé choisi qui n'a plus rien à verser : la liste de ses jours reste vide, il reste sélectionné
      },
      error: err => { this.payEmployees.set([]); this.payError.set(httpErrorMessage(err, `Impossible de charger les employés à payer`)); },
    });
  }

  /** Choix d'un employé : toutes ses semaines et toutes ses journées non versées sont cochées. */
  pickEmployee(id: string): void {
    this.payEmpId.set(id);
    this.payDays.set(null);
    this.paySel.set(new Set());
    this.payOpen.set(new Set());
    this.payError.set('');
    if (id) this._loadPayDays(id, true);
  }

  private _loadPayDays(id: string, selectAll: boolean): void {
    this.payLoading.set(true);
    this.svc.payDays(this.row.bankTransactionId, id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: pd => {
        this.payLoading.set(false);
        if (this.payEmpId() !== id) return;   // autre employé choisi entre-temps
        this.payDays.set(pd);
        const all = new Set(pd.weeks.flatMap(w => w.days.map(d => d.date)));
        // Rechargement : on garde les cases encore valables
        this.paySel.set(selectAll ? all : new Set([...this.paySel()].filter(d => all.has(d))));
      },
      error: err => { this.payLoading.set(false); this.payError.set(httpErrorMessage(err, `Impossible de charger les journées`)); },
    });
  }

  /** Après un paiement ou un lien retiré : listes à jour, sans changer l'employé choisi. */
  private _reloadPay(selectAll = false): void {
    this._loadPayEmployees();
    if (this.payEmpId()) this._loadPayDays(this.payEmpId(), selectAll);
  }

  isDaySelected(date: string): boolean { return this.paySel().has(date); }

  toggleDay(date: string, on: boolean): void {
    const s = new Set(this.paySel());
    if (on) s.add(date); else s.delete(date);
    this.paySel.set(s);
  }

  weekSelectedCount(w: BankPayWeek): number { return w.days.filter(d => this.paySel().has(d.date)).length; }
  weekSelectedAmount(w: BankPayWeek): number {
    return this._round(w.days.filter(d => this.paySel().has(d.date)).reduce((t, d) => t + d.remaining, 0));
  }
  weekState(w: BankPayWeek): 'all' | 'some' | 'none' {
    const n = this.weekSelectedCount(w);
    return n === 0 ? 'none' : n === w.days.length ? 'all' : 'some';
  }

  toggleWeek(w: BankPayWeek, on: boolean): void {
    const s = new Set(this.paySel());
    for (const d of w.days) { if (on) s.add(d.date); else s.delete(d.date); }
    this.paySel.set(s);
  }

  readonly payAllState = computed<'all' | 'some' | 'none'>(() => {
    const total = this.payDays()?.weeks.reduce((n, w) => n + w.days.length, 0) ?? 0;
    const n = this.paySel().size;
    return n === 0 ? 'none' : n >= total ? 'all' : 'some';
  });

  toggleAll(on: boolean): void {
    this.paySel.set(on ? new Set(this.payDays()?.weeks.flatMap(w => w.days.map(d => d.date)) ?? []) : new Set());
  }

  isOpen(week: string): boolean { return this.payOpen().has(week); }
  toggleOpen(week: string): void {
    const s = new Set(this.payOpen());
    if (s.has(week)) s.delete(week); else s.add(week);
    this.payOpen.set(s);
  }
  expandAll(open: boolean): void {
    this.payOpen.set(open ? new Set(this.payDays()?.weeks.map(w => w.weekStart) ?? []) : new Set());
  }

  /** Montants de la sélection, calculés comme l'API : un versement par semaine, taxes arrondies par versement. */
  readonly payTotals = computed(() => {
    const pd = this.payDays();
    const sel = this.paySel();
    let amount = 0, tax = 0, weeks = 0;
    for (const w of pd?.weeks ?? []) {
      const a = this._round(w.days.filter(d => sel.has(d.date)).reduce((t, d) => t + d.remaining, 0));
      if (a <= 0) continue;
      weeks++;
      amount += a;
      tax += this._tax(a, pd!.tpsRate) + this._tax(a, pd!.tvqRate);
    }
    amount = this._round(amount);
    tax = this._round(tax);
    return { amount, tax, total: this._round(amount + tax), weeks, days: sel.size };
  });

  private _round(v: number): number { return Math.round((v + Number.EPSILON) * 100) / 100; }
  private _tax(amount: number, rate: number): number { return rate ? this._round(amount * rate / 100) : 0; }

  /** « lun. 6 oct. » dans la langue choisie. */
  dayLabel(iso: string): string {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  }

  daysList(dates: string[]): string { return dates.map(d => this.dayLabel(d)).join(', '); }

  async pay(): Promise<void> {
    const pd = this.payDays();
    const t = this.payTotals();
    if (this.busy() || !pd || !t.days) return;
    const over = t.total > this.gap() + 0.005;
    const ok = await this.confirm.ask({
      title: `Payer ${pd.name} ?`,
      message: `${t.days} journée(s) sur ${t.weeks} semaine(s) : ${this.fmt(t.total)} (avant taxes ${this.fmt(t.amount)}). `
             + `Les versements seront marqués « transférés » le ${this.r().date} et associés à ce retrait.`
             + (over ? ` Attention : le total dépasse le reste du retrait (${this.fmt(this.gap())}).` : ''),
      confirmLabel: 'Payer et associer',
    });
    if (!ok) return;
    const dates = [...this.paySel()].sort();
    this._run(this.svc.payEmployee(this.row.bankTransactionId, pd.employeeId, dates), `Le paiement n'a pas été enregistré`,
              () => { this._reloadPay(); this._search$.next(this.search().trim()); });
  }

  // ── Note ──────────────────────────────────────────────────────────────────
  readonly maxNote = 1000;
  noteDraft = signal('');
  readonly noteDirty = computed(() => this.noteDraft().trim() !== (this.r().note ?? '').trim());

  saveNote(): void {
    if (this.busy() || !this.noteDirty()) return;
    this._run(this.svc.setNote(this.row.bankTransactionId, this.noteDraft()), `La note n'a pas été enregistrée`,
              () => this.noteDraft.set(this.r().note ?? ''));
  }

  resetNote(): void { this.noteDraft.set(this.r().note ?? ''); }

  private _run(obs: ReturnType<BankTransactionsService['get']>, fail: string, after?: () => void): void {
    this.busy.set(true);
    this.error.set('');
    obs.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: row => { this.busy.set(false); this._emit(row); after?.(); },
      error: err => { this.busy.set(false); this.error.set(httpErrorMessage(err, fail)); },
    });
  }

  // ── Pièces jointes ────────────────────────────────────────────────────────
  readonly atts = computed(() => this.r().attachments ?? (this.r().attachment ? [this.r().attachment!] : []));
  attBusy  = signal(false);
  attErrors = signal<string[]>([]);
  renaming = signal<string | null>(null);   // pièce en cours de renommage
  renameDraft = signal('');
  /** Retrait : le type est demandé avant l'envoi (facture → colonne Factures ; autre → sous la description). */
  readonly isWithdrawal = computed(() => (this.r().withdrawal ?? 0) > 0);
  attKind = signal<AttachmentKind | null>(null);

  @ViewChild('renameInput') set _renameInput(el: ElementRef<HTMLInputElement> | undefined) {
    if (el) setTimeout(() => { el.nativeElement.focus(); el.nativeElement.select(); });
  }

  private _setAtts(list: AttachmentItem[]): void {
    const last = list.length ? list[list.length - 1] : null;
    this._emit({ ...this.r(), attachments: list, attachment: last, attachmentUrl: last ? `/api/attachments/${last.id}/download` : null });
  }

  pick(input: HTMLInputElement): void {
    if (this.attBusy() || this.atts().length >= this.maxFiles) return;
    if (this.isWithdrawal() && !this.attKind()) { this.attErrors.set(['Choisissez d\'abord le type : Facture ou Autre.']); return; }
    input.value = '';
    input.click();
  }

  onFiles(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (!picked.length) return;
    const errors: string[] = [];
    const ok: File[] = [];
    for (const f of picked) {
      const why = this.files.check(f);
      if (why) { errors.push(`${f.name} : ${why}`); continue; }
      if (this.atts().length + ok.length >= this.maxFiles) { errors.push(`${f.name} : maximum de ${this.maxFiles} pièces jointes atteint`); continue; }
      ok.push(f);
    }
    this.attErrors.set(errors);
    if (!ok.length) return;
    const id = this.row.bankTransactionId;
    const kind = this.isWithdrawal() ? this.attKind() ?? undefined : undefined;
    this.attBusy.set(true);
    this.files.uploadAll('bank', id, ok, kind).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(res => {
      this.attBusy.set(false);
      this.attErrors.set([...errors, ...res.errors]);
      if (res.uploaded.length && this.row.bankTransactionId === id) this._setAtts([...this.atts(), ...res.uploaded]);
    });
  }

  /** Ouvre le document dans un nouvel onglet (fichier récupéré avec la session). */
  openFile(a: AttachmentItem): void {
    this.attErrors.set([]);
    // Onglet ouvert tout de suite (sinon bloqué comme fenêtre surgissante), rempli à la réception
    const win = window.open('', '_blank');
    this.files.download(a.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => {
        openBlob(win, blob, a.name, this.i18n.t('⬇ Télécharger'));
      },
      error: err => { win?.close(); this.attErrors.set([`${a.name} : ${httpErrorMessage(err, `Impossible d'ouvrir la pièce jointe`)}`]); },
    });
  }

  downloadFile(a: AttachmentItem): void {
    this.attErrors.set([]);
    this.files.download(a.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => downloadBlob(blob, a.name),
      error: err => this.attErrors.set([`${a.name} : ${httpErrorMessage(err, `Le téléchargement a échoué`)}`]),
    });
  }

  extOf(name: string): string { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i) : ''; }

  startRename(a: AttachmentItem): void {
    const ext = this.extOf(a.name);
    this.renameDraft.set(ext ? a.name.slice(0, -ext.length) : a.name);
    this.renaming.set(a.id);
  }

  cancelRename(): void { this.renaming.set(null); }

  saveRename(a: AttachmentItem): void {
    const name = this.renameDraft().trim();
    if (this.attBusy()) return;
    if (!name) { this.attErrors.set(['Indiquez un nom.']); return; }
    const full = name + this.extOf(a.name);
    if (full === a.name) { this.renaming.set(null); return; }
    this.attBusy.set(true);
    this.files.rename(a.id, full).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: item => {
        this.attBusy.set(false);
        this.renaming.set(null);
        this._setAtts(this.atts().map(x => x.id === item.id ? item : x));
      },
      error: err => { this.attBusy.set(false); this.attErrors.set([httpErrorMessage(err, `La pièce jointe n'a pas été renommée`)]); },
    });
  }

  async removeFile(a: AttachmentItem): Promise<void> {
    if (this.attBusy() || !await this.confirm.danger('Supprimer la pièce jointe ?', a.name)) return;
    this.attBusy.set(true);
    this.files.delete(a.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.attBusy.set(false); this._setAtts(this.atts().filter(x => x.id !== a.id)); },
      error: err => { this.attBusy.set(false); this.attErrors.set([httpErrorMessage(err, `La pièce jointe n'a pas été supprimée`)]); },
    });
  }

  size(bytes: number): string {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
  }
}
