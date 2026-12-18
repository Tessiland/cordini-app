// ─── Assistente · il collegamento all'AI ──────────────────────────
// L'AI entra solo dove il programma da solo non arriva: una frase che non
// ha capito, un nome che non riconosce, una domanda a cui non sa rispondere.
// Qui c'è:
//  1) cosa le si manda: la fotografia del magazzino (fotografia.js), senza
//     i nomi di chi ha fatto i movimenti, e la frase;
//  2) come si legge quello che risponde. Niente di ciò che dice è creduto
//     sulla parola: una proposta di operazione torna ai controlli
//     (controlli.js) come ogni altra proposta «da fuori»; di una risposta la
//     frase si dice solo se i suoi numeri sono quelli del magazzino, e sotto
//     vanno le schede coi numeri veri, presi dal programma.
// Qualunque cosa non torni (rete, tempo, forma sbagliata, sigla inventata)
// diventa { tipo: 'niente' }: il dialogo allora fa quello che faceva senza AI.
// L'AI non scrive mai niente: da qui non parte nessuna registrazione.

import { fotografia, scheda } from './fotografia.js';
import { norm, numero } from './testi.js';

export const ATTESA_AI = 12000;                    // oltre questo tempo non si aspetta più: si fa come senza AI
export const FRASE_MASSIMA = 300;                  // lo stesso limite del server
const OPERAZIONI = new Set(['carico_rocche', 'prelievo_rocche', 'prelievo_filato', 'carico_filato', 'arrivo', 'ordine_filato', 'etichette']);
const MASSIMO = { righe: 40, filati: 8, schede: 8, risposta: 400 };
const niente = motivo => ({ tipo: 'niente', motivo });

// ── La fotografia per l'AI: quella del programma, senza l'ultima colonna dei movimenti (chi li ha fatti) e senza gli ordini di
//    produzione, che questa schermata non legge (resterebbe scritto «nessuno» anche quando ci sono).
export function quadroPerAI(stato, adesso = Date.now()) {
  const f = fotografia(stato, adesso), righe = [];
  let movimenti = false, produzione = false;
  for (const l of f.testo.split('\n')) {
    if (l.startsWith('ORDINI DI PRODUZIONE')) { produzione = true; continue; }
    if (produzione) { if (!l.trim()) produzione = false; continue; }           // via tutta la sezione, con la riga vuota che la chiude
    if (l.startsWith('MOVIMENTI DEGLI ULTIMI')) { movimenti = true; righe.push(l); continue; }
    if (movimenti && !l.trim()) movimenti = false;
    righe.push(movimenti && l.includes(' | ') ? l.slice(0, l.lastIndexOf(' | ')) : l);
  }
  return { testo: righe.join('\n'), daSigla: f.daSigla };
}

// ── La frase dell'AI si dice solo se non può essere presa per un numero del magazzino o per un «fatto»:
//  · niente numeri, né in cifre né a parole: i numeri li dice il programma, leggendo le schede (prima i numeri si confrontavano con
//    quelli delle righe citate, ma una partita, uno scaffale, un codice o l'ora passavano per quantità);
//  · niente frasi che dicono di aver fatto qualcosa («ho registrato», «fatto», «caricato»): l'AI non registra niente, e detto dalla
//    schermata sembrerebbe vero.
const NON_NUMERI = new Set(['uno']);                                          // «uno» è quasi sempre un articolo o un pronome
// (anche le quantità dette senza numero: «un paio», «una dozzina», «mezza scatola», «il doppio»)
const QUANTITA_A_PAROLE = /\b(paio|coppia|dozzin[ae]|decin[ae]|ventin[ae]|trentin[ae]|quarantin[ae]|cinquantin[ae]|centinai[oa]|migliai[oa]|mezz[oaie]|meta|doppi[oa]|tripl[oa]|terzo|quarto|zero|poc[oaieh]+|parecch[a-z]*|esaurit[a-z]*|ce n e (piu )?nessun[oa]?|nessun[oa]? (rocc[a-z]*|box|chil[oi]))\b/;
const haNumeri = testo => /\d/.test(testo) || QUANTITA_A_PAROLE.test(norm(testo)) || norm(testo).split(' ').some(x => !NON_NUMERI.has(x) && numero(x) !== null);
const DICE_FATTO = /\b(fatto|fatta|registrat[oaie]|segnat[oaie]|salvat[oaie]|annullat[oaie]|stampat[oaie]|aggiunt[oaie]|tolt[oaie]|eseguit[oaie]|completat[oaie]|effettuat[oaie]|aggiornat[oaie]|inserit[oaie]|confermat[oaie]|sistemat[oaie]|entrat[oaie]|a posto|buon fine|ok|okay)\b|\b(ho|abbiamo|e stato|e stata|sono stat[ie]) (gia |appena |ora |adesso )?(caricat|prelevat|pres[oaie]\b|ordinat|mess[oaie]\b|scritt)/;
// Anche i participi da soli («rocche caricate», «prelievo effettuato») suonano come un «fatto». Detti di LUI invece vanno bene («ieri hai
// caricato il beige»): quelli si tolgono prima di guardare.
// (solo «hai / avete», e mai con «registrato», «segnato», «fatto»: «il programma ha registrato il carico», «hai registrato…» sono
// proprio le frasi che non si devono dire)
const DI_LUI = /\b(hai|avete) (gia |appena |poi )?(caricat|prelevat|pres|ordinat|mess)[oaie]\b/g;
const PARTICIPI = /\b(caricat[oaie]|prelevat[oaie]|ordinat[oaie]|scaricat[oaie])\b/;
const diceFatto = frase => { const t = norm(frase).replace(DI_LUI, ' '); return DICE_FATTO.test(t) || PARTICIPI.test(t); };
// LA NOTA SCRITTA (dal 05/12, Giovanni: «mostrare sempre scritta la nota dell'AI»). Non si legge mai a voce e sta sotto «Non ho
// registrato niente: è solo una risposta». Per questo il filtro è più largo di quello qui sopra: non passano i numeri (li dà solo il
// programma) e le frasi in cui l'AI dice che LEI, o il programma, ha fatto qualcosa. «Il prodotto segnato senza ricetta», «non risulta
// nessun carico registrato» passano: parlano del magazzino, non di una cosa appena fatta.
const HA_FATTO_LEI = /\b(ho|abbiamo) (gia |appena |ora |adesso )?(registrat|caricat|prelevat|pres[oaie]\b|ordinat|mess[oaie]\b|scritt|fatt|segnat|salvat|annullat|stampat|aggiunt|tolt|sistemat|inserit|aggiornat)|\b(e stat[oa]|sono stat[ie]) (gia |appena |ora |adesso )?(registrat|caricat|prelevat|ordinat|salvat|annullat|stampat|aggiunt|inserit|aggiornat|sistemat|segnat|fatt)|\bbuon fine\b|\boperazione (completat|eseguit|riuscit|effettuat)[oaie]\b|\bentrat[oaie] in magazzino\b|^(ok|okay|fatto|fatta|sistemat[oaie]|registrat[oaie]|caricat[oaie]|perfetto)\b/;
// (dal giro dopo la sedicesima passata: la nota è severa QUANTO il filtro della frase, guardata una frase per volta. Di una frase che
//  suona come un «fatto» si salva solo quella in cui il participio è negato da vicino («non è segnato chi…», «non risulta nessun carico
//  registrato») o è seguito da «senza» («il prodotto segnato senza ricetta»): parlano del magazzino. Le frasi che non passano si tolgono,
//  le altre restano.)
// (dalla diciassettesima passata: la negazione deve stare nello STESSO pezzo di frase del participio, cioè senza una virgola o i due
//  punti in mezzo, ed entro tre parole: «Non preoccuparti, il carico è registrato» non passa. Se il PRIMO participio del pezzo è negato
//  così, il pezzo è una frase negativa e passa tutto («non è segnato chi ha fatto i prelievi»). «senza» salva solo davanti a una cosa del
//  magazzino: «segnato senza ricetta», non «registrato senza problemi».)
const DOVE = new Set(['catalogo', 'prodotto_finito', 'produzione', 'alert', 'bacheca', 'fornitori', 'correzione', 'altro']);
const NEGATO = /\b(non|mai|nessun[oa]?|niente|nulla)\b(?: [a-z]+){0,3}$/;
const SENZA_COSA = /^senza (la |il |lo |l |una |un )?(ricetta|partita|scaffale|codice|descrizione|colore|ubicazione|soglia|fornitore|filato|data)\b/;
const pezzoSicuro = pezzo => {
  const t = norm(pezzo).replace(DI_LUI, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return true;
  const trovati = [];
  for (const re of [DICE_FATTO, PARTICIPI]) { const g = new RegExp(re.source, 'g'); for (let m; (m = g.exec(t));) { trovati.push(m); if (m[0] === '') g.lastIndex++; } }
  if (!trovati.length) return true;
  trovati.sort((a, b) => a.index - b.index);
  const primo = trovati[0];
  // («nessun problema col carico registrato», «non manca nulla nel carico registrato»: lì la negazione nega un'altra cosa)
  const prima = t.slice(0, primo.index).trim();
  if (NEGATO.test(prima) && !/\b(nessun[oa]?|niente|nulla|non) (c e |ci sono |e |ho |hai |abbiamo )?(alcun |nessun |un |una )?(problem[ai]|error[ei]|paura|dubbi[oa]?|bisogno|preoccup[a-z]*|difficolta)\b|\bmanca(no)?\b/.test(prima)) return true;   // il pezzo è una frase negativa
  // («carico registrato senza la ricetta» dice che un'operazione è stata fatta: «senza» salva lo stato di un prodotto, non un'operazione)
  if (/\b(carico|carichi|prelievo|prelievi|ordine|ordini|operazion[ei]|moviment[oi]|arrivo|arrivi|stampa|rettific[a-z]+)\b/.test(t.slice(0, trovati[trovati.length - 1].index))) return false;
  return trovati.every(m => SENZA_COSA.test(t.slice(m.index + m[0].length).trim()));
};
const fraseSicura = s => {
  if (!norm(s)) return false;
  if (haNumeri(s) || HA_FATTO_LEI.test(norm(s))) return false;
  return String(s).split(/[,;:]|\s+(?:e|ed|ma|pero|però|mentre|invece|anzi)\s+/i).every(pezzoSicuro);
};
const notaScritta = frase => {
  const pezzi = String(frase).split(/(?<=[.!?;])\s+/).map(s => s.trim()).filter(Boolean);
  return pezzi.filter(fraseSicura).join(' ');
};

// Le prime tre cose citate, lette dal programma. Per le rocche si legge il TOTALE del prodotto (tutte le sue righe), non la riga
// citata: l'AI può citare uno scaffale solo, e «60 rocche» detto del prodotto sarebbe falso quando in tutto sono 210.
function leggiSchede(sigle, quadro, stato, adesso) {
  const letti = new Map();
  for (const s of sigle) {
    if (letti.size >= 3) break;
    const x = quadro.daSigla.get(s);
    if (x.tipo === 'pf') {
      const p = (stato.prodottiFiniti ?? []).find(r => r.id === x.id && !r.eliminato);
      if (!p) continue;
      const righe = stato.prodottiFiniti.filter(r => !r.eliminato && r.nome === p.nome && r.colore === p.colore), totale = righe.reduce((n, r) => n + (r.quantitaRocche ?? 0), 0);
      const dove = new Set(righe.filter(r => (r.quantitaRocche ?? 0) > 0).map(r => r.ubicazione || '—')).size;
      letti.set(`pf ${p.nome}||${p.colore}`, `${scheda('pf', p.id, stato, adesso).titolo}: ${totale === 1 ? '1 rocca' : `${totale} rocche`}${dove > 1 ? ` in ${dove} scaffali` : ''}.`);
    } else {
      const e = scheda(x.tipo, x.id, stato, adesso);
      if (e) letti.set(`${x.tipo} ${x.id}`, `${e.titolo}: ${e.numero} ${e.unita}.`);
    }
  }
  return [...letti.values()].join(' ');
}

// ── Le domande «di cosa abbiamo di più» (o di meno): le schede le mette in ordine il programma, coi numeri del magazzino.
//    L'AI sceglie quali cose citare, ma oltre la terza le metteva in un ordine suo (prova vera del 07/12: 9, 11, 10, 9, 7 box).
//    Il programma mette in ordine quello che l'AI ha citato: non aggiunge e non toglie niente.
//    L'ordine del programma è quello della GIACENZA (box e rocche che ci sono), quindi vale solo per le domande sulla giacenza.
//    Si riconoscono solo queste forme INTERE, in fondo alla frase (24ª e 25ª passata del supervisore: un elenco di parole vietate
//    non basta mai, «cosa abbiamo tolto di più», «di cosa c'è bisogno di più», «più box da ricevere» chiedono un'altra misura):
//      · il verbo di quello che c'è, subito seguito da «di più» / «di meno»:      «di cosa abbiamo di più», «che filato c'è di meno»
//      · il verbo di quello che c'è, o «con», seguito da «più» / «meno» e una cosa che si conta:
//                                                                                 «di quale filato abbiamo più box», «il colore con più rocche»
//      · lo stesso con «maggior / minor numero (o quantità)»:                     «il filato che abbiamo in maggior quantità»
//      · «la giacenza più alta», «la scorta più bassa»
//    Dopo può esserci solo una coda che non cambia la domanda («in magazzino», «al momento», «in totale», «per favore»).
//    La forma in fondo non basta (26ª passata): conta anche DI CHE COSA parla la frase. «Qual è il prelievo con più rocche»,
//    «la partita con più rocche», «il fornitore con più filati» finiscono allo stesso modo ma chiedono un'altra misura. Quindi:
//      · prima della forma ci possono essere solo le parole di DI_CHE_PARLA (prodotti, filati, colori e le parole di servizio)
//        e i nomi veri del magazzino («del Thai Sublime quale colore abbiamo di più»), tolte le formule di cortesia dell'inizio
//        («dimmi», «volevo sapere»);
//      · in tutta la frase c'è un solo «più» / «meno» / «maggiore» / «minore»: con due è un'altra domanda, o sono due domande.
//    Mai con una negazione («non abbiamo più box» non chiede una classifica). In ogni altro caso resta l'ordine dell'AI.
const COSE_CONTATE = '(?:box|rocche|rocca|cartoni|cartone|scatole|scatoloni|chili|kg|pezzi|filato|filati|filo|cordino|cordini|scorta|scorte|giacenza|merce|materiale|roba)';
const C_E = '(?:ce ne sono|ce n e|ci sono rimast[oaie]|ci e rimast[oaie]|sono rimast[oaie]|e rimast[oaie]|ci sono|ci rimane|ci rimangono|ci resta|ci restano|rimane|rimangono|resta|restano|abbiamo|avete|hanno|ho|ha|c e|ce)';
const CODA = '(?: (?:in magazzino|a magazzino|nel magazzino|in giacenza|sugli scaffali|disponibil[ei]|adesso|ora|oggi|al momento|in questo momento|attualmente|in assoluto|in totale|in tutto|di tutti|di tutte|per favore|per piacere|grazie mille|grazie|ok|scusa))*$';
const diPiu = m => m[1];
const maggiore = m => (m[1] === 'maggior' ? 'piu' : 'meno');
const FORME_CLASSIFICA = [
  [new RegExp(`\\b${C_E} di (piu|meno)${CODA}`), diPiu],
  // «a più rocche»: così arriva dal microfono «ha più rocche»
  [new RegExp(`\\b(?:${C_E}|con|col|a) (piu|meno) ${COSE_CONTATE}${CODA}`), diPiu],
  [new RegExp(`\\b(?:${C_E}|con|col) (?:il |la |in |una )?(maggior|minor)e? (?:numero|quantita)(?: di ${COSE_CONTATE})?${CODA}`), maggiore],
  [new RegExp(`\\b(?:${C_E}|con|col) (?:il |la |in |una )?(?:numero|quantita) (maggior|minor)e(?: di ${COSE_CONTATE})?${CODA}`), maggiore],
  [new RegExp(`\\b(?:${C_E}|con|col) (?:il |la )?(?:giacenza|scorta|quantita|numero) piu (alt[ao]|grande|bass[ao]|piccol[ao])(?: di ${COSE_CONTATE})?${CODA}`), m => (/^(?:alt|grande)/.test(m[1]) ? 'piu' : 'meno')],
];
const NEGATA = /\b(?:non|nessun[oa]?|niente|mai|senza)\b/;
const SEGNI = /\b(?:piu|meno|maggior[ei]?|minor[ei]?)\b/g;
// formule dell'inizio che non cambiano la domanda
const CORTESIA = /^(?:(?:ciao|buongiorno|buonasera|senti|ascolta|aspetta|scusa|scusami|allora|ok|va bene|ecco|dimmi|mi dici|mi sai dire|sai dirmi|puoi dirmi|mi puoi dire|mostrami|elencami|fammi vedere|fammi sapere|mi serve sapere|volevo sapere|vorrei sapere|ti volevo chiedere|volevo chiederti|per favore|per piacere|in ordine|un attimo|una domanda) )+/;
// le parole che possono stare prima della forma: i prodotti, i filati, i colori e le parole di servizio. Una parola fuori da qui
// (prelievo, carico, partita, scaffale, fornitore, ordine, vendiamo, quando…) vuol dire che la domanda parla d'altro.
const DI_CHE_PARLA = new Set(('di del dello dei della delle degli cosa cos che quale quali qual e il lo la i gli le l un una cui ne ci ce in a nel'
  + ' magazzino prodotto prodotti finito finiti filato filati filo colore colori cordino cordini rocca rocche box cartone cartoni articolo articoli'
  + ' materiale roba merce tipo tipi tra fra tutto tutti tutte adesso ora oggi noi qui sono').split(' '));
// I nomi veri del magazzino, parola per parola: nome e colore dei prodotti finiti, nome dei filati.
export function nomiDelMagazzino(stato) {
  const testi = [...(stato?.prodottiFiniti ?? []).filter(p => !p.eliminato).flatMap(p => [p.nome, p.colore]), ...(stato?.prodotti ?? []).map(m => m.nome)];
  return new Set(testi.flatMap(x => norm(String(x ?? '')).split(' ')).filter(x => x.length > 1 && !/^\d+$/.test(x)));
}
// 'piu' = dalla più grande alla più piccola, 'meno' = il contrario, '' = la domanda non chiede una classifica della giacenza (o non è chiaro)
// nomi: le parole dei nomi del magazzino (nomiDelMagazzino), che possono stare prima della forma
export function versoClassifica(domanda, nomi = new Set()) {
  const t = norm(domanda).replace(CORTESIA, '');
  if (!t || NEGATA.test(t) || (t.match(SEGNI) ?? []).length !== 1) return '';
  for (const [forma, verso] of FORME_CLASSIFICA) {
    const m = t.match(forma);
    if (m && t.slice(0, m.index).split(' ').filter(Boolean).every(p => DI_CHE_PARLA.has(p) || nomi.has(p))) return verso(m);
  }
  return '';
}
// Mette in ordine le sigle citate. Solo se sono tutte dello stesso tipo (tutte rocche o tutto filato) e si trovano tutte nel
// magazzino; altrimenti le lascia come sono. Per le rocche conta il TOTALE del prodotto (lo stesso numero che si legge a voce) e
// le righe dello stesso prodotto restano vicine.
function inClassifica(sigle, verso, quadro, stato) {
  if (!verso || sigle.length < 2) return sigle;
  const tipo = quadro.daSigla.get(sigle[0]).tipo;
  if (tipo !== 'pf' && tipo !== 'mp') return sigle;
  const voci = [], primo = new Map();
  for (const [i, s] of sigle.entries()) {
    const x = quadro.daSigla.get(s);
    if (x.tipo !== tipo) return sigle;
    if (tipo === 'mp') {
      const m = (stato.prodotti ?? []).find(r => r.id === x.id);
      if (!m) return sigle;
      voci.push({ s, i, totale: Number(m.quantitaDisponibile ?? 0), gruppo: i, riga: 0 });
    } else {
      const p = (stato.prodottiFiniti ?? []).find(r => r.id === x.id && !r.eliminato);
      if (!p) return sigle;
      const chiave = `${p.nome}||${p.colore}`;
      if (!primo.has(chiave)) primo.set(chiave, i);
      const totale = stato.prodottiFiniti.filter(r => !r.eliminato && r.nome === p.nome && r.colore === p.colore).reduce((n, r) => n + Number(r.quantitaRocche ?? 0), 0);
      voci.push({ s, i, totale, gruppo: primo.get(chiave), riga: Number(p.quantitaRocche ?? 0) });
    }
  }
  if (voci.some(v => !Number.isFinite(v.totale) || !Number.isFinite(v.riga))) return sigle;
  const segno = verso === 'piu' ? -1 : 1;
  return voci.sort((a, b) => segno * (a.totale - b.totale) || a.gruppo - b.gruppo || segno * (a.riga - b.riga) || a.i - b.i).map(v => v.s);
}

/**
 * Dalla risposta del server a qualcosa che il dialogo può usare.
 *  { tipo:'operazione', proposta:{ op, candidatiPF, candidatiMP, quantita } }   → va passata a daFuori() e ai controlli
 *  { tipo:'risposta', frase, lettura, elenco, taciuta, dire }   → frase: la frase dell'AI, se passa i controlli (altrimenti ''); lettura:
 *     le prime cose citate lette dal programma; taciuta: la frase dell'AI è stata scartata. (dire = frase + lettura: non lo usa più
 *     nessuno per la voce, la conversazione dice solo testo del programma.)
 *  { tipo:'niente', motivo }
 * domanda: la frase di chi ha chiesto; serve solo a mettere in ordine le schede quando chiede «di cosa abbiamo di più» (o di meno).
 */
export function leggiEsito(esito, quadro, stato, adesso = Date.now(), domanda = '') {
  if (!esito || typeof esito !== 'object') return niente('forma');
  const lista = v => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string'))] : []);
  const cosa = s => quadro.daSigla.get(s) ?? null;

  if (esito.tipo === 'operazione') {
    if (!OPERAZIONI.has(esito.operazione)) return niente('operazione');
    const diTipo = (sigle, tipo, quante) => lista(sigle).map(cosa).filter(x => x?.tipo === tipo).map(x => x.id).slice(0, quante);
    return { tipo: 'operazione', proposta: {
      op: esito.operazione,
      candidatiPF: diTipo(esito.righe, 'pf', MASSIMO.righe),
      candidatiMP: diTipo(esito.filati, 'mp', MASSIMO.filati),
      quantita: Number.isInteger(esito.quantita) && esito.quantita > 0 ? esito.quantita : null,
    } };
  }

  // una cosa che questa schermata non fa: dell'AI si prende solo la parte del programma, da un elenco chiuso (la frase la scrive dialogo.js)
  if (esito.tipo === 'altrove') return DOVE.has(esito.dove) ? { tipo: 'altrove', dove: esito.dove } : niente('non_capito');

  if (esito.tipo === 'risposta') {
    const frase = typeof esito.risposta === 'string' ? esito.risposta.replace(/[*_#`<>|«»“”"]/g, '').replace(/\s+/g, ' ').trim() : '';
    if (!frase || frase.length > MASSIMO.risposta) return niente('risposta');
    const sigle = inClassifica(lista(esito.schede).filter(cosa).slice(0, MASSIMO.schede), versoClassifica(domanda, nomiDelMagazzino(stato)), quadro, stato);
    const elenco = sigle.map(s => scheda(cosa(s).tipo, cosa(s).id, stato, adesso)).filter(Boolean);
    const siPuoDire = !haNumeri(frase) && !diceFatto(frase);
    const nota = notaScritta(frase);
    if (!siPuoDire && !nota && !elenco.length) return niente(haNumeri(frase) ? 'numeri' : 'fatto');
    // i numeri li legge il programma dalle schede (le prime tre): sono quelli del magazzino
    const lettura = leggiSchede(sigle, quadro, stato, adesso);
    const dire = [siPuoDire ? frase : 'Ecco cosa c\'è nel programma.', lettura].filter(Boolean).join(' ');
    return { tipo: 'risposta', dire, frase: siPuoDire ? frase : '', nota, lettura, elenco, taciuta: !siPuoDire };
  }

  return niente(esito.tipo === 'non_capito' ? 'non_capito' : 'forma');
}

/**
 * Il collegamento vero. token(): il token dell'accesso di chi è entrato; manda: la fetch del browser (le prove ne passano una finta).
 * Ritorna chiedi(frase, stato, adesso) → uno dei tre esiti di leggiEsito. Non lancia mai.
 */
export function creaAI({ token, manda = (u, o) => fetch(u, o), url = '/api/assistente', attesa = ATTESA_AI }) {
  // Se il pezzo sul server non c'è (404) o è senza chiave (503) non serve riprovare a ogni frase: per questa pagina l'AI resta spenta.
  let spenta = false;
  return async function chiedi(frase, stato, adesso = Date.now()) {
    const testo = String(frase ?? '').trim();
    if (spenta) return niente('spenta');
    if (!testo) return niente('vuota');
    if (testo.length > FRASE_MASSIMA) return niente('lunga');
    // Il tempo massimo copre tutto il giro: il token (che a pagina aperta da ore va rinnovato, e passa dalla rete), la chiamata e la
    // lettura della risposta. Scaduto quello, si fa come senza AI, qualunque cosa stia ancora aspettando.
    const ferma = new AbortController();
    let timer;
    const tempo = new Promise(fatto => { timer = setTimeout(() => { ferma.abort(); fatto(niente('tempo')); }, attesa); });
    const giro = (async () => {
      const quadro = quadroPerAI(stato, adesso);
      const gettone = await token();
      if (ferma.signal.aborted) return niente('tempo');
      const r = await manda(url, {
        method: 'POST', signal: ferma.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${gettone}` },
        body: JSON.stringify({ frase: testo, quadro: quadro.testo }),
      });
      if (r.status === 404 || r.status === 503) spenta = true;
      if (!r.ok) return niente(`server ${r.status}`);
      const j = await r.json();
      return j?.ok === true ? leggiEsito(j.esito, quadro, stato, adesso, testo) : niente('server');
    })().catch(() => niente(ferma.signal.aborted ? 'tempo' : 'rete'));
    try { return await Promise.race([giro, tempo]); } finally { clearTimeout(timer); }
  };
}
