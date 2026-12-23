import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WeekService } from '../../../state/pointage/week.service';

@Component({
    selector: 'app-date-picker',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule, FormsModule],
    templateUrl: './date-picker.component.html',
    styleUrls: ['./date-picker.component.scss']
})
export class DatePickerComponent implements OnDestroy {
  @Output() weekChange = new EventEmitter<Date>();
  /** Vrai : les semaines futures sont permises (Valider les semaines, Pointage employé) ; sinon la semaine courante est le maximum. */
  @Input() allowFuture = false;

  months = ['Janvier','Février','Mars','Avril','Mai','Juin',
            'Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  days   = ['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];

  get currentMonth(): number { return this.d.getMonth(); }
  set currentMonth(v: number) { this.setMonth(v); }

  get maxMonth(): number { return this._currentWeekStart().getMonth(); }
  get maxYear():  number { return this._currentWeekStart().getFullYear(); }

  isMonthDisabled(month: number): boolean {
    if (this.allowFuture) return false;
    const d = this.d;
    if (d.getFullYear() < this.maxYear) return false;
    if (d.getFullYear() > this.maxYear) return true;
    return month > this.maxMonth;
  }

  constructor(public svc: WeekService) {}

  // La semaine choisie est partagée entre les pages : en quittant une page qui permet le futur sur une semaine future,
  // on revient à la semaine courante pour que les pages plafonnées (Pointage) ne s'ouvrent pas sur une semaine future.
  ngOnDestroy(): void {
    if (this.allowFuture && this.svc.anchor() > this._currentWeekStart()) this.svc.goToday();
  }

  get d()         { return this.svc.anchor(); }
  get dayName()   { return this.days[this.d.getDay()]; }
  get monthName() { return this.months[this.d.getMonth()]; }
  get weekLabel() { return this.svc.weekLabel(); }

  // Lundi de la semaine courante (max autorisé) — public pour le template
  _currentWeekStart(): Date {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const day = today.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    today.setDate(today.getDate() + diff);
    return today;
  }

  // Vrai si la semaine affichée est le maximum permis (semaine courante, sauf si les semaines futures sont permises)
  get isCurrentWeek(): boolean {
    return !this.allowFuture && this.svc.anchor().getTime() >= this._currentWeekStart().getTime();
  }

  private _clamp(d: Date): Date {
    if (this.allowFuture) return d;
    const max = this._currentWeekStart();
    return d > max ? max : d;
  }

  private emit(d: Date): void {
    const clamped = this._clamp(d);
    this.svc.setDate(clamped);
    this.weekChange.emit(clamped);
  }

  setDay(v: number):   void { const d = new Date(this.d); d.setDate(v);     this.emit(d); }
  setMonth(v: number): void { const d = new Date(this.d); d.setMonth(v);    this.emit(d); }
  setYear(v: number):  void { const d = new Date(this.d); d.setFullYear(v); this.emit(d); }

  prevWeek(): void { this.svc.shift(-7); this.weekChange.emit(this.svc.anchor()); }

  nextWeek(): void {
    if (this.isCurrentWeek) return;  // bloqué — déjà à la semaine max
    this.svc.shift(7);
    // Re-vérifier après le shift
    if (!this.allowFuture && this.svc.anchor() > this._currentWeekStart()) {
      this.svc.setDate(this._currentWeekStart());
    }
    this.weekChange.emit(this.svc.anchor());
  }

  today(): void { this.svc.goToday(); this.weekChange.emit(this.svc.anchor()); }
}