/**
 * Télécharge un fichier généré ou reçu (Blob) sous le nom donné.
 * Le lien temporaire est libéré après une minute, et non immédiatement : libéré trop tôt,
 * le téléchargement peut échouer (« annulé ») sur une machine lente ou dans Firefox/Safari.
 */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Types que le navigateur sait afficher dans un onglet. */
const VIEWABLE = /^(application\/pdf|image\/(png|jpe?g))$/i;

/**
 * Ouvre un document reçu (Blob) dans l'onglet `win` (ouvert au clic, sinon bloqué comme fenêtre surgissante),
 * en GARDANT SON NOM : un lien blob: ouvert tel quel s'enregistre sous un nom aléatoire.
 * - PDF / image : page avec le nom du fichier en titre, un bouton « Télécharger » qui enregistre sous ce nom,
 *   et le document affiché dessous ;
 * - autre type (Word, Excel…) ou onglet refusé : téléchargé directement sous son nom.
 * `downloadLabel` : libellé du bouton, déjà traduit par l'appelant.
 */
export function openBlob(win: Window | null, blob: Blob, fileName: string, downloadLabel = '⬇ Télécharger'): void {
  if (!win || !VIEWABLE.test(blob.type)) { win?.close(); downloadBlob(blob, fileName); return; }
  const url = URL.createObjectURL(blob);
  const d = win.document;
  d.title = fileName;
  d.body.style.cssText = 'margin:0;height:100vh;display:flex;flex-direction:column;font-family:system-ui,sans-serif;background:#525659';

  const bar = d.createElement('div');
  bar.style.cssText = 'display:flex;align-items:center;gap:12px;padding:8px 14px;background:#fff;border-bottom:1px solid #ddd';
  const name = d.createElement('strong');
  name.textContent = fileName;
  name.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px';
  const link = d.createElement('a');
  link.href = url;
  link.download = fileName;
  link.textContent = downloadLabel;
  link.style.cssText = 'flex:none;padding:7px 14px;border-radius:6px;background:#2563eb;color:#fff;text-decoration:none;font-size:14px;font-weight:600';
  bar.append(name, link);

  const isImage = blob.type.startsWith('image/');
  const view = d.createElement(isImage ? 'img' : 'iframe') as HTMLImageElement | HTMLIFrameElement;
  view.src = url;
  view.title = fileName;
  view.style.cssText = isImage
    ? 'margin:auto;max-width:100%;max-height:calc(100vh - 60px);object-fit:contain'
    : 'flex:1;width:100%;border:0';
  d.body.replaceChildren(bar, view);

  // Le lien reste valable tant que l'onglet est ouvert (le bouton doit encore marcher après une minute)
  win.addEventListener('pagehide', () => URL.revokeObjectURL(url));
}
