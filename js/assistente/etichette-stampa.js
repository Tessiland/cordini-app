// ─── Assistente · stampa delle etichette ──────────────────────────
// Le stesse etichette dell'app di oggi (js/etichette.js): 62×36 mm, tipo,
// colore, partita, descrizione, scaffale e codice a barre. Sono ricopiate
// qui per non toccare l'app: la prova «stesse etichette» controlla che
// escano identiche. Unica differenza: i testi sono resi innocui prima di
// finire nella pagina.

import { esc } from './testi.js';

// Rimuove tutto il contenuto tra parentesi (es. "Bianco (Naturale)" → "Bianco")
const senzaParentesi = s => (s ?? '').replace(/\s*\(.*?\)\s*/g, '').trim();

export function etichettaHtml(prodotto, descrizione) {
  const coloreRaw = prodotto.colore || prodotto.coloriComponenti?.[0]?.nomeColore || '—';
  const colore = senzaParentesi(coloreRaw);

  return `
    <div class="print-label">
      <div class="print-label-tipo">${esc(prodotto.nome ?? '—')}</div>
      <div class="print-label-colore">${esc(colore)}</div>
      <div class="print-label-partita">${esc(prodotto.partita || '—')}</div>
      <div class="print-label-desc">${esc(descrizione)}</div>
      ${prodotto.ubicazione
        ? `<div class="print-label-ubicazione">${esc(prodotto.ubicazione)}</div>`
        : ''}
      ${prodotto.sku
        ? `<div class="print-label-barcode"><svg class="print-barcode-svg"></svg></div>`
        : ''}
    </div>`;
}

// le opzioni del codice a barre e del foglio: le stesse di js/etichette.js
export const CODICE_A_BARRE = { format: 'CODE128', width: 2, height: 32, displayValue: true, fontSize: 7, margin: 1, textMargin: 1, background: '#ffffff', lineColor: '#000000' };
export const FOGLIO = `
    @page { size: 62mm 36mm; margin: 0; }
    html, body { margin: 0 !important; padding: 0 !important; }
    #print-area {
      position: static !important;
      margin: 0 auto !important;
      padding: 0 !important;
      width: 62mm !important;
      background: #fff;
    }
  `;

export function stampaEtichette({ riga, descrizione, quante }) {
  const area = document.getElementById('print-area');
  area.innerHTML = Array.from({ length: quante }, (_, i) =>
    etichettaHtml(riga, descrizione) + (i < quante - 1 ? '<div class="print-label-break"></div>' : '')).join('');

  if (riga.sku && window.JsBarcode) {
    area.querySelectorAll('.print-barcode-svg').forEach(svg => {
      window.JsBarcode(svg, riga.sku, CODICE_A_BARRE);
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      svg.style.width = '50mm';
      svg.style.height = '8mm';
    });
  }

  let stile = document.getElementById('label-print-style');
  if (!stile) { stile = document.createElement('style'); stile.id = 'label-print-style'; document.head.appendChild(stile); }
  stile.textContent = FOGLIO;

  window.print();
  setTimeout(() => { stile.textContent = ''; area.innerHTML = ''; }, 1500);
}
