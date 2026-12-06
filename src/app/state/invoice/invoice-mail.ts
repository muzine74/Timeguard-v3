import { BillDetail, BillSummary } from './invoice.service';
import { ContactItem } from '../compagny/Company.service';
import { I18nService } from '../i18n/i18n.service';

/**
 * Objet et message du courriel d'une facture, traduits dans la langue choisie.
 * Partagés par « Envoyer les factures » et le renvoi depuis « Gestion des factures » : même texte des deux côtés.
 * `unpaid` : autres factures impayées du client (rappelées dans le message).
 */
export function invoiceMail(d: BillDetail, unpaid: BillSummary[], providerName: string,
                            i18n: Pick<I18nService, 't' | 'tLines'>): { subject: string; body: string } {
  const amount = d.totalWithTax.toLocaleString('fr-CA', { minimumFractionDigits: 2 }) + ' $';
  const subject = i18n.t(`Facture ${d.billNumber} — ${d.companyName}`);
  let msg = `Bonjour,\n\n`;
  msg += `Veuillez trouver en pièce jointe la facture ${d.billNumber} d'un montant de ${amount} pour la période ${d.period}.\n`;
  if (unpaid.length > 0) {
    msg += `\nNous vous rappelons que les factures suivantes sont en attente de paiement :\n`;
    unpaid.forEach(b => {
      const amt = b.totalWithTax.toLocaleString('fr-CA', { minimumFractionDigits: 2 });
      msg += `  — ${b.billNumber}  (${amt} $)\n`;
    });
    msg += `\nNous vous saurions gré de bien vouloir régulariser ces paiements dans les meilleurs délais.\n`;
  }
  msg += `\n\nNB : Veuillez indiquer le numéro de facture (${d.billNumber}) lors de votre paiement afin d'en assurer un bon suivi.\n`;
  msg += `\nMerci pour votre confiance.\n\nCordialement,\n${providerName}`;
  return { subject, body: i18n.tLines(msg) };
}

/** Destinataires par défaut : les contacts actifs de la compagnie qui ont un courriel, sinon le courriel du client de la facture. */
export function defaultRecipients(contacts: ContactItem[], clientEmail?: string | null): string[] {
  const fromContacts = [...new Set(contacts.filter(c => c.isActive && c.mail).map(c => c.mail!))];
  if (fromContacts.length > 0) return fromContacts;
  const fallback = clientEmail?.trim();
  return fallback ? [fallback] : [];
}

/** Identifiant à utiliser pour charger les contacts : le CompanyId s'il est réel, sinon le code de la compagnie. */
export function contactsKey(d: Pick<BillSummary, 'companyId' | 'companyCode'>): string {
  return d.companyId && d.companyId !== '00000000-0000-0000-0000-000000000000' ? d.companyId : d.companyCode;
}
