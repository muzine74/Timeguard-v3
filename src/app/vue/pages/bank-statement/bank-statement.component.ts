import { Component, OnInit, signal, computed, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BankTransactionsService, BankTransactionList, BankTransactionRow, BankTransactionRef, BankMatch, BankImportResult, isMobileDeposit, txRef } from '../../../state/bank/bank-transactions.service';
import { AttachmentsService, AttachmentItem } from '../../../state/attachments/attachments.service';
import { InvoiceService } from '../../../state/invoice/invoice.service';
import { AuthService } from '../../../state/auth/auth.service';
import { BankTxPanelComponent } from './bank-tx-panel/bank-tx-panel.component';
import { downloadBlob, openBlob } from '../../shared/download';
import { I18nService } from '../../../state/i18n/i18n.service';
import { BankLexiconComponent, LINK_ICON, LINK_LABEL } from './bank-lexicon/bank-lexicon.component';
import { TableSort, SortValue } from '../../shared/table-sort';
import { MultiSelectComponent, MultiSelectOption } from '../../components/multi-select/multi-select.component';
import { httpErrorMessage } from '../../shared/http-error';
import { ExportButtonsComponent } from '../../components/export-buttons/export-buttons.component';
import { SearchHintComponent } from '../../components/search-hint/search-hint.component';
import { ExportDoc } from '../../../state/export/table-export.service';
import { searchTerms, matchesAll, listExportDoc, kw } from '../../shared/multi-search';

type Column = 'date' | 'description' | 'withdrawal' | 'deposit' | 'linkName';
const COLUMNS: Column[] = ['date', 'description', 'withdrawal', 'deposit', 'linkName'];
const NO_PICK: Record<Column, string[]> = { date: [], description: [], withdrawal: [], deposit: [], linkName: [] };
type Tab = 'statement' | 'lexicon';
const FOLLOW_OPTIONS: MultiSelectOption[] = [{ id: 'true', label: 'Avec suivi' }, { id: 'false', label: 'Sans suivi' }];
const EMPTY = '__vide__';          // valeur « (vide) » d'un filtre de colonne
const PAGE_SIZE = 50;
const MATCH_TOLERANCE_CENTS = 200;   // case « Suivi » verte si l'écart est de 2 $ ou moins

const MAX_SIZE = 5 * 1024 * 1024;

/** Relevé bancaire : chargement d'un fichier CSV en base, puis liste des lignes enregistrées. */
@Component({
    selector: 'app-bank-statement',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule, FormsModule, MultiSelectComponent, BankLexiconComponent, ExportButtonsComponent, SearchHintComponent, BankTxPanelComponent],
    templateUrl: './bank-statement.component.html',
    styleUrls: ['./bank-statement.component.scss']
})
export class BankStatementComponent implements OnInit {
  private svc        = inject(BankTransactionsService);
  private files      = inject(AttachmentsService);
  private i18n       = inject(I18nService);
  private invoiceSvc = inject(InvoiceService);
  private auth       = inject(AuthService);
  private destroyRef = inject(DestroyRef);

  // ── Onglets : Relevé bancaire / Lexique ───────────────────────────────────
  tab = signal<Tab>('statement');
  readonly linkIcon  = LINK_ICON;
  readonly linkLabel = LINK_LABEL;
  private _lexiconChanged = false;

  setTab(t: Tab): void {
    this.tab.set(t);
    // Le lexique a changé : recalculer les liens du relevé
    if (t === 'statement' && this._lexiconChanged) { this._lexiconChanged = false; this.load(); }
  }

  onLexiconChanged(): void { this._lexiconChanged = true; }

  /** Flèches gauche / droite entre les deux onglets. */
  onTabKey(ev: KeyboardEvent, other: HTMLElement): void {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    ev.preventDefault();
    this.setTab(this.tab() === 'statement' ? 'lexicon' : 'statement');
    other.focus();
  }

  // ── Import ────────────────────────────────────────────────────────────────
  file        = signal<File | null>(null);
  importing   = signal(false);
  importError = signal('');
  importErrorLines = signal<string[]>([]);
  result      = signal<BankImportResult | null>(null);

  // ── Liste ─────────────────────────────────────────────────────────────────
  /** Par défaut, les lignes à partir du 1er mai 2026 (« Tout afficher » retire le filtre). */
  dateFrom = '2026-05-01';
  dateTo   = '';
  loading  = signal(false);
  error    = signal('');
  list     = signal<BankTransactionList | null>(null);

  // ── Recherche, filtres par colonne, tri, pages (dans le navigateur, sans nouvel appel) ──
  search  = signal('');
  picked  = signal<Record<Column, string[]>>({ ...NO_PICK });
  /** Filtre « Suivi » : 'true' = la ligne a un rapprochement, une note ou une pièce jointe ; 'false' = rien. */
  followed = signal<string[]>([]);
  readonly followOptions = FOLLOW_OPTIONS;
  page    = signal(1);
  readonly sort = new TableSort<Column>(['date', 'withdrawal', 'deposit']);

  private _rows = computed(() => this.list()?.rows ?? []);

  /** Valeur d'une cellule pour un filtre de colonne (une cellule vide a sa propre valeur). */
  private _id(r: BankTransactionRow, c: Column): string {
    const v = r[c];
    return v === null || v === '' ? EMPTY : String(v);
  }

  /** Valeurs distinctes de chaque colonne (parmi les lignes chargées), pour les listes à cocher. */
  options = computed<Record<Column, MultiSelectOption[]>>(() => {
    const rows = this._rows();
    const build = (c: Column): MultiSelectOption[] => {
      const ids = [...new Set(rows.map(r => this._id(r, c)))];
      const num = c === 'withdrawal' || c === 'deposit';
      ids.sort((a, b) => a === EMPTY ? 1 : b === EMPTY ? -1 : num ? Number(a) - Number(b) : a.localeCompare(b, 'fr', { numeric: true }));
      return ids.map(id => ({ id, label: id === EMPTY ? '(vide)' : num ? this.fmt(Number(id)) : id }));
    };
    return { date: build('date'), description: build('description'), withdrawal: build('withdrawal'), deposit: build('deposit'),
             linkName: build('linkName').map(o => o.id === EMPTY ? { ...o, label: '(aucun lien)' } : o) };
  });

  /** Critères « & » (ET) / « | » (OU) dans n'importe quelle colonne (ET) + valeurs cochées (OU dans une colonne, ET entre colonnes). */
  filtered = computed(() => {
    const terms = searchTerms(this.search());
    const picked = this.picked();
    const followed = this.followed();
    return this._rows().filter(r => {
      for (const c of COLUMNS) if (picked[c].length && !picked[c].includes(this._id(r, c))) return false;
      if (followed.length && !followed.includes(String(this.hasFollow(r)))) return false;
      if (!terms.length) return true;
      // Montants : tels qu'affichés (« 1 943,08 $ »), sans espace (« 1943,08 ») et bruts (« 1943.08 »)
      const amounts = [r.withdrawal, r.deposit].flatMap(a => a == null ? [] : [this.fmt(a), this.fmt(a).replace(/\s/g, ''), String(a)]);
      return matchesAll(terms, r.date, r.description, amounts,
                        r.linkName ?? '', r.linkType ? LINK_LABEL[r.linkType] : '', txRef(r), r.note ?? '', this.matchLabels(r),
                        (r.matches ?? []).map(m => m.companyName ?? ''), r.cancelledBy || r.cancels ? kw('annulée') : '');
    });
  });

  /** Export des lignes filtrées, dans l'ordre de tri affiché (toutes les pages). */
  exportRows = (): ExportDoc => listExportDoc({
    name: 'Releve_bancaire', title: 'Relevé bancaire', search: this.search(),
    extra: [this.dateFrom && `Du ${this.dateFrom}`, this.dateTo && `au ${this.dateTo}`].filter(Boolean).join(' '),
    columns: [{ header: 'Date', width: 12 }, { header: 'Description', width: 44 }, { header: 'Retrait', type: 'money' },
              { header: 'Dépôt', type: 'money' }, { header: 'Lié à', width: 28 }, { header: 'Factures', width: 20 },
              { header: 'N°', width: 8 }, { header: 'Annulation', width: 14 }, { header: 'Rapprochement', width: 30 },
              { header: 'Note', width: 40 }, { header: 'Pièces jointes', width: 10 }],
    rows: this.sorted().map(r => [r.date, r.description, r.withdrawal, r.deposit, r.linkName ?? '', this.billNumbers(r),
                                  txRef(r), r.cancelledBy ? `Annulée par ${txRef(r.cancelledBy)}` : r.cancels ? `Annule ${txRef(r.cancels)}` : '',
                                  this.matchLabels(r), r.note ?? '', this.attCount(r) || '']),
    landscape: true,
  });

  sorted = computed(() => this.sort.apply(this.filtered(), (r, k): SortValue => r[k]));

  pageCount = computed(() => Math.max(1, Math.ceil(this.sorted().length / PAGE_SIZE)));
  paged     = computed(() => {
    const p = Math.min(this.page(), this.pageCount());
    return this.sorted().slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  });
  currentPage = computed(() => Math.min(this.page(), this.pageCount()));

  // Totaux des lignes affichées (filtres appliqués)
  totalWithdrawals = computed(() => this._sum('withdrawal'));
  totalDeposits    = computed(() => this._sum('deposit'));
  net              = computed(() => Math.round((this.totalDeposits() - this.totalWithdrawals()) * 100) / 100);
  hasFilters       = computed(() => !!this.search().trim() || this.followed().length > 0 || COLUMNS.some(c => this.picked()[c].length > 0));

  linkedCount    = computed(() => this.filtered().filter(r => r.linkType).length);

  private _replace(row: BankTransactionRow): void {
    this.list.update(l => l ? { ...l, rows: l.rows.map(r => r.bankTransactionId === row.bankTransactionId ? row : r) } : l);
  }

  // ── Suivi d'une transaction (annulation, rapprochement, note, pièces jointes) ──
  readonly isMobile = (r: BankTransactionRow) => isMobileDeposit(r.description);
  readonly txRef = txRef;
  readonly canEditInvoices = this.auth.hasPerm('invoices.edit');   // même règle que l'API
  attachError = signal('');
  panelFor    = signal<string | null>(null);   // ligne dont le panneau de suivi est ouvert
  readonly panelRow = computed(() => this._rows().find(r => r.bankTransactionId === this.panelFor()) ?? null);
  highlight   = signal<string | null>(null);   // ligne atteinte par un lien d'annulation
  private _focusAfterLoad: string | null = null;
  private _highlightTimer?: ReturnType<typeof setTimeout>;

  openPanel(r: BankTransactionRow, ev?: Event): void {
    ev?.stopPropagation();
    this.panelFor.set(r.bankTransactionId);
  }

  /** Panneau fermé : le focus revient au bouton « Suivi » de la ligne. */
  closePanel(): void {
    const id = this.panelFor();
    this.panelFor.set(null);
    if (id) setTimeout(() => document.getElementById(`tx-open-${id}`)?.focus());
  }

  /** Ligne enregistrée par le panneau : remplace celle du relevé. */
  onPanelChanged(row: BankTransactionRow): void { this._replace(row); }

  /** Lien d'annulation : affiche l'autre transaction (dates élargies, filtres retirés si besoin), la met en évidence. */
  goToTransaction(ref: BankTransactionRef, ev?: Event): void {
    ev?.preventDefault();
    ev?.stopPropagation();
    this.panelFor.set(null);
    const id = ref.bankTransactionId;
    if (!this._rows().some(r => r.bankTransactionId === id)) {
      if (this.dateFrom && ref.date < this.dateFrom) this.dateFrom = ref.date;
      if (this.dateTo && ref.date > this.dateTo)     this.dateTo = ref.date;
      this._focusAfterLoad = id;
      this.load();
      return;
    }
    this._reveal(id);
  }

  private _reveal(id: string): void {
    if (!this.filtered().some(r => r.bankTransactionId === id)) this.resetFilters();
    const i = this.sorted().findIndex(r => r.bankTransactionId === id);
    if (i < 0) return;
    this.page.set(Math.floor(i / PAGE_SIZE) + 1);
    this.highlight.set(id);
    clearTimeout(this._highlightTimer);
    this._highlightTimer = setTimeout(() => this.highlight.set(null), 4000);
    setTimeout(() => {
      const row = document.getElementById(`tx-${id}`);
      row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      document.getElementById(`tx-open-${id}`)?.focus({ preventScroll: true });
    });
  }

  cancelledTitle(r: BankTransactionRow): string { return r.cancelledBy ? `Annulée le ${r.cancelledBy.date}` : ''; }
  cancelsTitle(r: BankTransactionRow): string { return r.cancels ? `${r.cancels.date} — ${r.cancels.description}` : ''; }

  /** Libellés des factures / de la charge ou du paiement employé associés (recherche, export). */
  matchLabels(r: BankTransactionRow): string { return (r.matches ?? []).map(m => m.label ?? '?').join(', '); }
  /** Colonne « Factures » : numéros des factures associées par le suivi. */
  billNumbers(r: BankTransactionRow): string {
    return (r.matches ?? []).filter(m => m.targetType === 'bill').map(m => m.label ?? '?').join(', ');
  }
  /** Colonne « Factures » à l'écran : 3 factures au plus par ligne de la cellule. */
  billNumberLines(r: BankTransactionRow): BankMatch[][] {
    const bills = (r.matches ?? []).filter(m => m.targetType === 'bill');
    const lines: BankMatch[][] = [];
    for (let i = 0; i < bills.length; i += 3) lines.push(bills.slice(i, i + 3));
    return lines;
  }
  /** Les groupes sont recréés à chaque vérification : sans suivi stable, Angular remplacerait les boutons
   *  entre l'appui et le relâchement de la souris, et le clic serait perdu. */
  trackIndex = (i: number) => i;
  trackMatch = (_: number, m: BankMatch) => m.id;
  /** Clic sur un numéro de la colonne « Factures » : télécharge le PDF de la facture. */
  downloadBill(m: BankMatch, ev: Event): void {
    ev.stopPropagation();
    if (m.billIdentifier == null) return;
    this.error.set('');
    this.invoiceSvc.downloadFile(m.billIdentifier).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => downloadBlob(blob, `${m.label ?? m.billIdentifier}.pdf`),
      error: err => this.error.set(httpErrorMessage(err, `Impossible de télécharger la facture`)),
    });
  }
  /** Écart (en cents) entre le total des éléments associés et le montant de la ligne ; null = rien d'associé. */
  private _gapCents(r: BankTransactionRow): number | null {
    if (!r.matches?.length) return null;
    const total = r.matches.reduce((s, m) => s + (m.amount ?? 0), 0);
    return Math.abs(Math.round(total * 100) - Math.round((r.withdrawal ?? r.deposit ?? 0) * 100));
  }
  /** 'ok' (vert) = écart de 2 $ ou moins, 'off' (rouge) = plus, null = rien d'associé. */
  matchBalance(r: BankTransactionRow): 'ok' | 'off' | null {
    const gap = this._gapCents(r);
    return gap == null ? null : gap <= MATCH_TOLERANCE_CENTS ? 'ok' : 'off';
  }
  matchBalanceTitle(r: BankTransactionRow): string {
    const b = this.matchBalance(r);
    if (!b) return '';
    const total = this.fmt(r.matches!.reduce((s, m) => s + (m.amount ?? 0), 0));
    if (this._gapCents(r) === 0) return `Total associé : ${total} = montant de la ligne`;
    return b === 'ok' ? `Total associé : ${total} ≈ montant de la ligne (${this.fmt(r.withdrawal ?? r.deposit)}), écart de 2 $ ou moins`
                      : `Total associé : ${total} ≠ montant de la ligne (${this.fmt(r.withdrawal ?? r.deposit)})`;
  }
  attCount(r: BankTransactionRow): number { return r.attachments?.length ?? (r.attachment ? 1 : 0); }
  /** Pièces jointes « facture » d'un retrait : affichées dans la colonne Factures. */
  billAtts(r: BankTransactionRow): AttachmentItem[] { return (r.attachments ?? []).filter(a => a.kind === 'bill'); }
  /** Autres pièces jointes : affichées sous la description. */
  otherAtts(r: BankTransactionRow): AttachmentItem[] { return (r.attachments ?? []).filter(a => a.kind !== 'bill'); }
  /** Ligne avec un suivi : facture / charge / paiement employé associé, note ou pièce jointe. */
  hasFollow(r: BankTransactionRow): boolean { return !!r.matches?.length || !!r.note?.trim() || this.attCount(r) > 0; }

  /** Clic sur le nom d'un document dans la cellule : l'ouvre dans un nouvel onglet (fichier récupéré avec la session). */
  openAttachment(a: AttachmentItem, ev: Event): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.attachError.set('');
    // Onglet ouvert tout de suite (sinon bloqué comme fenêtre surgissante), rempli à la réception
    const win = window.open('', '_blank');
    this.files.download(a.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: blob => {
        openBlob(win, blob, a.name, this.i18n.t('⬇ Télécharger'));
      },
      error: err => {
        win?.close();
        this.attachError.set(httpErrorMessage(err, `Impossible d'ouvrir la pièce jointe`));
      },
    });
  }

  trackRow(_: number, r: BankTransactionRow): string { return r.bankTransactionId; }

  private _sum(c: 'withdrawal' | 'deposit'): number {
    return Math.round(this.filtered().reduce((s, r) => s + (r[c] ?? 0), 0) * 100) / 100;
  }

  setSearch(v: string): void { this.search.set(v); this.page.set(1); }
  setPicked(c: Column, ids: string[]): void { this.picked.update(p => ({ ...p, [c]: ids })); this.page.set(1); }
  setFollowed(ids: string[]): void { this.followed.set(ids); this.page.set(1); }
  toggleSort(c: Column): void { this.sort.toggle(c); this.page.set(1); }
  resetFilters(): void {
    this.search.set('');
    this.picked.set({ ...NO_PICK });
    this.followed.set([]);
    this.page.set(1);
  }
  goTo(p: number): void { this.page.set(Math.min(Math.max(1, p), this.pageCount())); }

  ngOnInit(): void { this.load(); }

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const f = input.files?.[0] ?? null;
    this.result.set(null);
    this.importError.set('');
    this.importErrorLines.set([]);
    if (f && !f.name.toLowerCase().endsWith('.csv')) { this.file.set(null); this.importError.set('Le fichier doit être un CSV (.csv).'); return; }
    if (f && f.size > MAX_SIZE)                      { this.file.set(null); this.importError.set('Fichier trop volumineux (5 Mo maximum).'); return; }
    this.file.set(f);
  }

  importFile(input: HTMLInputElement): void {
    const f = this.file();
    if (!f || this.importing()) return;
    this.importing.set(true);
    this.importError.set('');
    this.importErrorLines.set([]);
    this.result.set(null);
    this.svc.importCsv(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: r => {
        this.importing.set(false);
        this.result.set(r);
        this.file.set(null);
        input.value = '';
        // Afficher la période du fichier qui vient d'être chargé
        if (r.dateMin && r.dateMax) { this.dateFrom = r.dateMin; this.dateTo = r.dateMax; }
        this.load();
      },
      error: err => {
        this.importing.set(false);
        this.importError.set(httpErrorMessage(err, `Le chargement a échoué`));
        this.importErrorLines.set(err?.error?.errors ?? []);
      },
    });
  }

  load(): void {
    if (this.dateFrom && this.dateTo && this.dateFrom > this.dateTo) { this.error.set('La date de début doit être avant la date de fin.'); return; }
    this.error.set('');
    this.loading.set(true);
    this.svc.list(this.dateFrom || undefined, this.dateTo || undefined).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: l => {
        this.list.set(l);
        this.loading.set(false);
        const opts = this.options();
        this.picked.update(p => ({
          date:        p.date.filter(id => opts.date.some(o => o.id === id)),
          description: p.description.filter(id => opts.description.some(o => o.id === id)),
          withdrawal:  p.withdrawal.filter(id => opts.withdrawal.some(o => o.id === id)),
          deposit:     p.deposit.filter(id => opts.deposit.some(o => o.id === id)),
          linkName:    p.linkName.filter(id => opts.linkName.some(o => o.id === id)),
        }));
        this.page.set(1);
        // Lien d'annulation vers une ligne hors des dates : la montrer une fois chargée
        const focus = this._focusAfterLoad;
        this._focusAfterLoad = null;
        if (focus) this._reveal(focus);
      },
      error: err => { this.error.set(httpErrorMessage(err, `Impossible de charger le relevé`)); this.loading.set(false); },
    });
  }

  clearDates(): void { this.dateFrom = ''; this.dateTo = ''; this.load(); }

  fmt(val: number | null): string {
    return val == null ? '' : val.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $';
  }

  plural(n: number, one: string, many: string): string { return `${n} ${n > 1 ? many : one}`; }
}
