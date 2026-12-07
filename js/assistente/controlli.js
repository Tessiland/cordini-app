// ─── Assistente · controlli ───────────────────────────────────────
// Qui passa OGNI proposta prima di arrivare al cartello di conferma, da
// qualunque parte venga (l'AI, le regole semplici, i pulsanti).
// Regola: l'AI propone, questo codice controlla sui dati veri. Se manca
// qualcosa o c'è un dubbio si chiede, non si sceglie. Niente scritture qui.
//
// Una proposta ha due parti:
//  · il «detto»: quello che arriva dall'AI o dalle regole (prodotti candidati,
//    quantità, partita, scaffale). NON è creduto sulla parola: i candidati
//    contano solo quando la frase, letta dal programma (testi.js, nomi.js),
//    non nomina niente che conosco, e allora vanno confermati; numeri, partite,
//    scaffali e date valgono solo se tornano con la lettura del programma.
//    Senza frase il «detto» non vale niente.
//  · lo «scelto» (campo _scelto): quello che Alessandro ha indicato con un
//    pulsante o con una risposta diretta. Lo scrive solo questo programma;
//    daFuori() lo toglie da tutto ciò che arriva dall'AI.

import { norm, chiavePartita, cifrePartita, scriviPartita, scaffale as scriviScaffale, leggiFrase, operazioneDetta, oraBreve, caricoComeVerbo } from './testi.js';
import { prodottiDetti, filatiDetti, nomeIncerto } from './nomi.js';

export const LIMITI = {
  roccheSolito: 300,        // oltre: «sei sicuro?» (la riga più piena dell'archivio ne ha meno di 400)
  roccheImpossibile: 2000,  // da qui: rifiuto (di solito è un codice a barre finito nel numero)
  boxSolito: 10,
  boxImpossibile: 200,
  etichetteSolito: 300,
  etichetteImpossibile: 1000,
  ordineBoxSolito: 30,
  ordineBoxImpossibile: 500,
  ordineKgSolito: 500,
  ordineKgImpossibile: 5000,
};

// ── Nomi da mostrare e da dire
const maiuscole = s => String(s ?? '').toLowerCase().replace(/(^|[\s(\-'])([a-zà-ù])/g, (m, a, b) => a + b.toUpperCase());
export const nomePF = pf => `${pf.nome ?? ''} ${pf.colore ?? ''}`.trim();
export const nomeMP = mp => `${maiuscole(mp.nome)} (${mp.idFornitore ?? '—'})`;
export const partitaDetta = p => scriviPartita(p).replace(/^P\.ta /, '') || 'senza numero';
export const scaffaleDetto = u => String(u ?? '').replace(/-/g, ' ').replace(/^([A-Z])([A-Z]) /, '$1 $2 ');   // "AB-3" → "A B 3"

const attivi = stato => stato.prodottiFiniti.filter(p => !p.eliminato);
const unici = arr => [...new Set(arr)];
const intero = n => Number.isInteger(n) && n > 0;
const fratelli = (riga, stato) => attivi(stato).filter(x => x.nome === riga.nome && x.colore === riga.colore);
const postoDi = r => scriviScaffale(r.ubicazione);
const elencoPosti = righe => righe.map(r => r.ubicazione || 'nessuno scaffale').join(' e ');
const senzaZeri = c => String(c ?? '').replace(/^0+(?=\d)/, '');
const lettura = p => (p.frase ? leggiFrase(p.frase) : null);

// Ripulisce una proposta che arriva da fuori (AI o regole): restano solo i campi «detti»
export function daFuori(p, frase) {
  if (!p || typeof p !== 'object') return null;
  const lista = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 400) : []);
  const pf = lista(p.candidatiPF), mp = lista(p.candidatiMP);
  if (typeof p.idPF === 'string') pf.push(p.idPF);         // un id dato dall'AI vale come candidato, non come scelta
  if (typeof p.idMP === 'string') mp.push(p.idMP);
  return {
    op: String(p.op ?? ''), frase: String(frase ?? ''),        // la frase la dà chi chiama, mai l'AI
    candidatiPF: pf, candidatiMP: mp,
    quantita: typeof p.quantita === 'number' ? p.quantita : null,
    partita: p.partita != null && p.partita !== '' ? String(p.partita) : null,
    scaffale: p.scaffale != null && p.scaffale !== '' ? String(p.scaffale) : null,
    altroScaffale: p.altroScaffale === true, partitaNuova: p.partitaNuova === true,
    data: typeof p.data === 'string' ? p.data : null,
    idOrdine: typeof p.idOrdine === 'string' ? p.idOrdine : null,
  };
}
// Aggiunge una scelta fatta da Alessandro (pulsante, tastierino, risposta diretta).
// Vale l'ultima: una riga scelta (idPF) cancella partita e scaffale scelti prima, e viceversa.
export function conScelta(p, campi) {
  const S = { ...(p._scelto ?? {}), ...campi };
  if ('quantita' in campi && !('sicuro' in campi) && (p._scelto ?? {}).quantita !== campi.quantita) delete S.sicuro;   // «sono sicuro» valeva per il numero di prima
  const riga = campi.idPF != null;
  const posto = campi.partita != null || campi.scaffale != null || campi.partitaNuova === true || campi.altroScaffale === true;
  if (riga && !posto) for (const k of ['partita', 'scaffale', 'partitaNuova', 'altroScaffale', 'nuovaPartitaOk', 'nuovoPostoOk']) delete S[k];
  else if (posto && !riga) delete S.idPF;
  return { ...p, _scelto: S };
}

// ── Il «detto» vale solo se torna con la frase letta dal programma. Senza frase non vale.
// La quantità: nella frase deve essercene UNA sola (due numeri → si chiede). «spiegati» sono i numeri
// che hanno già un altro senso (la partita detta senza la parola «partita», il codice del filato).
function quantitaDi(p, spiegati = [], ammesse = null) {
  const S = p._scelto ?? {};
  if (S.quantita != null) return S.quantita;
  const L = lettura(p);
  if (!L) return null;
  const q = L.numeri.filter(n => n.ruolo === 'quantita');
  if (q.some(n => n.valore === null)) return null;                            // un numero che non ho capito: lo chiedo
  if (ammesse && q.some(n => n.unita && !ammesse.includes(n.unita))) return null;   // «tre scatole» non sono tre rocche: lo chiedo
  const conUnita = unici(q.filter(n => n.conUnita).map(n => n.valore));
  const liberi = q.filter(n => !n.conUnita && !conUnita.includes(n.valore)).map(n => n.valore);   // «trenta, trenta rocche»: è lo stesso numero
  for (const x of spiegati) { const i = liberi.indexOf(x); if (i >= 0 && (conUnita.length || liberi.length > 1)) liberi.splice(i, 1); }
  const altri = unici(liberi);
  let detta = null, sicura = false;
  if (conUnita.length === 1 && !altri.length) { detta = conUnita[0]; sicura = true; }   // «trenta rocche»
  else if (!conUnita.length && altri.length === 1) detta = altri[0];                     // «ne ho fatte trenta»
  if (detta === null) return null;
  if (p.quantita == null) return sicura ? detta : null;                       // l'AI non l'ha vista: vale solo se detta con l'unità
  return p.quantita === detta ? detta : null;                                 // numero dell'AI diverso da quello detto → lo chiedo
}
// La partita: quella detta con la parola «partita» (letta dal programma; dell'AI si tiene solo la
// scrittura, se le cifre sono le stesse). Un numero detto da solo vale come partita solo se lo
// propone l'AI e nella frase resta un altro numero per la quantità.
function partitaDi(p, L, F = []) {
  const S = p._scelto ?? {};
  if (S.partita != null) return { partita: S.partita };
  if (S.partitaNuova === true || !L) return {};
  if (L.partite.length) {
    const cifre = unici(L.partite.map(x => senzaZeri(x.cifre)));
    if (L.partite.some(x => x.rotta) || cifre.length > 1) return { nonCapita: true };
    return { partita: p.partita && senzaZeri(cifrePartita(p.partita)) === cifre[0] ? p.partita : L.partite[0].testo };
  }
  if (p.partita) {
    const c = senzaZeri(cifrePartita(p.partita)), q = L.numeri.filter(n => n.ruolo === 'quantita' && n.valore !== null);
    const delProdotto = n => F.some(r => senzaZeri(cifrePartita(r.partita)) === String(n.valore));
    if (c && q.length > 1 && q.some(n => !n.conUnita && String(n.valore) === c)
      && !q.some(n => !n.conUnita && String(n.valore) !== c && delProdotto(n))) return { partita: p.partita };   // «sedici … dodici», e sono partite tutte e due: chiedo
  }
  return {};
}
// Lo scaffale: solo quello letto dal programma nella frase (uno solo), o scelto da lui
function scaffaleDi(p, L) {
  const S = p._scelto ?? {};
  if (S.scaffale != null) return scriviScaffale(S.scaffale);
  return L && L.scaffali.length === 1 ? L.scaffali[0] : '';
}
const altroPostoDetto = (p, L) => (p._scelto ?? {}).altroScaffale === true || !!L?.altroPosto;

// ── La stessa operazione registrata dall'assistente da meno di due minuti: forse è la stessa frase detta due volte
const DUE_MINUTI = 2 * 60 * 1000;
const millis = t => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : (t ? new Date(t).getTime() : NaN));
function giaFatto(movimenti, idProdotto, tipo, quantita, adesso = Date.now()) {
  return (movimenti ?? []).find(m => m.origine === 'assistente' && !m.annullato && m.idProdotto === idProdotto && m.tipo === tipo && m.quantita === quantita
    && adesso - millis(m.timestamp) >= 0 && adesso - millis(m.timestamp) < DUE_MINUTI);
}
const ripetuto = (p, m, cosa) => scegli(`Hai già ${cosa} alle ${oraBreve(m.timestamp)}. È un'altra volta?`, [
  // (siATocco: è una guardia contro la registrazione doppia, come «Vuoi registrare anche questa?»: questo Sì si tocca)
  { testo: 'Sì, è un\'altra volta', sotto: 'lo registro di nuovo', proposta: conScelta(p, { ripetutoOk: true }), siATocco: true },
  { testo: 'No, è quello di prima', sotto: 'non registro niente', proposta: { op: 'niente' } }]);

// ── Esiti
// cosa: 'prodotto' quando la scelta nasce da un nome di prodotto detto a metà o storpiato (lì la conversazione può chiedere all'AI)
const scegli = (domanda, opzioni, sotto, cosa) => ({ esito: 'scegli', domanda, sotto, opzioni, ...(cosa ? { cosa } : {}) });
const rifiuto = (dire, sotto, motivo = 'numero', unita = null) => ({ esito: 'rifiuto', dire, sotto, motivo, unita });   // motivo 'numero': basta cambiare il numero (unita: di cosa)
const niente = { op: 'niente' };

/**
 * Valuta una proposta. Ritorna uno di:
 *  { esito:'conferma', cartello, azione, proposta }  → cartello; si registra solo dopo il Sì
 *  { esito:'scegli', domanda, sotto?, opzioni:[{testo, sotto?, proposta}] }
 *  { esito:'numero', unita, domanda, proposta }  → manca la quantità (risposta: conScelta(proposta,{quantita})); unita: 'rocche' | 'box' | 'chili' | 'etichette'
 *  { esito:'scaffale', domanda, sotto?, proposta }  (risposta: conScelta(proposta,{scaffale}))
 *  { esito:'partita', domanda, proposta }    → numero della partita nuova (risposta: conScelta(proposta,{partita}))
 *  { esito:'rifiuto', dire, sotto } | { esito:'non_trovato', cosa }
 *  { esito:'palmare' } | { esito:'arrivo', idOrdine } | { esito:'annulla' } | { esito:'niente' }
 */
// L'operazione: quella scelta da lui (pulsante) o, altrimenti, quella proposta dall'AI. Non è creduta
// sulla parola nemmeno lei: se il verbo della frase dice un'altra cosa («prendo», «ho ordinato»,
// «stampami») si chiede; e ogni operazione accetta solo le sue unità («tre scatole» non sono rocche).
const FAMIGLIA = { carico_rocche: 'carico', carico_filato: 'carico', prelievo_filato: 'prelievo', prelievo_rocche: 'prelievo', ordine_filato: 'ordine', arrivo: 'arrivo', etichette: 'etichette' };
const DI_ROCCHE = new Set(['carico_rocche', 'prelievo_rocche', 'etichette']);
const NOME_OP = { carico_rocche: 'Carico rocche', carico_filato: 'Carico filato', prelievo_filato: 'Prendo filato', prelievo_rocche: 'Prendo rocche (col palmare)',
  ordine_filato: 'Ho fatto un ordine', arrivo: 'È arrivata merce', etichette: 'Stampo etichette' };
const opDi = (famiglia, rocche) => ({ carico: rocche ? 'carico_rocche' : 'carico_filato', prelievo: rocche ? 'prelievo_rocche' : 'prelievo_filato',
  ordine: 'ordine_filato', arrivo: 'arrivo', etichette: 'etichette' }[famiglia]);
const conOp = (p, op, extra = {}) => conScelta({ ...p, op }, { op, opOk: true, ...extra });
export const UNITA_AMMESSE = { carico_rocche: ['rocche'], etichette: ['etichette', 'rocche'], prelievo_filato: ['box'], carico_filato: ['box'], ordine_filato: ['box', 'chili'] };

function controllaOperazione(p) {
  const S = p._scelto ?? {};
  if (!p.frase || S.opOk || !FAMIGLIA[p.op]) return null;
  const d = operazioneDetta(p.frase);
  if (d.operazione && d.operazione !== 'piu' && d.operazione === FAMIGLIA[p.op]) return null;
  if (!d.operazione) return null;                                            // nessun verbo: vale l'operazione scelta (o proposta: il cartello la scrive grande)
  const rocche = DI_ROCCHE.has(p.op);
  const ops = unici([...d.famiglie.map(f => opDi(f, rocche)), p.op]);
  return scegli('Cosa vuoi fare?', ops.map(op => ({ testo: NOME_OP[op], proposta: conOp(p, op) })),
    `Nella frase c'è «${d.parole.join('», «')}»: dimmi tu.`);
}
function controllaUnita(p) {
  const S = p._scelto ?? {};
  if (!p.frase || S.unitaOk || S.quantita != null) return null;
  const L = lettura(p), ammesse = UNITA_AMMESSE[p.op];
  if (!L || !ammesse) return null;
  const n = L.numeri.find(x => x.ruolo === 'quantita' && x.unita && !ammesse.includes(x.unita));
  if (!n) return null;
  const detto = `${n.valore} ${n.parolaUnita}`;
  if (p.op === 'carico_rocche' && (n.unita === 'box' || n.unita === 'chili')) {
    // «Filato» è un CARICO di filato solo se il carico è detto col suo verbo («carico tre box…»). Con «ho fatto le rocche con tre box
    // di nero» il filato l'ha PRESO: rispondere «filato» non deve farlo entrare in magazzino. Lì le scelte sono due, e le tocca lui.
    const filato = (op, testo, sotto) => ({ testo, sotto, proposta: conOp({ ...p, candidatiMP: [] }, op, { unitaOk: n.unita === 'box' }) });
    return scegli(`Hai detto «${detto}»: parli di filato o di rocche?`, [
      ...(caricoComeVerbo(p.frase) ? [filato('carico_filato', 'Filato', 'carico box di filato')]
        : [filato('prelievo_filato', 'Filato che prendo', 'esce dal magazzino'), filato('carico_filato', 'Filato che carico', 'entra in magazzino')]),
      { testo: 'Rocche', sotto: 'poi ti chiedo quante rocche sono', proposta: conScelta(p, { unitaOk: true, opOk: true }) }]);
  }
  if ((p.op === 'prelievo_filato' || p.op === 'carico_filato') && n.unita === 'rocche') {
    const rocche = p.op === 'prelievo_filato' ? 'prelievo_rocche' : 'carico_rocche';
    return scegli(`Hai detto «${detto}»: parli di rocche o di filato?`, [
      { testo: rocche === 'prelievo_rocche' ? 'Rocche (col palmare)' : 'Rocche', proposta: conOp({ ...p, candidatiPF: [] }, rocche, { unitaOk: true }) },
      { testo: 'Filato', sotto: 'poi ti chiedo quanti box', proposta: conScelta(p, { unitaOk: true, opOk: true }) }]);
  }
  return null;                                                               // le altre unità sbagliate: il numero non vale e lo chiedo
}

export function valuta(p, stato, limiti = LIMITI) {
  if (p && typeof p === 'object' && p._scelto?.op && p._scelto.op !== p.op) p = { ...p, op: p._scelto.op };   // l'operazione scelta col pulsante vince
  const fermo = p && (controllaOperazione(p) ?? controllaUnita(p));
  if (fermo) return fermo;
  switch (p?.op) {
    case 'carico_rocche':   return caricoRocche(p, stato, limiti);
    case 'etichette':       return etichette(p, stato, limiti);
    case 'prelievo_filato':
    case 'carico_filato':   return filato(p, stato, limiti);
    case 'ordine_filato':   return ordineFilato(p, stato, limiti);
    case 'prelievo_rocche': return { esito: 'palmare' };
    case 'arrivo':          return { esito: 'arrivo', idOrdine: p.idOrdine ?? null };
    case 'annulla':         return { esito: 'annulla' };
    case 'niente':          return { esito: 'niente' };
    default:                return { esito: 'non_trovato', cosa: 'operazione' };
  }
}

// ── Di quale prodotto si parla. Decide la frase letta dal programma (nomi.js): il colore deve
//    esserci per intero e, se è detto un tipo, deve essere quello. I candidati dell'AI servono solo
//    a mettere in cima le sue proposte, o quando la frase non nomina niente che conosco: in quel
//    caso si chiede conferma. Ritorna { F: le righe del prodotto } oppure { fermo }.
function ilProdotto(p, stato) {
  const S = p._scelto ?? {};
  const tutte = attivi(stato);
  const nonTrovato = { fermo: { esito: 'non_trovato', cosa: 'prodotto' } };
  const chiave = g => `${g.nome}||${g.colore}`;
  const scelta = g => conScelta(p, { prodotto: { nome: g.nome, colore: g.colore } });
  if (S.prodotto) {                                           // scelto con un pulsante
    const F = tutte.filter(x => x.nome === S.prodotto.nome && x.colore === S.prodotto.colore);
    return F.length ? { F } : nonTrovato;
  }
  const ids = new Set(p.candidatiPF ?? []), dellAI = new Map();
  for (const r of tutte) if (ids.has(r.id) && !dellAI.has(chiave(r))) dellAI.set(chiave(r), { nome: r.nome, colore: r.colore, righe: fratelli(r, stato) });
  const letti = p.frase ? prodottiDetti(p.frase, tutte) : { prodotti: [], dubbio: false };
  const alfabetico = (a, b) => (a.nome ?? '').localeCompare(b.nome ?? '', 'it') || (a.colore ?? '').localeCompare(b.colore ?? '', 'it');
  let lista = [...letti.prodotti].sort(alfabetico), certo = lista.length === 1 && !letti.dubbio && letti.coloreDetto
    && !(p.frase && nomeIncerto(p.frase, lista[0], tutte, stato.prodotti ?? []));   // «tai sublaim rosa antico» → Thai Slim Unito Rosa: dentro il nome c'è una parola che non sento, lo chiedo
    // «super tai rosa»: il rosa non lo conosco, chiedo
  if (!lista.length) lista = [...dellAI.values()].sort(alfabetico);           // la frase non nomina niente che conosco: l'AI va confermata
  else lista = [...lista.filter(g => dellAI.has(chiave(g))), ...lista.filter(g => !dellAI.has(chiave(g)))];
  if (S.tipo) lista = lista.filter(g => g.nome === S.tipo);
  if (!lista.length) return nonTrovato;
  if (lista.length === 1) {
    if (certo) return { F: lista[0].righe };
    return { fermo: scegli(`Ho capito ${nomePF(lista[0])}. È giusto?`, [
      { testo: `Sì, ${nomePF(lista[0])}`, proposta: scelta(lista[0]) },
      { testo: 'No', sotto: 'ridimmelo, oppure cercalo nell\'elenco', proposta: niente }]) };
  }
  // L'AI RESTRINGE (dal 05/12): la frase nomina più prodotti che conosco («tai sublaim verdone» → tutti i Thai) e tra QUESTI l'AI ne
  // indica uno solo. Non lo do per buono: lo chiedo. Col No si torna all'elenco di sempre. Un prodotto fuori dai miei non conta.
  const indicati = lista.filter(g => dellAI.has(chiave(g)));
  // (solo se la conversazione ha chiamato l'AI apposta per questo, perché nella frase c'era una parola che non conosco: p._restringi.
  //  Con «di nero» e due prodotti neri l'AI non ha modo di sapere quale: lì resta l'elenco, con la sua proposta in cima.)
  if (p._restringi && indicati.length === 1 && !S.tipo && !S.senzaAI)
    return { fermo: scegli(`Ho capito ${nomePF(indicati[0])}. È giusto?`, [
      { testo: `Sì, ${nomePF(indicati[0])}`, proposta: scelta(indicati[0]) },
      { testo: 'No', sotto: 'ti faccio vedere l\'elenco', proposta: conScelta(p, { senzaAI: true }) }]) };
  const tipi = unici(lista.map(g => g.nome));
  if (tipi.length > 1) return { fermo: scegli('Quale prodotto?', tipi.map(t => {
    const suoi = lista.filter(g => g.nome === t);
    return suoi.length === 1 ? { testo: nomePF(suoi[0]), proposta: scelta(suoi[0]) } : { testo: t, sotto: `${suoi.length} colori`, proposta: conScelta(p, { tipo: t }) };
  }), undefined, S.tipo || S.senzaAI ? undefined : 'prodotto') };
  return { fermo: scegli(`${tipi[0]}: quale colore?`, lista.map(g => ({ testo: g.colore, proposta: scelta(g) })), undefined, S.tipo || S.senzaAI ? undefined : 'prodotto') };
}

// ── Dalla proposta a UNA riga (o a una riga da creare), chiedendo ogni volta che serve.
//    Si guardano SEMPRE tutte le righe attive del prodotto.
function unaRiga(p, stato, puoCreare) {
  const S = p._scelto ?? {};
  if (S.idPF) {                                              // riga indicata da un pulsante
    const riga = attivi(stato).find(x => x.id === S.idPF);
    return riga ? { riga } : { fermo: { esito: 'non_trovato', cosa: 'prodotto' } };
  }
  const pr = ilProdotto(p, stato);
  if (pr.fermo) return pr;
  const F = pr.F;                                            // tutte le righe di questo prodotto
  const prodotto = nomePF(F[0]);
  const L = lettura(p), pd = partitaDi(p, L, F);
  const nuovaDetta = S.partitaNuova === true || (S.partitaNuova !== false && !!L?.partitaNuova);   // pulsante «Partita nuova», o «nuova partita» detto
  if (pd.nonCapita || (S.partita != null && S.partita !== '' && !/\d/.test(String(S.partita))))
    return { fermo: { esito: 'partita', domanda: `Non ho capito il numero della partita di ${prodotto}. Me lo ridici?`, proposta: conScelta(p, { partita: null }) } };
  if (S.scaffale != null && S.scaffale !== '' && !scriviScaffale(S.scaffale))
    return { fermo: { esito: 'scaffale', nonCapito: true, domanda: 'Non ho capito lo scaffale. Dimmi le due lettere e il numero, per esempio «A B 11», oppure scrivilo.', proposta: conScelta(p, { scaffale: null }) } };
  const partitaD = pd.partita ?? null, posto = scaffaleDi(p, L);
  const perPartita = k => F.filter(r => chiavePartita(r.partita) === k);
  const opzioniPartite = (righe, conNuova) => {
    const o = unici(righe.map(r => chiavePartita(r.partita))).flatMap(k => {
      const delle = righe.filter(r => chiavePartita(r.partita) === k);
      if (!k) return delle.map(r => ({ testo: 'Senza numero di partita', sotto: `${r.ubicazione || 'nessuno scaffale'} · ${r.quantitaRocche ?? 0} rocche`, proposta: conScelta(p, { idPF: r.id }) }));   // una riga senza partita si sceglie per riga
      return [{ testo: `Partita ${partitaDetta(delle[0].partita)}`, sotto: `${elencoPosti(delle)} · ${delle.reduce((s, r) => s + (r.quantitaRocche ?? 0), 0)} rocche`,
               proposta: conScelta(p, { partita: delle[0].partita, partitaNuova: false, nuovaPartitaOk: null }) }];
    });
    if (conNuova) o.push({ testo: '➕ Partita nuova', sotto: 'un numero che non c\'è ancora', proposta: conScelta({ ...p, partita: null }, { partita: null, partitaNuova: true }) });
    return o;
  };

  // «ad 11»: forse lo scaffale AD-11, forse la preposizione. Se non c'è un altro scaffale detto, lo chiedo
  const dubbio = !posto && !S.scaffaleVisto && (L?.scaffaliDubbi ?? []).length === 1 ? L.scaffaliDubbi[0] : '';
  if (dubbio) return { fermo: scegli(`Hai detto «${dubbio.replace('-', ' ').toLowerCase()}»: è lo scaffale ${dubbio}?`, [
    { testo: `Sì, scaffale ${dubbio}`, proposta: conScelta(p, { scaffale: dubbio }) },
    { testo: 'No', sotto: 'non è uno scaffale', proposta: conScelta(p, { scaffaleVisto: true }) }]) };

  // 1) la partita
  let R, partitaNuova = null;
  if (nuovaDetta && !partitaD) return { fermo: { esito: 'partita', domanda: `Che numero ha la partita nuova di ${prodotto}?`, proposta: conScelta(p, { partitaNuova: true }) } };
  if (partitaD) {
    const k = chiavePartita(partitaD);
    if (!k) return { fermo: { esito: 'partita', domanda: `Non ho capito il numero della partita di ${prodotto}. Me lo ridici?`, proposta: conScelta({ ...p, partita: null }, { partita: null }) } };
    R = perPartita(k);
    if (R.length && nuovaDetta && puoCreare)                 // ha detto «nuova», ma quel numero c'è già
      return { fermo: scegli(`La partita ${partitaDetta(R[0].partita)} di ${prodotto} c'è già, in ${elencoPosti(R)}. Carico lì?`, [
        { testo: `Sì, carico sulla ${partitaDetta(R[0].partita)}`, sotto: `${R.reduce((t, r) => t + (r.quantitaRocche ?? 0), 0)} rocche adesso`, proposta: conScelta(p, { partita: R[0].partita, partitaNuova: false }) },
        { testo: 'No, è un altro numero', sotto: 'ti richiedo il numero della partita nuova', proposta: conScelta(p, { partita: null, partitaNuova: true }) }]) };
    if (!R.length) {
      const simili = F.filter(r => cifrePartita(r.partita) && cifrePartita(r.partita) === cifrePartita(partitaD));
      if (!puoCreare) return { fermo: scegli(`La partita ${partitaDetta(partitaD)} di ${prodotto} non c'è. Quale intendi?`, opzioniPartite(F, false)) };
      if (S.nuovaPartitaOk !== k && !nuovaDetta) {   // creare una riga è la cosa più delicata: lo chiedo, a meno che l'abbia chiesta lui col pulsante «Partita nuova»
        const o = [{ testo: `Sì, la ${partitaDetta(partitaD)} è nuova`, sotto: 'la aggiungo al magazzino', proposta: conScelta(p, { partita: partitaD, nuovaPartitaOk: k }) },
                   ...opzioniPartite(simili.length ? simili : F, false).map(x => ({ ...x, testo: `No, è la ${x.testo.replace(/^Partita /, '')}` }))];
        return { fermo: scegli(`La partita ${partitaDetta(partitaD)} di ${prodotto} non c'è ancora. È una partita nuova?`, o,
          simili.length ? `Somiglia alla ${partitaDetta(simili[0].partita)}, che c'è già.` : '') };
      }
      partitaNuova = scriviPartita(partitaD);
    }
  } else if (posto) {
    const qui = F.filter(r => postoDi(r) === posto);
    if (qui.length === 1) return { riga: qui[0] };
    if (qui.length > 1) return { fermo: scegli(`In ${posto} ci sono più partite di ${prodotto}. Quale?`, opzioniPartite(qui, false)) };
    if (unici(F.map(r => chiavePartita(r.partita))).length > 1) return { fermo: scegli(`${prodotto}: quale partita?`, opzioniPartite(F, puoCreare)) };
    R = F;
  } else {
    if (unici(F.map(r => chiavePartita(r.partita))).length > 1) return { fermo: scegli(`${prodotto}: quale partita?`, opzioniPartite(F, puoCreare)) };
    R = F;
  }

  // 2) lo scaffale
  if (partitaNuova) {
    if (!posto) return { fermo: { esito: 'scaffale', domanda: `In quale scaffale metti la partita ${partitaDetta(partitaNuova)} di ${prodotto}?`, proposta: p } };
    return { nuova: { modello: F[0], partita: partitaNuova, ubicazione: posto, tipo: 'partita' } };
  }
  if (posto) {
    const riga = R.find(r => postoDi(r) === posto);
    if (riga) return { riga };
    if (!puoCreare) return { fermo: scegli(`${prodotto}, partita ${partitaDetta(R[0].partita)}, non è in ${posto}. Dove?`, R.map(r => ({
      testo: `Scaffale ${r.ubicazione || '—'}`, sotto: `${r.quantitaRocche ?? 0} rocche`, proposta: conScelta(p, { idPF: r.id }) }))) };
    if (S.nuovoPostoOk !== posto && !altroPostoDetto(p, L)) return { fermo: scegli(`${prodotto}, partita ${partitaDetta(R[0].partita)}, adesso è in ${elencoPosti(R)}. ${posto} è un posto nuovo?`, [
      { testo: `Sì, aggiungo ${posto}`, sotto: 'stessa partita, posto nuovo', proposta: conScelta(p, { partita: R[0].partita, scaffale: posto, nuovoPostoOk: posto }) },
      ...R.map(r => ({ testo: `No, va in ${r.ubicazione || '—'}`, sotto: `${r.quantitaRocche ?? 0} rocche`, proposta: conScelta(p, { idPF: r.id }) }))]) };
    return { nuova: { modello: R[0], partita: R[0].partita ?? '', ubicazione: posto, tipo: 'scaffale' } };
  }
  if (altroPostoDetto(p, L) && puoCreare) return { fermo: { esito: 'scaffale', domanda: `In quale altro scaffale metti ${prodotto}, partita ${partitaDetta(R[0].partita)}?`,
    sotto: `Adesso è in ${elencoPosti(R)}.`, proposta: conScelta(p, { partita: R[0].partita, altroScaffale: true }) } };
  if (R.length > 1) {
    const o = R.map(r => ({ testo: `Scaffale ${r.ubicazione || '—'}`, sotto: `partita ${partitaDetta(r.partita)} · ${r.quantitaRocche ?? 0} rocche`, proposta: conScelta(p, { idPF: r.id }) }));
    if (puoCreare) o.push({ testo: '➕ Un altro scaffale', sotto: 'stessa partita, posto nuovo', proposta: conScelta(p, { partita: R[0].partita, altroScaffale: true }) });
    return { fermo: scegli(`${prodotto} è in ${R.length} scaffali. Quale?`, o) };
  }
  return { riga: R[0] };
}
// i numeri della frase che sono la partita della riga (detta senza la parola «partita»): non sono quantità
const numeriPartita = partita => { const c = senzaZeri(cifrePartita(partita)); return c ? [Number(c)] : []; };

function caricoRocche(p, stato, limiti) {
  const S = p._scelto ?? {};
  const u = unaRiga(p, stato, true);
  if (u.fermo) return u.fermo;
  const { riga, nuova } = u;
  const modello = riga ?? nuova.modello, prodotto = nomePF(modello);

  const q = quantitaDi(p, numeriPartita(riga ? riga.partita : nuova.partita), UNITA_AMMESSE.carico_rocche);
  if (q == null) return { esito: 'numero', unita: 'rocche', domanda: `Quante rocche di ${prodotto}?`, proposta: p };     // la riga NON si fissa: se poi dice un'altra partita, vale quella
  if (!intero(q)) return { esito: 'numero', unita: 'rocche', domanda: `Non ho capito il numero. Quante rocche di ${prodotto}?`, proposta: conScelta({ ...p, quantita: null }, { quantita: null }) };
  if (q >= limiti.roccheImpossibile) return rifiuto(`${q} rocche non possono essere giuste.`, 'Ridimmi il numero. Se lo stavi leggendo col lettore, è finito nel posto sbagliato.');
  const molto = q > limiti.roccheSolito && S.sicuro !== true;

  const gia = riga && !S.ripetutoOk && giaFatto(stato.movimentiPF, riga.id, 'carico', q);
  if (gia) return ripetuto(p, gia, `caricato ${q} rocche di ${prodotto}`);
  const adesso = riga ? (riga.quantitaRocche ?? 0) : 0;
  const partita = riga ? riga.partita : nuova.partita;
  const ubicazione = riga ? (riga.ubicazione || '') : nuova.ubicazione;
  return {
    esito: 'conferma',
    cartello: {
      op: 'carico', etichetta: 'CARICO', cosa: 'Prodotto', nome: prodotto,
      partita: partitaDetta(partita), partitaNota: nuova?.tipo === 'partita' ? 'nuova' : '',
      scaffale: ubicazione || '—', scaffaleNota: nuova?.tipo === 'scaffale' ? 'scaffale nuovo' : '',
      quanti: q, unita: 'rocche', adesso, dopo: adesso + q, molto,
      dire: molto ? `${q} rocche sono molte più del solito. Sei sicuro?`
        : `Carico ${q} rocche di ${prodotto}, partita ${partitaDetta(partita)}, ${ubicazione ? 'scaffale ' + scaffaleDetto(ubicazione) : 'senza scaffale'}. Confermi?`,
      sotto: molto ? `Di solito un carico non supera le ${limiti.roccheSolito} rocche.` : 'Registro solo dopo il tuo Sì.',
    },
    azione: riga ? { tipo: 'carico_rocche', idPF: riga.id, quantita: q }
                 : { tipo: 'carico_rocche_nuova_riga', idModello: modello.id, partita: nuova.partita, ubicazione: nuova.ubicazione, quantita: q },
    proposta: p,
  };
}

function etichette(p, stato, limiti) {
  const S = p._scelto ?? {};
  const u = unaRiga(p, stato, false);
  if (u.fermo) return u.fermo;
  const riga = u.riga, prodotto = nomePF(riga);
  if (stato.descrizioni && !Object.keys(stato.descrizioni).some(k => k.trim().toLowerCase() === String(riga.nome).trim().toLowerCase()))
    return rifiuto(`Per ${riga.nome} manca la descrizione da stampare sull'etichetta.`, 'Si aggiunge dal Menu completo: Catalogo, Descrizioni Tipologie.', 'descrizione');
  const q = quantitaDi(p, numeriPartita(riga.partita), UNITA_AMMESSE.etichette);
  if (q == null) return { esito: 'numero', unita: 'etichette', domanda: `Quante etichette di ${prodotto}?`, proposta: p };
  if (!intero(q)) return { esito: 'numero', unita: 'etichette', domanda: `Non ho capito il numero. Quante etichette di ${prodotto}?`, proposta: conScelta({ ...p, quantita: null }, { quantita: null }) };
  if (q >= limiti.etichetteImpossibile) return rifiuto(`${q} etichette sono troppe.`, 'Ridimmi il numero.');
  const molto = q > limiti.etichetteSolito && S.sicuro !== true;
  return {
    esito: 'conferma',
    cartello: { op: 'etichette', etichetta: 'ETICHETTE', cosa: 'Prodotto', nome: prodotto, partita: partitaDetta(riga.partita), scaffale: riga.ubicazione || '—',
      quanti: q, unita: 'etichette', molto,
      dire: molto ? `${q} etichette sono molte. Sei sicuro?` : `Stampo ${q} etichette di ${prodotto}, partita ${partitaDetta(riga.partita)}. Confermi?`,
      sotto: 'Controlla che nella stampante ci siano le etichette.' },
    azione: { tipo: 'etichette', idPF: riga.id, quantita: q },
    proposta: p,
  };
}

// ── Un filato solo. Decide la frase letta dal programma (nomi.js): il nome, o quello tra parentesi,
//    deve esserci per intero. Se più filati tornano con la frase (omonimi, o «caffè» che è sia il
//    Caffè sia la Castagna) si chiede, a meno che siano detti il fornitore o il codice. Quello che
//    propone l'AI conta solo quando la frase non nomina niente che conosco, e va confermato.
function unFilato(p, stato, domanda) {
  const S = p._scelto ?? {};
  if (S.idMP) { const mp = stato.prodotti.find(x => x.id === S.idMP); return mp ? { mp } : { fermo: { esito: 'non_trovato', cosa: 'filato' } }; }
  const ids = new Set(p.candidatiMP ?? []);
  const dellAI = stato.prodotti.filter(x => ids.has(x.id));
  const opzione = m => ({ testo: nomeMP(m), sotto: `codice ${m.codice ?? '—'} · in magazzino ${m.quantitaDisponibile ?? 0} box${m.congelato ? ' · congelato' : ''}`, proposta: conScelta(p, { idMP: m.id }) });
  const letti = p.frase ? filatiDetti(p.frase, stato.prodotti) : [];
  if (letti.length === 1) return { mp: letti[0] };
  // (per i filati l'AI NON restringe: più filati con lo stesso nome sono di fornitori diversi, e tra quelli non ha modo di sapere. Si chiede.)
  if (letti.length > 1) return { fermo: scegli(domanda, [...letti.filter(m => ids.has(m.id)), ...letti.filter(m => !ids.has(m.id))].map(opzione)) };
  if (!dellAI.length) return { fermo: { esito: 'non_trovato', cosa: 'filato' } };
  const nomi = new Set(dellAI.map(m => norm(m.nome)));
  const lista = [...dellAI, ...stato.prodotti.filter(m => nomi.has(norm(m.nome)) && !ids.has(m.id))];      // con i suoi omonimi
  if (lista.length > 1) return { fermo: scegli(domanda, lista.map(opzione)) };
  return { fermo: scegli(`Ho capito il filato ${nomeMP(lista[0])}. È giusto?`, [
    { ...opzione(lista[0]), testo: `Sì, ${nomeMP(lista[0])}` }, { testo: 'No', sotto: 'ridimmelo, oppure cercalo nell\'elenco', proposta: niente }]) };
}
// il codice del filato, se detto, è un numero della frase che non è una quantità
const numeriCodice = mp => { const c = senzaZeri(String(mp.codice ?? '').replace(/\D/g, '')); return c ? [Number(c)] : []; };

function filato(p, stato, limiti) {
  const S = p._scelto ?? {};
  const prelievo = p.op === 'prelievo_filato';
  const u = unFilato(p, stato, prelievo ? 'Quale filato prendi?' : 'Quale filato carichi?');
  if (u.fermo) return u.fermo;
  const mp = u.mp, nome = nomeMP(mp), adesso = mp.quantitaDisponibile ?? 0;
  const q = quantitaDi(p, numeriCodice(mp), UNITA_AMMESSE[p.op]);
  if (q == null) return { esito: 'numero', unita: 'box', domanda: `Quanti box di ${nome}?`, proposta: conScelta(p, { idMP: mp.id }) };
  if (!intero(q)) return { esito: 'numero', unita: 'box', domanda: `Non ho capito il numero. Quanti box di ${nome}?`, proposta: conScelta({ ...p, quantita: null }, { idMP: mp.id, quantita: null }) };
  if (q >= limiti.boxImpossibile) return rifiuto(`${q} box non possono essere giusti.`, 'Ridimmi il numero.');
  if (prelievo && q > adesso) return rifiuto(`Non posso: di ${nome} ${adesso === 1 ? 'c\'è solo 1 box' : `ci sono solo ${adesso} box`}.`, 'Controlla il numero o il filato.');
  const gia = !S.ripetutoOk && giaFatto(stato.movimentiMP, mp.id, prelievo ? 'prelievo' : 'carico', q);
  if (gia) return ripetuto(p, gia, `${prelievo ? 'preso' : 'caricato'} ${q} box di ${nome}`);
  const molto = q > limiti.boxSolito && S.sicuro !== true;
  return {
    esito: 'conferma',
    cartello: { op: prelievo ? 'prelievo' : 'carico', etichetta: prelievo ? 'PRENDO FILATO' : 'CARICO FILATO', cosa: 'Filato', nome, codice: mp.codice ?? '',
      quanti: q, unita: 'box', adesso, dopo: prelievo ? adesso - q : adesso + q, molto,
      dire: molto ? `${q} box sono tanti. Sei sicuro?` : `${prelievo ? 'Prendo' : 'Carico'} ${q} box di filato ${nome}. Confermi?`,
      sotto: 'Registro solo dopo il tuo Sì.' },
    azione: { tipo: p.op, idMP: mp.id, quantita: q },
    proposta: p,
  };
}

// Una data di consegna vera: esiste, è DOPO oggi e entro un anno
function dataVera(s, adesso = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const d = new Date(s + 'T12:00:00');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== s) return null;                 // 2026-13-45 non esiste
  const o = new Date(adesso), oggi = `${o.getFullYear()}-${String(o.getMonth() + 1).padStart(2, '0')}-${String(o.getDate()).padStart(2, '0')}`;
  return s > oggi && (d.getTime() - adesso) / 86400000 <= 366 ? s : null;
}

function ordineFilato(p, stato, limiti) {
  const S = p._scelto ?? {};
  const u = unFilato(p, stato, 'Quale filato hai ordinato?');
  if (u.fermo) return u.fermo;
  const mp = u.mp, nome = nomeMP(mp);
  const unita = String(mp.unitaDiAcquisto || 'BOX').toUpperCase() === 'KG' ? 'KG' : 'BOX';       // l'unità è quella del filato, mai quella detta dall'AI
  const parola = unita === 'KG' ? 'chili' : 'box';
  const fissato = conScelta(p, { idMP: mp.id });
  const lasciaStare = { testo: 'No, lascia stare', sotto: 'non registro niente', proposta: niente };
  if (mp.congelato && S.congelatoOk !== true) return scegli(`${nome} è congelato: non si riordina più. Lo hai ordinato lo stesso?`, [
    { testo: 'Sì, l\'ho ordinato', sotto: 'lo segno in arrivo', proposta: conScelta(fissato, { congelatoOk: true }) }, lasciaStare]);
  if (S.quantita == null && p.frase) {                       // se ha detto l'altra unità, il numero non vale
    const f = norm(p.frase), haChili = /\b(chili|chilo|kg|kili|kilo|chilogrammi)\b/.test(f), haBox = /\b(box|scatol[ae]|scatolon[ei]|carton[ei])\b/.test(f);
    if ((unita === 'BOX' && haChili && !haBox) || (unita === 'KG' && haBox && !haChili))
      return { esito: 'numero', unita: parola, domanda: `${nome} si ordina a ${parola}. Quanti ${parola} hai ordinato?`, proposta: conScelta({ ...p, quantita: null }, { idMP: mp.id }) };
  }
  const q = quantitaDi(p, numeriCodice(mp), UNITA_AMMESSE.ordine_filato);
  if (q == null) return { esito: 'numero', unita: parola, domanda: `Quanti ${parola} di ${nome} hai ordinato?`, proposta: fissato };
  if (!intero(q)) return { esito: 'numero', unita: parola, domanda: `Non ho capito il numero. Quanti ${parola}?`, proposta: conScelta({ ...p, quantita: null }, { idMP: mp.id, quantita: null }) };
  const [solito, impossibile] = unita === 'KG' ? [limiti.ordineKgSolito, limiti.ordineKgImpossibile] : [limiti.ordineBoxSolito, limiti.ordineBoxImpossibile];
  if (q >= impossibile) return rifiuto(`${q} ${parola} non possono essere giusti.`, 'Ridimmi il numero.', 'numero', parola);
  // già in arrivo: lo dicono i box ordinati segnati sul filato, oppure una riga ancora aperta in un ordine
  const aperte = ordiniInArrivo(stato).flatMap(o => (o.prodotti ?? []).filter(r => !r.ricevuto && r.idProdotto === mp.id));
  const inArrivo = Math.max(mp.quantitaOrdinata ?? 0, aperte.reduce((t, r) => t + (r.quantitaOrdinata ?? 0), 0));
  if (inArrivo > 0 && S.ordineNuovo !== true) return scegli(`Di ${nome} ci sono già ${inArrivo} ${parola} in arrivo. Questo è un ordine in più?`, [
    { testo: 'Sì, è un altro ordine', sotto: `si aggiunge a quello che c'è`, proposta: conScelta(fissato, { ordineNuovo: true }) }, lasciaStare]);
  const molto = q > solito && S.sicuro !== true;
  const L = lettura(p);
  const data = dataVera(S.data ?? (L && L.date.length === 1 ? L.date[0] : null));     // la data vale solo se è detta nella frase (o scelta da lui): quella dell'AI no
  return {
    esito: 'conferma',
    cartello: { op: 'arrivo', etichetta: 'ORDINE FATTO', cosa: 'Filato', nome, codice: mp.codice ?? '', quanti: q, unita: parola, molto,
      nota: data ? `consegna prevista: ${data.split('-').reverse().join('/')}` : 'senza data di consegna',
      dire: molto ? `${q} ${parola} sono tanti. Sei sicuro?` : `Segno che hai ordinato ${q} ${parola} di ${nome}${data ? `, consegna prevista il ${data.split('-').reverse().slice(0, 2).join('/')}` : ''}. Confermi?`,
      sotto: 'Lo ritrovi in «È arrivata merce» quando arriva.' },
    azione: { tipo: 'ordine_filato', idMP: mp.id, quantita: q, unita, data },
    proposta: p,
  };
}

// Ordini con almeno una riga non ancora arrivata
export function ordiniInArrivo(stato) {
  return (stato.ordini ?? []).filter(o => (o.prodotti ?? []).some(r => !r.ricevuto));
}

/**
 * Arrivo di un ordine. righe = [{ indice, box?, chili? }]: le righe che Alessandro ha segnato
 * come arrivate. Per le righe a box, senza numero valgono i box ordinati; con un numero
 * più basso è un arrivo a metà (il resto rimane da arrivare); più alto, si chiede due volte.
 * Per le righe a chili servono due numeri, tutti e due detti da lui: i chili arrivati
 * (di solito tutti quelli ordinati) e i box in cui sono arrivati. Se mancano almeno i chili
 * di un box, il resto rimane da arrivare; una differenza più piccola chiude la riga (il
 * filato arriva a box interi). Ritorna «conferma», oppure «numero» (con l'indice della riga
 * e il campo che manca: 'chili' o 'box'), oppure un rifiuto.
 */
export function arrivo(stato, { idOrdine, righe, sicuro = false }, limiti = LIMITI) {
  const ordine = (stato.ordini ?? []).find(o => o.id === idOrdine);
  if (!ordine) return { esito: 'non_trovato', cosa: 'ordine' };
  const linee = ordine.prodotti ?? [];
  if (!Array.isArray(righe) || !righe.length) return rifiuto('Non hai segnato nessuna riga arrivata.', 'Tocca le righe che sono arrivate.', 'righe');
  const visti = new Set(), pulite = [];
  for (const r of righe) {
    const linea = linee[r?.indice];
    if (!Number.isInteger(r?.indice) || !linea) return rifiuto('Una riga dell\'ordine non la trovo più.', 'Riapri «È arrivata merce».', 'righe');
    if (visti.has(r.indice)) continue;                       // la stessa riga due volte conta una
    visti.add(r.indice);
    if (linea.ricevuto) return rifiuto(`${maiuscole(linea.nome)} risulta già arrivato.`, 'Riapri «È arrivata merce».', 'righe');
    const mp = stato.prodotti.find(x => x.id === linea.idProdotto);
    if (!mp) return rifiuto(`Il filato ${maiuscole(linea.nome)} non è più in magazzino.`, 'Va sistemato dal Menu completo.', 'righe');
    const aChili = String(linea.unita).toUpperCase() === 'KG', nome = maiuscole(linea.nome), ordinati = linea.quantitaOrdinata ?? 0;
    // riga a chili: prima i chili arrivati, poi i box in cui sono arrivati. Nessuno dei due si dà per buono.
    const chili = aChili ? r.chili : null;
    if (aChili && chili == null) return { esito: 'numero', unita: 'chili', campo: 'chili', indice: r.indice, tutti: intero(ordinati) ? ordinati : null,
      domanda: `${nome}: ordinati ${ordinati} chili. Quanti ne sono arrivati?`, sotto: 'I chili scritti sul documento di consegna, senza virgola.' };
    if (aChili && !intero(chili)) return { esito: 'numero', unita: 'chili', campo: 'chili', indice: r.indice, tutti: intero(ordinati) ? ordinati : null, domanda: `Non ho capito. ${nome}: quanti chili sono arrivati?` };
    if (aChili && chili >= limiti.ordineKgImpossibile) return rifiuto(`${chili} chili di ${nome} non possono essere giusti.`, 'Ridimmi il numero.');
    const perBox = aChili && mp.kgPerCartone > 0 ? mp.kgPerCartone : null;      // i chili di un box di questo filato, dalla sua scheda
    const circa = perBox ? Math.max(1, Math.round(chili / perBox)) : null;
    const box = aChili ? r.box : (r.box ?? ordinati);
    if (aChili && box == null) return { esito: 'numero', unita: 'box', campo: 'box', indice: r.indice, domanda: `${nome}: ${chili} chili. Quanti box sono?`,
      ...(perBox ? { sotto: `Di solito un box è da ${perBox} chili: sarebbero circa ${circa}.` } : {}) };
    if (!intero(box)) return { esito: 'numero', unita: 'box', campo: 'box', indice: r.indice, domanda: `Non ho capito. ${nome}: quanti box sono?` };
    if (box >= limiti.boxImpossibile) return rifiuto(`${box} box di ${nome} non possono essere giusti.`, 'Ridimmi il numero.');
    // i box che ci si aspetta per quei chili: se il numero detto è lontano (troppi o troppo pochi), si chiede due volte
    const attesi = perBox ? chili / perBox : null;
    const boxStrani = !aChili ? false : attesi ? (box > Math.max(Math.ceil(attesi * 1.5), Math.ceil(attesi) + 1) || box < Math.floor(attesi / 1.5)) : box > limiti.boxSolito;
    const chiliStrani = aChili && chili > Math.ceil(ordinati * 1.2);              // più chili dell'ordinato, oltre la tolleranza di una consegna
    const mancano = aChili ? ordinati - chili : 0;
    const resto = aChili ? (mancano >= (perBox ?? 1) ? mancano : 0) : Math.max(0, ordinati - box);
    pulite.push({ indice: r.indice, idProdotto: linea.idProdotto, box, chili, nome, aChili, ordinati, resto, perBox, chiliStrani, boxStrani, troppi: aChili ? (chiliStrani || boxStrani) : box > ordinati });
  }
  const strana = pulite.find(x => x.troppi);
  const molto = !!strana && sicuro !== true;
  const restano = [...pulite.filter(x => x.resto > 0).map(x => `${x.nome} (${x.resto} ${x.aChili ? 'chili' : 'box'})`), ...linee.filter((l, i) => !l.ricevuto && !visti.has(i)).map(l => maiuscole(l.nome))];
  const elenco = pulite.map(x => x.aChili ? `${x.nome} ${x.chili} chili in ${x.box} box${x.chili !== x.ordinati ? ` su ${x.ordinati} ordinati` : ''}`
    : `${x.nome} ${x.box} box${x.resto > 0 ? ` su ${x.ordinati} ordinati` : ''}`).join(', ');
  const dubbio = !strana ? '' : !strana.aChili ? `${strana.box} box di ${strana.nome} sono più dei ${strana.ordinati} ordinati. Sei sicuro?`
    : strana.chiliStrani ? `${strana.chili} chili di ${strana.nome} sono più dei ${strana.ordinati} ordinati. Sei sicuro?`
    : strana.perBox ? `${strana.box} box per ${strana.chili} chili di ${strana.nome}: di solito un box è da ${strana.perBox} chili. Sei sicuro?`
    : `${strana.box} box di ${strana.nome} sono tanti. Sei sicuro?`;
  return {
    esito: 'conferma',
    cartello: { op: 'arrivo', etichetta: 'ARRIVO MERCE', cosa: 'Ordine', nome: `${ordine.idFornitore}`, molto,
      righe: pulite.map(x => ({ nome: x.nome, box: x.box, ordinati: x.aChili ? null : x.ordinati, resto: x.resto, ...(x.aChili ? { chili: x.chili, chiliOrdinati: x.ordinati } : {}) })), restano,
      dire: molto ? dubbio : `Carico ${elenco}.${restano.length ? ` Resta da arrivare ${restano.join(', ')}.` : ''} Confermi?`,
      sotto: 'Registro solo dopo il tuo Sì.' },
    // filato e ordinati: le scritture controllano che la riga sia ancora quella del cartello; chili e resto: registrano proprio quello che il cartello ha detto
    azione: { tipo: 'arrivo', idOrdine, righe: pulite.map(x => ({ indice: x.indice, box: x.box, idProdotto: x.idProdotto, ordinati: x.ordinati, ...(x.aChili ? { chili: x.chili, resto: x.resto } : {}) })) },
  };
}
