// ─── Assistente · avvio ───────────────────────────────────────────
// Accende la schermata semplice: stesso accesso e stesso archivio dell'app
// (js/firebase.js), magazzino letto in tempo reale, e i tre pezzi messi
// insieme: scritture (azioni.js), conversazione (dialogo.js), pagina
// (schermata.js). La schermata parte solo quando il magazzino è arrivato
// tutto: prima non si può confermare niente.

import { initFirebase } from '../firebase.js';
import { onAuthStateChanged, signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, query, where, onSnapshot, runTransaction, serverTimestamp, getDoc, getDocs, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { creaAzioni } from './azioni.js';
import { creaDialogo } from './dialogo.js';
import { creaSchermata } from './schermata.js';
import { stampaEtichette } from './etichette-stampa.js';
import { creaAI } from './ai.js';
import { GIORNI } from './conti.js';

const $ = id => document.getElementById(id);
const vedi = quale => { for (const id of ['attesa', 'accesso', 'pagina']) $(id).hidden = id !== quale; };
// due guasti diversi: la lettura del magazzino che si è fermata (resta finché non si ricarica) e la rete che manca (va e viene)
const guasti = { lettura: '', rete: '' };
function guasto(quale, testo) { guasti[quale] = testo ?? ''; const s = $('striscia-guasto'), t = guasti.lettura || guasti.rete; s.textContent = t; s.hidden = !t; }

// «alessandro@…» → «Alessandro»; un account di servizio («operatore1») non ha un nome da salutare
function nomeDa(email) {
  const n = String(email ?? '').split('@')[0];
  return /^[a-z]+$/i.test(n) ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : '';
}

async function avvia() {
  let firebase;
  try { firebase = await initFirebase(); }
  catch { $('attesa-testo').textContent = 'Non riesco a collegarmi. Controlla internet e ricarica la pagina.'; return; }
  const { auth, db } = firebase;
  if (window.DATI_FINTI) $('striscia-prova').hidden = false;      // copia di prova sul Mac: dati finti, nessun collegamento

  $('accesso-form').addEventListener('submit', async e => {
    e.preventDefault();
    $('accesso-errore').textContent = '';
    try { await signInWithEmailAndPassword(auth, $('email').value, $('password').value); }
    catch { $('accesso-errore').textContent = 'Email o password non corretti.'; }
  });

  let partita = false;
  onAuthStateChanged(auth, utente => {
    if (!utente) { if (partita) location.reload(); else vedi('accesso'); return; }   // uscito dall'app in un'altra scheda: si ricomincia dall'accesso
    if (partita) return;
    partita = true;
    $('password').value = '';      // la password non resta scritta nella pagina dopo l'accesso
    vedi('attesa');
    apri(db, utente);
  });
}

function apri(db, utente) {
  const stato = { prodottiFiniti: [], prodotti: [], ordini: [], movimentiPF: [], movimentiMP: [], ordiniProduzione: [], descrizioni: {} };
  const attesi = new Set(['prodottiFiniti', 'prodotti', 'ordini', 'movimentiPF', 'movimentiMP', 'descrizioni']);
  let schermata = null;
  // Ogni lettura in tempo reale che arriva fa avanzare questo contatore. Dopo una scrittura il magazzino nuovo arriva da lì, un
  // attimo dopo: la conversazione lo aspetta (poco), così i controlli sulla frase dopo vedono già l'operazione appena fatta.
  let versione = 0;
  const aspettano = new Set();
  const dopoScrittura = prima => (prima == null || versione > prima ? Promise.resolve() : new Promise(fatto => {
    const fine = () => { clearTimeout(timer); aspettano.delete(fine); setTimeout(fatto, 150); };     // un momento in più: una scrittura tocca più raccolte
    const timer = setTimeout(fine, 2000);
    aspettano.add(fine);
  }));

  function arrivato(nome) {
    attesi.delete(nome);
    if (attesi.size || schermata) return;
    const chiave = `cordini-assistente-ultima:${utente.email}`;
    const memoria = {
      leggi: () => JSON.parse(localStorage.getItem(chiave) ?? 'null'),
      scrivi: u => (u ? localStorage.setItem(chiave, JSON.stringify(u)) : localStorage.removeItem(chiave)),
    };
    const azioni = creaAzioni({ doc, collection, runTransaction, serverTimestamp, getDoc, getDocs, query, where }, db, { operatore: utente.email });
    const dialogo = creaDialogo({ stato: () => stato, azioni, stampa: stampaEtichette, nome: nomeDa(utente.email), memoria,
      primaDiScrivere: () => versione, dopoScrittura, fermo: () => guasti.lettura || guasti.rete,
      // l'AI: chiede al pezzo sul server col token di chi è entrato (se il pezzo non c'è, o è senza chiave, resta spenta e si fa come senza)
      ai: creaAI({ token: async () => (await utente.getIdToken?.()) ?? '' }) });
    schermata = creaSchermata({ dialogo });
    vedi('pagina');
    schermata.mostra(dialogo.inizio());
    // se l'ultima volta la pagina si era chiusa con un'operazione in dubbio, la si chiarisce subito e lo si dice
    dialogo.apertura().then(sc => { if (sc) schermata.mostra(sc); });
  }
  const errore = err => {
    console.error('Assistente, lettura del magazzino:', err);
    if (schermata) guasto('lettura', 'Non riesco a leggere il magazzino: i numeri potrebbero non essere aggiornati. Ricarica la pagina: finché non la ricarichi non registro niente.');
    else $('attesa-testo').textContent = 'Non riesco a leggere il magazzino. Controlla internet e ricarica la pagina.';
  };
  // le date messe dal server arrivano un attimo dopo la scrittura: nel frattempo vale quella stimata
  const righe = snap => snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
  const ascolta = (nome, rif) => onSnapshot(rif, snap => { stato[nome] = righe(snap); versione++; for (const f of [...aspettano]) f(); arrivato(nome); }, errore);

  const dal = new Date(); dal.setDate(dal.getDate() - GIORNI);
  const recenti = raccolta => query(collection(db, raccolta), where('timestamp', '>=', Timestamp.fromDate(dal)));   // come la sezione Alert
  ascolta('prodottiFiniti', collection(db, 'prodotti_finiti'));
  ascolta('prodotti', collection(db, 'prodotti'));
  ascolta('ordini', collection(db, 'ordini'));
  ascolta('movimentiPF', recenti('movimenti_pf'));
  ascolta('movimentiMP', recenti('movimenti'));
  onSnapshot(doc(db, 'tipologie', '_descrizioni'), snap => { stato.descrizioni = snap.exists() ? snap.data() : {}; arrivato('descrizioni'); }, errore);

  window.addEventListener('offline', () => guasto('rete', 'Manca il collegamento a internet: finché non torna non registro niente.'));
  window.addEventListener('online', () => guasto('rete', ''));
}

avvia();
