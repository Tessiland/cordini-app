// Rocche dei prodotti finiti: carico, prelievo e rettifica con la quantità (lotto C1, 18/12/2026).
// Prima il «+» e il «−» registravano una rocca per tocco e la matita riscriveva la quantità senza lasciare traccia
// (in due mesi 275 prelievi e 5 carichi nello storico). Qui ogni cambio di quantità è UN movimento con la sua quantità.
// Chi tocca questo file rilancia `node rocche.mjs` in CORDINI/assistente/prove.
import {
  collection, doc, runTransaction, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Come sul palmare (js/picking-mobile.js): un numero così in un solo colpo è un codice a barre finito nel campo.
export const ROCCHE_IMPOSSIBILI = 2000;

// Un errore che si può mostrare all'operatore così com'è.
export class ErroreRocche extends Error {}

const nomeMovimento = p => `${p.fornitore} — ${p.nome} — ${p.colore}`;

// Legge il numero scritto nel campo. Torna { n } oppure { errore } (la frase da mostrare).
//  · minimo: 1 per carico e prelievo, 0 per la rettifica e per la quantità di partenza di un prodotto nuovo
//  · sku: il codice del prodotto, per riconoscere un codice a barre letto nel campo
//  · fino: un numero da 2.000 in su passa solo se non supera questo (la rettifica verso il basso di un conto già alto)
export function leggiRocche(testo, { minimo = 1, sku = '', fino = 0 } = {}) {
  const t = String(testo ?? '').trim();
  if (t === '') return { errore: 'Scrivi il numero di rocche.' };
  if (!/^\d+$/.test(t)) return { errore: 'Scrivi un numero intero, senza virgole e senza segni.' };
  const n = Number(t);
  const codice = String(sku ?? '');
  if ((codice.length >= 4 && t.includes(codice)) || (n >= ROCCHE_IMPOSSIBILI && n > fino)) {
    return { errore: 'Numero troppo alto: forse hai letto un codice a barre nel campo. Controlla e riscrivi.' };
  }
  if (n < minimo) return { errore: minimo === 1 ? 'Scrivi almeno 1.' : `Scrivi almeno ${minimo}.` };
  return { n };
}

const NON_C_E = 'Questo prodotto non c\'è più: chiudi e ricarica la pagina.';
// La rete è caduta mentre si scriveva: può essere arrivato oppure no. Mai dire «non registrato» (26ª passata).
export const NON_SO = 'Non so se è stato registrato: la connessione è caduta mentre scrivevo. Riprova da qui: non si registra due volte.';
export const NON_SO_ALTROVE = 'La connessione è caduta mentre scrivevo. Riapri la stessa operazione su quel prodotto e riprova: non si registra due volte.';
const cambiate = ora => `Nel frattempo le rocche sono cambiate: ora sono ${ora}. Chiudi, ricontrolla lo scaffale e rifai la rettifica.`;
const TIPI = ['carico', 'prelievo', 'rettifica'];

// Il numero scritto nella finestra «Quante rocche?», letto per il prodotto che si ha davanti.
export function leggiPerProdotto(tipo, prodotto, testo) {
  const rettifica = tipo === 'rettifica';
  return leggiRocche(testo, { minimo: rettifica ? 0 : 1, sku: prodotto.sku, fino: rettifica ? (prodotto.quantitaRocche ?? 0) : 0 });
}

// Tutto quello che si controlla prima di scrivere. Torna { errore } (la frase da mostrare) oppure { n, ora }.
//  · prodotto: la riga com'è adesso nella pagina (con le rocche di adesso)
//  · viste: solo per la rettifica, le rocche che l'operatore aveva davanti quando ha APERTO la finestra. Se da allora sono
//    cambiate (il palmare ha prelevato, un collega ha caricato) il numero che scrive non vale più: non si sa se ha contato
//    prima o dopo. Ci si ferma e glielo si dice. In quella finestra la rettifica non riparte più: si chiude e si rifà
//    (25ª passata del supervisore: se bastava un tasto per ripartire, il fermo spariva mentre lui finiva di scrivere il numero).
//    «viste» null vuol dire proprio questo: finestra ferma (vedi visteFerme qui sotto).
export function controllaRocche(tipo, prodotto, testo, viste) {
  if (!TIPI.includes(tipo)) return { errore: 'Operazione non valida.' };
  if (!prodotto || prodotto.eliminato) return { errore: NON_C_E };
  const ora = prodotto.quantitaRocche ?? 0;
  if (tipo === 'rettifica' && viste !== ora) return { errore: cambiate(ora) };
  const letto = leggiPerProdotto(tipo, prodotto, testo);
  if (letto.errore) return letto;
  if (tipo === 'prelievo' && letto.n > ora) return { errore: `Ce ne sono solo ${ora}: non puoi toglierne ${letto.n}.` };
  if (tipo === 'rettifica' && letto.n === ora) return { errore: 'Il conto è già questo: non c\'è niente da correggere.' };
  return { n: letto.n, ora };
}

// «viste» dopo che la pagina ha riletto le rocche. Se in una rettifica il conto non è più quello dell'apertura diventa null, e da null
// non si torna: la finestra resta ferma anche se poi le rocche tornano al numero di prima (26ª passata: il palmare preleva 5, lui
// riconta lo scaffale a finestra aperta, il palmare annulla la scansione; col numero di nuovo uguale la rettifica ripartiva e scriveva
// il conto fatto a metà).
export const visteFerme = (tipo, prodotto, viste) =>
  (tipo === 'rettifica' && prodotto && !prodotto.eliminato && (prodotto.quantitaRocche ?? 0) !== viste ? null : viste);

// Il nome del movimento di una finestra: si decide quando la finestra si apre e vale per tutti i suoi tentativi.
// Se una scrittura arriva all'archivio ma la risposta si perde, chi riprova non la scrive una seconda volta (vedi «gia» qui sotto).
export const chiaveMovimento = db => doc(collection(db, 'movimenti_pf')).id;

// Dalla finestra all'archivio: controlla e, se è tutto a posto, scrive.
// Torna { errore } (niente scritto), { prima, dopo } oppure { gia: true, registrato, ora } (era già stato scritto da un tentativo di prima).
//  · riprova: il tentativo di prima è finito senza risposta (rete caduta) e non si sa se è arrivato. Allora PRIMA si guarda se il suo
//    movimento c'è, e solo dopo si fanno i controlli: una rettifica arrivata cambia il conto, e senza questo la riprova la prendeva
//    per un cambiamento fatto da altri («Nel frattempo le rocche sono cambiate…», 26ª passata).
export async function registraRocche(db, tipo, prodotto, testo, viste, operatore, chiave, riprova = false) {
  if (riprova && chiave && prodotto) {
    const gia = await runTransaction(db, t => giaScritto(t, movimento(db, chiave), chiave, doc(db, 'prodotti_finiti', prodotto.id)));
    if (gia) return gia;
  }
  const c = controllaRocche(tipo, prodotto, testo, viste);
  if (c.errore) return c;
  return tipo === 'rettifica'
    ? rettificaRocche(db, prodotto.id, c.n, viste, operatore, chiave)
    : muoviRocche(db, prodotto.id, tipo === 'carico' ? 1 : -1, c.n, operatore, chiave);
}

// La riga sotto il campo della finestra, mentre si scrive e quando le rocche cambiano da un'altra parte.
//  · dubbio: il tentativo di prima è rimasto senza risposta. Finché non si sa se è arrivato non si promette un «prima → dopo».
export function anteprimaFinestra(tipo, prodotto, testo, viste, dubbio = false) {
  if (!prodotto || prodotto.eliminato) return 'Questo prodotto non c\'è più.';
  const ora = prodotto.quantitaRocche ?? 0;
  if (dubbio) return `Ora ${ora} rocche. Alla riprova controllo prima se il tentativo di prima era arrivato.`;
  if (tipo === 'rettifica' && viste !== ora) return cambiate(ora);
  const letto = leggiPerProdotto(tipo, prodotto, testo);
  return letto.n == null ? `Ora ${ora} rocche` : anteprimaRocche(tipo, ora, letto.n);
}

// La frase sotto il campo: il conto di prima e quello di dopo, prima di confermare.
export function anteprimaRocche(tipo, ora, n) {
  if (tipo === 'carico')   return `Ora ${ora} → diventano ${ora + n}`;
  if (tipo === 'prelievo') return n > ora ? `Ora ${ora}: non puoi toglierne ${n}` : `Ora ${ora} → restano ${ora - n}`;
  const diff = n - ora;
  if (diff === 0) return `Ora ${ora}: il conto è già giusto`;
  return `Ora ${ora} → diventano ${n} (${Math.abs(diff)} in ${diff > 0 ? 'più' : 'meno'})`;
}

async function leggiProdotto(t, ref) {
  const snap = await t.get(ref);
  if (!snap.exists()) throw new ErroreRocche(NON_C_E);
  const d = snap.data();
  if (d.eliminato) throw new ErroreRocche('Questo prodotto è stato archiviato: chiudi e ricarica la pagina.');
  return d;
}

// Il movimento col nome dato (o con un nome nuovo) e, se con quel nome c'è già, quello che aveva scritto.
// «registrato» è il movimento di allora, «ora» le rocche di ADESSO (null se il prodotto non c'è più): dopo quel movimento
// qualcun altro può aver caricato o prelevato.
const movimento = (db, chiave) => chiave ? doc(db, 'movimenti_pf', chiave) : doc(collection(db, 'movimenti_pf'));
async function giaScritto(t, refMov, chiave, refProdotto) {
  if (!chiave) return null;
  const snap = await t.get(refMov);
  if (!snap.exists()) return null;
  const m = snap.data(), p = await t.get(refProdotto), d = p.exists() ? p.data() : null;
  return { gia: true, registrato: { tipo: m.tipo, quantita: m.quantita, quantitaDopo: m.quantitaDopo, nota: m.nota ?? '' },
           ora: d && !d.eliminato ? (d.quantitaRocche ?? 0) : null };
}

// La frase per chi ha riprovato e il suo movimento c'era già. Dice che cosa era stato registrato, quante rocche ci sono adesso e,
// se alla riprova ha scritto un numero diverso, che quel numero NON è stato registrato.
export function fraseGia(gia, testo) {
  const m = gia.registrato, rettifica = m.tipo === 'rettifica';
  const cosa = rettifica ? `La rettifica ${m.nota || `a ${m.quantitaDopo}`} era già stata registrata`
    : `Il ${m.tipo} di ${m.quantita} rocche era già stato registrato`;
  const adesso = gia.ora == null ? 'Il prodotto adesso non c\'è più.' : `Adesso le rocche sono ${gia.ora}.`;
  const t = String(testo ?? '').trim(), valeva = rettifica ? m.quantitaDopo : m.quantita;
  const altro = /^\d+$/.test(t) && Number(t) !== valeva
    ? ` Il ${Number(t)} che hai scritto adesso NON è stato registrato: se serve, rifai l'operazione.` : '';
  return `${cosa} al primo tentativo. ${adesso}${altro}`;
}

// Carico (verso +1) o prelievo (verso −1) di «quante» rocche: un solo movimento con quella quantità.
// «chiave» (facoltativa) è il nome del movimento: se c'è già, non si scrive niente.
export async function muoviRocche(db, idProdotto, verso, quante, operatore, chiave) {
  if (!Number.isInteger(quante) || quante < 1 || quante >= ROCCHE_IMPOSSIBILI) throw new ErroreRocche('Numero di rocche non valido.');
  const ref = doc(db, 'prodotti_finiti', idProdotto), refMov = movimento(db, chiave);
  // quello che questa chiamata ha scritto. Se la risposta si perde Firestore rifà da solo la transazione: il movimento che trova
  // è il suo, e si risponde come per una scrittura normale (non «era già stato registrato»: lui ha premuto una volta sola).
  let fatto = null;
  return runTransaction(db, async t => {
    const gia = await giaScritto(t, refMov, chiave, ref);
    if (gia) return fatto ?? gia;
    const d = await leggiProdotto(t, ref);
    const prima = d.quantitaRocche ?? 0;
    if (verso < 0 && quante > prima) throw new ErroreRocche(`Ce ne sono solo ${prima}: non puoi toglierne ${quante}.`);
    const dopo = prima + (verso > 0 ? quante : -quante);
    t.update(ref, { quantitaRocche: dopo });
    t.set(refMov, {
      idProdotto,
      nomeProdotto: nomeMovimento(d),
      tipo:         verso > 0 ? 'carico' : 'prelievo',
      quantita:     quante,
      quantitaDopo: dopo,
      operatore,
      timestamp:    serverTimestamp()
    });
    return (fatto = { prima, dopo });
  });
}

// Rettifica: il conto era sbagliato e si scrive quello vero. Nello storico restano il prima e il dopo.
// «viste» sono le rocche che l'operatore aveva davanti quando ha scritto il numero: se nel frattempo sono cambiate
// (un prelievo dal palmare) non si scrive niente e glielo si dice.
export async function rettificaRocche(db, idProdotto, vere, viste, operatore, chiave) {
  if (!Number.isInteger(vere) || vere < 0) throw new ErroreRocche('Numero di rocche non valido.');
  const ref = doc(db, 'prodotti_finiti', idProdotto), refMov = movimento(db, chiave);
  let fatto = null;   // come in muoviRocche
  return runTransaction(db, async t => {
    const gia = await giaScritto(t, refMov, chiave, ref);
    if (gia) return fatto ?? gia;
    const d = await leggiProdotto(t, ref);
    const prima = d.quantitaRocche ?? 0;
    if (prima !== viste) throw new ErroreRocche(cambiate(prima));
    if (vere === prima) return { prima, dopo: prima, niente: true };
    t.update(ref, { quantitaRocche: vere });
    t.set(refMov, {
      idProdotto,
      nomeProdotto: nomeMovimento(d),
      tipo:         'rettifica',
      quantita:     vere - prima,
      quantitaDopo: vere,
      nota:         `da ${prima} a ${vere}`,
      operatore,
      timestamp:    serverTimestamp()
    });
    return (fatto = { prima, dopo: vere });
  });
}

// Prodotto nuovo o partita nuova: se nasce con delle rocche, nasce insieme al suo «Carico» (prima nascevano senza traccia).
export async function creaProdottoFinito(db, dati, operatore, nota) {
  const quante = dati.quantitaRocche ?? 0;
  if (!Number.isInteger(quante) || quante < 0 || quante >= ROCCHE_IMPOSSIBILI) throw new ErroreRocche('Numero di rocche non valido.');
  const ref = doc(collection(db, 'prodotti_finiti'));
  const batch = writeBatch(db);
  batch.set(ref, { ...dati, eliminato: false, maiConsegnata: true, createdAt: serverTimestamp() });
  if (quante > 0) {
    batch.set(doc(collection(db, 'movimenti_pf')), {
      idProdotto:   ref.id,
      nomeProdotto: nomeMovimento(dati),
      tipo:         'carico',
      quantita:     quante,
      quantitaDopo: quante,
      nota,
      operatore,
      timestamp:    serverTimestamp()
    });
  }
  await batch.commit();
  return ref.id;
}
