import { Injectable, NgZone, OnDestroy, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

/** invitation · update (modifié) · cancel (annulé) · response (réponse à une invitation) · reminder (rappel). */
export type NotificationKind = 'invitation' | 'update' | 'cancel' | 'response' | 'reminder';

export interface AppNotification {
  id:        string;
  kind:      NotificationKind;
  title:     string;
  body:      string | null;
  /** Page à ouvrir dans TimeGuard (ex. « /calendrier?event=… »). */
  link:      string | null;
  eventId:   string | null;
  createdAt: string;
  read:      boolean;
  /** Destinataire : soi, ou un employé dont on est responsable (lecture seule). */
  employeeId:   string;
  employeeName: string;
  mine:         boolean;
}

/** Filtre de la cloche : soi puis les employés dont on est responsable. */
export interface NotificationPerson { id: string; label: string; me: boolean; }

/** Délai entre deux vérifications du nombre de notifications non lues. */
const POLL_MS = 60_000;
/** En-tête des requêtes automatiques : elles ne comptent pas comme activité pour le délai d'inactivité. */
const BACKGROUND = { 'X-Background': '1' };

/**
 * Notifications de la cloche (barre de navigation). Le nombre de non lues est relu toutes les minutes tant que
 * l'onglet est affiché, et au retour sur l'onglet ; la liste se charge à l'ouverture de la cloche.
 * `fresh` reçoit les notifications arrivées depuis la vérification précédente (rappels affichés en bandeau).
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService implements OnDestroy {
  readonly unread  = signal(0);
  readonly items   = signal<AppNotification[]>([]);
  readonly loading = signal(false);
  readonly fresh   = signal<AppNotification[]>([]);
  /** Soi + équipe ; le filtre n'est proposé que s'il y a au moins un autre employé. */
  readonly people  = signal<NotificationPerson[]>([]);
  /** '' = toutes (les miennes + mon équipe), sinon un destinataire. */
  readonly filter  = signal('');

  private timer: ReturnType<typeof setInterval> | null = null;
  private seen = new Set<string>();
  private primed = false;
  private readonly onVisible = () => { if (document.visibilityState === 'visible') this.poll(); };

  constructor(private http: HttpClient, private zone: NgZone) {}

  /** Démarre la vérification périodique (à la connexion). */
  start(): void {
    if (this.timer) return;
    this.poll();
    // Hors de la zone Angular : le minuteur ne déclenche pas de détection de changements à vide
    this.zone.runOutsideAngular(() => {
      this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.zone.run(() => this.poll()); }, POLL_MS);
    });
    document.addEventListener('visibilitychange', this.onVisible);
  }

  /** Arrête tout et oublie les notifications (déconnexion). */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    document.removeEventListener('visibilitychange', this.onVisible);
    this.unread.set(0); this.items.set([]); this.fresh.set([]); this.people.set([]); this.filter.set('');
    this.seen.clear(); this.primed = false;
  }

  ngOnDestroy(): void { this.stop(); }

  /** Relit le nombre de non lues ; s'il augmente, recharge la liste pour signaler les nouvelles. */
  poll(): void {
    // Requête « de fond » : vérifiée par l'API mais ne prolonge pas la session (délai d'inactivité)
    this.http.get<{ unread: number }>('/api/notifications/unread-count', { headers: BACKGROUND }).subscribe({
      next: r => {
        const before = this.unread();
        this.unread.set(r.unread);
        if (!this.primed || r.unread > before) this.load(true);
      },
      error: () => { /* silencieux : la cloche ne doit jamais gêner le travail */ },
    });
  }

  /** background = rechargement automatique (pas une action de l'utilisateur). */
  load(background = false): void {
    this.loading.set(true);
    const params: Record<string, string | number> = { take: 30 };
    if (this.filter()) params['employeeId'] = this.filter();
    this.http.get<{ items: AppNotification[]; unread: number }>('/api/notifications',
      { params, headers: background ? BACKGROUND : undefined }).subscribe({
      next: r => {
        this.items.set(r.items);
        this.unread.set(r.unread);
        // Première lecture : rien n'est « nouveau ». Ensuite, MES non lues jamais vues sont signalées
        // (celles de l'équipe s'affichent dans la liste, sans bandeau).
        const fresh = this.primed ? r.items.filter(n => n.mine && !n.read && !this.seen.has(n.id)) : [];
        r.items.forEach(n => this.seen.add(n.id));
        this.primed = true;
        if (fresh.length) this.fresh.set(fresh);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  /** Liste du filtre (à l'ouverture de la cloche). */
  loadPeople(): void {
    this.http.get<NotificationPerson[]>('/api/notifications/people').subscribe({
      next: list => this.people.set(list),
      error: () => this.people.set([]),
    });
  }

  setFilter(employeeId: string): void {
    this.filter.set(employeeId);
    this.load();
  }

  /** Seules MES notifications se marquent comme lues (celles de l'équipe gardent leur état). */
  markRead(n: AppNotification): void {
    if (n.read || !n.mine) return;
    this.items.update(list => list.map(x => x.id === n.id ? { ...x, read: true } : x));
    this.unread.update(v => Math.max(0, v - 1));
    this.http.post(`/api/notifications/${n.id}/read`, {}).subscribe({ error: () => this.poll() });
  }

  markAllRead(): void {
    this.items.update(list => list.map(x => x.mine ? { ...x, read: true } : x));
    this.unread.set(0);
    this.http.post('/api/notifications/read-all', {}).subscribe({ error: () => this.poll() });
  }

  dismissFresh(): void { this.fresh.set([]); }
}
