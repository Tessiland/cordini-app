import {
  collection, query, orderBy, onSnapshot, doc, addDoc,
  getDoc, updateDoc, deleteDoc, runTransaction, writeBatch,
  serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getProdotti } from './magazzino.js';
import { openModal, closeModal } from './nav.js';

let db;
let ordiniStorico  = [];
let outputDirHandle = null;

export function initOrdiniFornitori(firestoreDb) {
  db = firestoreDb;

  document.getElementById('aggiorna-proposte-btn').addEventListener('click', generaProposte);
  document.getElementById('list-proposte').addEventListener('click', gestisciClickProposte);
  document.getElementById('list-storico').addEventListener('click', gestisciClickStorico);
  document.getElementById('list-storico').addEventListener('change', gestisciChangeStorico);
  document.getElementById('list-chiusi').addEventListener('click', gestisciClickStorico);
  document.getElementById('copy-email-btn').addEventListener('click', copiaTestoEmail);
  document.getElementById('collega-output-btn').addEventListener('click', selezionaCartellaOutput);

  ripristinaCartellaOutput();
  generaProposte();
  caricaStorico();
}

// ─── Cartella Output (File System Access API) ─────────────────────
async function ripristinaCartellaOutput() {
  try {
    const handle = await leggiHandleDaIDB();
    if (!handle) return;
    const perm = await handle.requestPermission({ mode: 'readwrite' });
    if (perm === 'granted') { outputDirHandle = handle; aggiornaStatoOutput(); }
  } catch { /* silenzioso */ }
}

async function selezionaCartellaOutput() {
  if (!window.showDirectoryPicker) {
    alert('Funzione disponibile solo su Chrome o Edge. Su Safari usa il bottone "Copia testo" nel modal.');
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    outputDirHandle = handle;
    await salvaHandleInIDB(handle);
    aggiornaStatoOutput();
  } catch (e) {
    if (e.name !== 'AbortError') console.error("Errore selezione cartella:", e);
  }
}

function aggiornaStatoOutput() {
  const btn    = document.getElementById('collega-output-btn');
  const status = document.getElementById('output-folder-status');
  if (outputDirHandle) {
    btn.innerHTML    = `<i class="fas fa-folder-open"></i> ${outputDirHandle.name}`;
    btn.style.color  = 'var(--success)';
    status.textContent = '';
  } else {
    btn.innerHTML    = '<i class="fas fa-folder"></i> Collega cartella Output';
    btn.style.color  = '';
    status.textContent = 'Nessuna cartella collegata — gli ordini non verranno salvati automaticamente.';
  }
}

async function salvaOrdineInOutput(fornitore, testo) {
  if (!outputDirHandle) return;
  try {
    const ora      = new Date();
    const yyyymmdd = ora.toISOString().slice(0, 10).replace(/-/g, '');
    const nome     = fornitore.trim().replace(/[^a-zA-Z0-9À-ÿ]/g, '_').replace(/_+/g, '_');
    const nomeFile = `${yyyymmdd}_${nome}.txt`;
    const file     = await outputDirHandle.getFileHandle(nomeFile, { create: true });
    const writable = await file.createWritable();
    await writable.write(testo);
    await writable.close();
  } catch (err) {
    console.error("Errore salvataggio Output:", err);
  }
}

// ─── IndexedDB per persistere il directory handle ─────────────────
function apriIDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('cordini-fs', 1);
    req.onupgradeneeded = e => e.target.result.createObjectStore('handles');
    req.onsuccess  = e => resolve(e.target.result);
    req.onerror    = () => reject(req.error);
  });
}
async function salvaHandleInIDB(handle) {
  const db = await apriIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'output');
    tx.oncomplete = resolve;
    tx.onerror    = () => reject(tx.error);
  });
}
async function leggiHandleDaIDB() {
  const db = await apriIDB();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction('handles', 'readonly');
    const req = tx.objectStore('handles').get('output');
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror   = () => resolve(null);
  });
}

// Chiamata da app.js quando si naviga nella sezione Ordini, per aggiornare le proposte
export function refreshProposte() { generaProposte(); }

// ─── Proposte ─────────────────────────────────────────────────────
function generaProposte() {
  const prodotti = getProdotti();

  const daOrdinare = prodotti.filter(p =>
    p.quantitaDisponibile <= p.sogliaAvviso &&
    !(p.quantitaOrdinata > 0) &&
    !p.congelato
  );

  const container = document.getElementById('list-proposte');

  if (daOrdinare.length === 0) {
    container.innerHTML = '<p class="empty-state">Nessun prodotto da ordinare.</p>';
    return;
  }

  const perFornitore = {};
  daOrdinare.forEach(p => {
    const f = p.idFornitore ?? '—';
    if (!perFornitore[f]) perFornitore[f] = [];
    perFornitore[f].push(p);
  });

  container.innerHTML = '';
  Object.keys(perFornitore)
    .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }))
    .forEach(f => container.appendChild(creaCardProposta(f, perFornitore[f])));
}

function creaCardProposta(fornitore, prodotti) {
  const righe = prodotti.map(p => `
    <tr data-id="${p.id}">
      <td><input type="checkbox" class="order-item-checkbox" checked></td>
      <td class="td-codice">${p.codice ?? '—'}</td>
      <td class="td-nome">${p.nome}</td>
      <td><input type="number" class="order-qty-input" value="${p.minimoOrdinabile ?? 1}" min="1"></td>
      <td class="td-unita">${p.unitaDiAcquisto ?? 'BOX'}</td>
      <td><input type="date" class="row-data-consegna"></td>
      <td><button type="button" class="congela-btn" data-id="${p.id}" data-nome="${p.nome}" title="Congela: non proporre più questo colore">
        <i class="fas fa-snowflake"></i>
      </button></td>
    </tr>`).join('');

  const card = document.createElement('div');
  card.className = 'proposta-card';

  card.innerHTML = `
    <div class="proposta-header">
      <div class="proposta-fornitore">${fornitore}</div>
      <button class="btn-primary btn-sm crea-ordine-btn">
        <i class="fas fa-paper-plane"></i> Crea Ordine
      </button>
    </div>
    <div class="table-scroll">
      <table class="proposta-table">
        <thead><tr>
          <th style="width:2.5rem"></th>
          <th>Codice</th><th>Nome</th>
          <th style="width:5rem">Qtà</th><th>Unità</th>
          <th style="width:9rem">Data Spedizione</th>
          <th style="width:2.5rem"></th>
        </tr></thead>
        <tbody>${righe}</tbody>
      </table>
    </div>
    <div class="proposta-footer">
      <span class="proposta-data-label">
        <i class="fas fa-calendar-alt"></i> Data spedizione di default:
      </span>
      <input type="date" class="proposta-data-default">
      <button class="btn-ghost btn-sm applica-data-btn">
        <i class="fas fa-check"></i> Applica a tutti
      </button>
    </div>`;

  return card;
}

function gestisciClickProposte(e) {
  const btn = e.target.closest('button');
  if (!btn) return;

  const card = btn.closest('.proposta-card');
  if (!card) return;

  // "Applica a tutti" — copia la data di default su ogni riga
  if (btn.classList.contains('applica-data-btn')) {
    const dataDefault = card.querySelector('.proposta-data-default').value;
    card.querySelectorAll('.row-data-consegna').forEach(input => {
      input.value = dataDefault;
    });
    return;
  }

  // "Congela" — il colore non viene più proposto per l'ordine
  if (btn.classList.contains('congela-btn')) {
    if (!confirm(`Congelare "${btn.dataset.nome}"?\nNon verrà più proposto per l'ordine. Puoi ripristinarlo da Magazzino → Materia Prima → Congelati.`)) return;
    btn.disabled = true;
    congelaProdotto(btn.dataset.id).finally(() => { btn.disabled = false; });
    return;
  }

  if (!btn.classList.contains('crea-ordine-btn')) return;

  const fornitore = card.querySelector('.proposta-fornitore').textContent;
  const righe = Array.from(card.querySelectorAll('tbody tr'))
    .filter(row => row.querySelector('.order-item-checkbox').checked);

  if (righe.length === 0) { alert('Seleziona almeno un prodotto.'); return; }

  const prodotti = righe.map(row => {
    const mp = getProdotti().find(p => p.id === row.dataset.id);
    return {
      idProdotto:       row.dataset.id,
      codice:           row.querySelector('.td-codice').textContent,
      nome:             row.querySelector('.td-nome').textContent,
      articolo:         mp?.articolo || null,
      quantitaOrdinata: parseInt(row.querySelector('.order-qty-input').value, 10),
      unita:            row.querySelector('.td-unita').textContent.trim(),
      dataSpedizione:     row.querySelector('.row-data-consegna').value || null,
      ricevuto:         false
    };
  });

  const invalidi = prodotti.filter(p => isNaN(p.quantitaOrdinata) || p.quantitaOrdinata <= 0);
  if (invalidi.length > 0) { alert(`Quantità non valida per: "${invalidi[0].nome}"`); return; }

  btn.disabled = true;
  creaOrdine(fornitore, prodotti).finally(() => { btn.disabled = false; });
}

// ─── Congela colore ────────────────────────────────────────────────
async function congelaProdotto(idProdotto) {
  try {
    await updateDoc(doc(db, "prodotti", idProdotto), { congelato: true });
    const p = getProdotti().find(p => p.id === idProdotto);
    if (p) p.congelato = true;
    generaProposte();
  } catch (err) {
    console.error("Errore congelamento:", err);
    alert("Errore durante il congelamento.");
  }
}

async function creaOrdine(fornitore, prodotti) {
  try {
    const batch = writeBatch(db);

    batch.set(doc(collection(db, "ordini")), {
      idFornitore: fornitore,
      dataOrdine:  serverTimestamp(),
      stato:       'Attivo',
      prodotti
    });

    prodotti.forEach(p => {
      batch.update(doc(db, "prodotti", p.idProdotto), {
        quantitaOrdinata:    increment(p.quantitaOrdinata),
        dataSpedizione: p.dataSpedizione || null
      });
    });

    await batch.commit();
    const testo = generaTestoOrdine(fornitore, prodotti);
    await salvaOrdineInOutput(fornitore, testo);
    mostraTestoEmail(testo);
    generaProposte();
  } catch (err) {
    console.error("Errore creazione ordine:", err);
    alert("Errore durante la creazione dell'ordine.");
  }
}

function generaTestoOrdine(fornitore, prodotti) {
  const data  = new Date().toLocaleDateString('it-IT');
  const righe = prodotti
    .map(p => {
      const dataSpedizione = p.dataSpedizione
        ? ` (consegna: ${new Date(p.dataSpedizione + 'T00:00:00').toLocaleDateString('it-IT')})`
        : '';
      const descrizione = p.articolo ? `${p.articolo}, colore ${p.nome}` : p.nome;
      return `• ${p.codice} — ${descrizione} — ${p.quantitaOrdinata} ${p.unita}${dataSpedizione}`;
    })
    .join('\n');

  return `Ordine ONIRICA s.r.l. — ${data}

Spett. ${fornitore},

Si richiede la seguente fornitura:
${righe}

Cordiali saluti
ONIRICA s.r.l.`;
}

function mostraTestoEmail(testo) {
  document.getElementById('email-testo').value = testo;
  openModal('modal-email');
}

function copiaTestoEmail() {
  const textarea = document.getElementById('email-testo');
  textarea.select();
  navigator.clipboard.writeText(textarea.value).then(() => {
    const btn = document.getElementById('copy-email-btn');
    btn.textContent = 'Copiato!';
    setTimeout(() => { btn.innerHTML = '<i class="fas fa-copy"></i> Copia testo'; }, 2000);
  }).catch(() => {
    // Fallback per browser senza clipboard API
    document.execCommand('copy');
  });
}

// ─── Storico ──────────────────────────────────────────────────────
function caricaStorico() {
  const q = query(collection(db, "ordini"), orderBy("dataOrdine", "desc"));
  onSnapshot(q, snap => {
    ordiniStorico = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderStorico();
  }, err => console.error("Errore storico ordini:", err));
}

// Un ordine è chiuso quando tutte le sue righe sono arrivate. Finché ne manca una resta «In arrivo».
function ordineChiuso(ordine) {
  const prodotti = ordine.prodotti ?? [];
  return prodotti.length > 0 && prodotti.every(p => p.ricevuto);
}

// Due elenchi (lotto B): «In arrivo» e «Chiusi». Prima stavano insieme sotto «Storico», e quelli chiusi
// (12 su 14) coprivano i due su cui c'era da fare qualcosa.
function renderStorico() {
  const elenchi = [
    ['list-storico', 'ordini-conta-arrivo', ordiniStorico.filter(o => !ordineChiuso(o)), 'Nessun ordine in arrivo.'],
    ['list-chiusi',  'ordini-conta-chiusi', ordiniStorico.filter(ordineChiuso),          'Nessun ordine chiuso.'],
  ];
  for (const [idElenco, idConta, ordini, vuoto] of elenchi) {
    const container = document.getElementById(idElenco);
    document.getElementById(idConta).textContent = ordini.length ? `(${ordini.length})` : '';
    if (ordini.length === 0) {
      container.innerHTML = `<p class="empty-state">${vuoto}</p>`;
      continue;
    }
    container.innerHTML = '';
    ordini.forEach(o => container.appendChild(creaCardStorico(o)));
  }
}

function creaCardStorico(ordine) {
  const data = ordine.dataOrdine
    ? ordine.dataOrdine.toDate().toLocaleDateString('it-IT')
    : '—';

  const prodotti       = ordine.prodotti ?? [];
  const tuttiRicevuti  = ordineChiuso(ordine);

  const prodottiHtml = prodotti.map((p, i) => {
    const dataFmt = p.dataSpedizione
      ? new Date(p.dataSpedizione + 'T00:00:00').toLocaleDateString('it-IT')
      : '';
    const btnArrivo = p.ricevuto
      ? `<button class="arrivo-btn-completato" disabled>Caricata</button>`
      : `<button class="arrivo-btn"
           data-product-id="${p.idProdotto}"
           data-order-id="${ordine.id}"
           data-item-index="${i}"
           data-quantity="${p.quantitaOrdinata}"
           data-unita="${p.unita}"
           data-nome="${p.nome}">Arrivata</button>`;
    return `
      <li class="storico-item${p.ricevuto ? ' ricevuto' : ''}">
        <div class="storico-item-main">
          <span class="storico-item-nome">${p.nome} (${p.codice ?? '—'}) — <strong>${p.quantitaOrdinata} ${p.unita}</strong>${p.ricevuto && p.kgArrivati != null ? ` · arrivati ${p.kgArrivati} KG in ${p.boxCaricati ?? '?'} box` : ''}</span>
          <div class="storico-item-data-row">
            <input type="date" class="storico-prodotto-data"
              value="${p.dataSpedizione ?? ''}"
              data-ordine-id="${ordine.id}"
              data-item-index="${i}"
              ${p.ricevuto ? 'disabled' : ''}
              title="Data spedizione fornitore">
            ${dataFmt ? `<span class="storico-consegna-fmt">${dataFmt}</span>` : ''}
          </div>
        </div>
        ${btnArrivo}
      </li>`;
  }).join('');

  const card = document.createElement('div');
  card.className = `ordine-storico-card${tuttiRicevuti ? ' completato' : ''}`;
  card.dataset.id = ordine.id;
  card.innerHTML = `
    <div class="storico-header">
      <div>
        <div class="storico-fornitore">${ordine.idFornitore}</div>
        <div class="storico-data">del ${data}</div>
      </div>
      <button class="btn-ghost btn-sm cancella-ordine-btn" data-id="${ordine.id}" title="Cancella ordine" aria-label="Cancella ordine">
        <i class="fas fa-trash"></i>
      </button>
    </div>
    <div class="storico-bulk-date">
      <span class="storico-consegna-label"><i class="fas fa-calendar-alt"></i> Data spedizione di default:</span>
      <input type="date" class="storico-data-default">
      <button class="btn-ghost btn-sm applica-tutti-storico-btn" data-id="${ordine.id}">
        <i class="fas fa-check"></i> Applica a tutti
      </button>
    </div>
    <ul class="storico-prodotti">${prodottiHtml}</ul>
    ${tuttiRicevuti ? '<div class="storico-completato-badge"><i class="fas fa-check-circle"></i> Tutto ricevuto</div>' : ''}
  `;

  return card;
}

function gestisciClickStorico(e) {
  const btn = e.target.closest('button');
  if (!btn) return;

  if (btn.classList.contains('arrivo-btn')) {
    btn.disabled = true;
    registraArrivo(
      btn.dataset.productId, btn.dataset.orderId,
      parseInt(btn.dataset.itemIndex), parseInt(btn.dataset.quantity),
      btn.dataset.unita, btn.dataset.nome
    ).finally(() => { btn.disabled = false; });
  } else if (btn.classList.contains('cancella-ordine-btn')) {
    cancellaOrdine(btn.dataset.id);
  } else if (btn.classList.contains('applica-tutti-storico-btn')) {
    const card      = btn.closest('.ordine-storico-card');
    const dataVal   = card.querySelector('.storico-data-default').value;
    const ordineId  = btn.dataset.id;
    card.querySelectorAll('.storico-prodotto-data:not(:disabled)').forEach(input => {
      input.value = dataVal;
    });
    applicaDataATutti(ordineId, dataVal);
  }
}

function gestisciChangeStorico(e) {
  const input = e.target.closest('.storico-prodotto-data');
  if (!input) return;
  aggiornaDataConsegnaProdotto(
    input.dataset.ordineId,
    parseInt(input.dataset.itemIndex),
    input.value || null
  );
}

async function aggiornaDataConsegnaProdotto(ordineId, itemIndex, dataSpedizione) {
  const ordine = ordiniStorico.find(o => o.id === ordineId);
  if (!ordine) return;
  const prodotti = ordine.prodotti.map((p, i) =>
    i === itemIndex ? { ...p, dataSpedizione: dataSpedizione ?? null } : p
  );
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "ordini", ordineId), { prodotti });
    const item = ordine.prodotti[itemIndex];
    if (item?.idProdotto) {
      batch.update(doc(db, "prodotti", item.idProdotto), {
        dataSpedizione: dataSpedizione || null
      });
    }
    await batch.commit();
  } catch (err) { console.error("Errore salvataggio data consegna:", err); }
}

async function applicaDataATutti(ordineId, dataSpedizione) {
  const ordine = ordiniStorico.find(o => o.id === ordineId);
  if (!ordine) return;
  const prodotti = ordine.prodotti.map(p =>
    p.ricevuto ? p : { ...p, dataSpedizione: dataSpedizione || null }
  );
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "ordini", ordineId), { prodotti });
    ordine.prodotti.forEach(p => {
      if (!p.ricevuto && p.idProdotto) {
        batch.update(doc(db, "prodotti", p.idProdotto), {
          dataSpedizione: dataSpedizione || null
        });
      }
    });
    await batch.commit();
  } catch (err) { console.error("Errore applica data a tutti:", err); }
}

// ─── Battesimo (registra arrivo merce) ────────────────────────────
// Filato ordinato a chili (dal 02/12/2026): si chiedono i chili arrivati (di solito tutti) e i box in cui sono arrivati.
// In magazzino entrano i box; chili e box restano scritti sulla riga dell'ordine. Se mancano almeno i chili di un box,
// il resto rimane in arrivo come riga a parte; una differenza più piccola chiude la riga (il filato arriva a box interi).
async function registraArrivo(productId, orderId, itemIndex, quantity, unita, nomeProdotto) {
  let quantitaDaCaricare, kgArrivati = null, restoKg = 0;

  if (unita === 'KG') {
    const kgIn = prompt(`"${nomeProdotto}": ordinati ${quantity} KG.\nQuanti KG sono arrivati? (numero intero, quello del documento di consegna)`, String(quantity));
    if (kgIn === null) return;
    if (!/^\d+$/.test(kgIn.trim()) || Number(kgIn) < 1 || Number(kgIn) >= 5000) { alert('Chili non validi: serve un numero intero.'); return; }
    kgArrivati = parseInt(kgIn, 10);
    const kgBox = Number(getProdotti().find(p => p.id === productId)?.kgPerCartone) || 0;
    const solito = kgBox > 0 ? `\n(di solito un box è da ${kgBox} KG: sarebbero circa ${Math.max(1, Math.round(kgArrivati / kgBox))})` : '';
    const input = prompt(`Arrivati ${kgArrivati} KG di "${nomeProdotto}".\nIn quanti BOX? Sono quelli che entrano in magazzino.${solito}`);
    if (input === null) return;
    if (!/^\d+$/.test(input.trim()) || Number(input) >= 200) { alert('Box non validi: serve un numero intero.'); return; }
    quantitaDaCaricare = parseInt(input, 10);
    const mancano = quantity - kgArrivati;
    restoKg = mancano >= (kgBox > 0 ? kgBox : 1) ? mancano : 0;
    const coda = restoKg > 0 ? `\nRestano da arrivare ${restoKg} KG: li trovi qui sotto come riga a parte.`
      : kgArrivati !== quantity ? `\nOrdinati ${quantity} KG: la riga si chiude.` : '';
    if (!confirm(`Carico ${quantitaDaCaricare} BOX (${kgArrivati} KG) di "${nomeProdotto}".${coda}\nConfermi?`)) return;
  } else {
    if (!confirm(`Confermi arrivo di ${quantity} ${unita} di "${nomeProdotto}"?`)) return;
    quantitaDaCaricare = quantity;
  }

  try {
    const productRef = doc(db, "prodotti", productId);
    const orderRef   = doc(db, "ordini", orderId);

    await runTransaction(db, async t => {
      const [prodSnap, ordSnap] = await Promise.all([t.get(productRef), t.get(orderRef)]);
      if (!prodSnap.exists()) throw new Error("Prodotto non trovato.");
      if (!ordSnap.exists())  throw new Error("Ordine non trovato.");

      const attualeDisp     = prodSnap.data().quantitaDisponibile ?? 0;
      const attualeOrdinato = prodSnap.data().quantitaOrdinata    ?? 0;

      // la riga dev'essere ancora quella del pulsante: un'altra postazione può averla già caricata o aver cambiato l'ordine
      const prodotti = [...(ordSnap.data().prodotti ?? [])];
      const riga = prodotti[itemIndex];
      // (anche nella quantità: un resto rifatto dalla schermata semplice può stare allo stesso posto con un altro numero)
      if (!riga || riga.ricevuto || riga.idProdotto !== productId || parseInt(riga.quantitaOrdinata ?? 0) !== quantity) throw new Error("Nel frattempo l'ordine è cambiato: ricarica la pagina e riprova.");

      const nuovoOrdinato = Math.max(0, attualeOrdinato - (restoKg > 0 ? kgArrivati : quantity));
      t.update(productRef, {
        quantitaDisponibile:  attualeDisp + quantitaDaCaricare,
        quantitaOrdinata:     nuovoOrdinato,
        dataSpedizione: nuovoOrdinato === 0 ? null : prodSnap.data().dataSpedizione ?? null,
        // la nota di consegna («Spedizione settimana 50…») non serve più quando è arrivato tutto
        ...(nuovoOrdinato === 0 ? { notaConsegna: '' } : {})
      });

      prodotti[itemIndex] = { ...riga, ricevuto: true,
        ...(kgArrivati != null ? { kgArrivati, boxCaricati: quantitaDaCaricare, ...(restoKg > 0 ? { quantitaOrdinata: kgArrivati } : {}) } : {}) };
      if (restoKg > 0) prodotti.push({ ...riga, quantitaOrdinata: restoKg, ricevuto: false });   // il resto, ancora da arrivare
      t.update(orderRef, { prodotti });
    });
  } catch (err) {
    console.error("Errore registrazione arrivo:", err);
    alert(`Errore: ${err.message}`);
  }
}

// ─── Cancella ordine ──────────────────────────────────────────────
// Quanto togliere da «ordinato», prodotto per prodotto: solo le righe
// non ancora arrivate (quelle arrivate l'hanno già tolto «Arrivata»).
function daTogliereDallOrdine(prodotti) {
  const daTogliere = new Map();
  for (const p of prodotti ?? []) {
    if (p.ricevuto || !p.idProdotto || !(p.quantitaOrdinata > 0)) continue;
    daTogliere.set(p.idProdotto, (daTogliere.get(p.idProdotto) ?? 0) + p.quantitaOrdinata);
  }
  return daTogliere;
}

async function cancellaOrdine(ordineId) {
  if (!confirm("Cancellare l'ordine? Le quantità non ancora arrivate verranno tolte da «ordinato».")) return;
  if (!confirm("Conferma definitiva: cancellare l'ordine?")) return;

  try {
    const ordineRef = doc(db, "ordini", ordineId);
    await runTransaction(db, async t => {
      const ordineSnap = await t.get(ordineRef);
      if (!ordineSnap.exists()) return;

      const daTogliere = daTogliereDallOrdine(ordineSnap.data().prodotti);
      const refs  = [...daTogliere.keys()].map(id => doc(db, "prodotti", id));
      const snaps = await Promise.all(refs.map(r => t.get(r)));

      snaps.forEach((snap, i) => {
        if (!snap.exists()) return;
        const prima = snap.data().quantitaOrdinata ?? 0;
        const dopo  = Math.max(0, prima - daTogliere.get(refs[i].id));
        t.update(refs[i], {
          quantitaOrdinata: dopo,
          // data e bollino si tolgono solo se non resta altro in arrivo
          ...(dopo === 0 ? { dataSpedizione: null, notaConsegna: '' } : {})
        });
      });
      t.delete(ordineRef);
    });
  } catch (err) {
    console.error("Errore cancellazione ordine:", err);
    alert(`Errore durante la cancellazione: ${err.message}`);
  }
}
