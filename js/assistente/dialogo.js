// ─── Assistente · dialogo ─────────────────────────────────────────
// La conversazione con Alessandro, senza la pagina: riceve frasi, tocchi e
// numeri, e restituisce ogni volta la «scena» da mostrare (cosa dire, quali
// pulsanti, quale cartello). La pagina (schermata.js) la disegna e basta.
// Così tutta la conversazione si prova da sola, sull'archivio finto.
//
// Regole che valgono sempre:
//  · ogni proposta passa da controlli.js (valuta, arrivo): qui non si decide
//    niente sui dati;
//  · si scrive solo dopo il Sì su un cartello, con la chiave di quel cartello
//    (azioni.js): due Sì registrano una volta sola, e se la risposta
//    dell'archivio si perde l'operazione si ritrova con la stessa chiave;
//  · davanti a un cartello o a una domanda, «annulla» e «ho sbagliato»
//    chiudono quello che c'è sullo schermo: l'operazione di prima si toglie
//    solo col pulsante «Annulla» o dicendo «annulla l'ultima», e sempre dopo
//    una conferma che dice quale operazione e a che ora;
//  · davanti al cartello vale come Sì solo un sì netto («sì», «confermo»,
//    «va bene») o le parole scritte sul pulsante; un numero cambia la quantità
//    solo in una frase fatta soltanto per quello («no, erano cinquanta»,
//    «cinquanta rocche»);
//  · nella lista di un arrivo le righe restano come le ha lasciate lui; a voce
//    si legge solo quello che è chiaro, e nel dubbio non si spunta niente;
//  · una sola operazione in dubbio per volta (archivio che non risponde):
//    finché non è chiarita non se ne registra un'altra, e l'«Annulla» non
//    tocca quella di prima.
//
// Una scena è un oggetto semplice:
//  { tipo, dire, sotto, pulsanti:[{id,testo,sotto,stile}], indietro, ultima, … }
//  tipo: 'inizio' | 'scelte' | 'cartello' | 'numero' | 'scaffale' | 'partita'
//        | 'arrivo' | 'elenco' | 'guida'
// I pulsanti hanno un id: la pagina chiama tocca(id).

import { capisci } from './capisci.js';
import { valuta, arrivo as controllaArrivo, conScelta, daFuori, ordiniInArrivo, nomePF, nomeMP, LIMITI } from './controlli.js';
import { nuovaChiave } from './azioni.js';
import { cosaStaFinendo, cosaProdurre, cosaDeveArrivare, scheda } from './fotografia.js';
import { norm, leggiFrase, classeUnita, scaffale as leggiScaffale, numero as numeroDa, cifrePartita, dataBreve, oraBreve } from './testi.js';
import { prodottiDetti, filatiDetti } from './nomi.js';
import { GUIDA } from './guida.js';

const maiuscole = s => String(s ?? '').toLowerCase().replace(/(^|[\s(\-'])([a-zà-ù])/g, (m, a, b) => a + b.toUpperCase());
const alfabetico = (a, b) => String(a).localeCompare(String(b), 'it', { numeric: true });
const senzaZeri = c => String(c ?? '').replace(/^0+(?=\d)/, '');
const cifreDi = s => (String(s ?? '').match(/\d+/g) ?? []).map(senzaZeri);
const NOME_OP = { carico_rocche: '📦 Caricare rocche', etichette: '🏷️ Etichette', prelievo_filato: '🧵 Prendo filato', carico_filato: 'Carico filato', ordine_filato: 'Ho fatto un ordine' };
const TITOLO_NUMERO = { rocche: 'Quante rocche', box: 'Quanti box', chili: 'Quanti chili', etichette: 'Quante etichette' };
// alla domanda «quanti chili sono arrivati?»: la frase intera dev'essere questa («non tutti», «quasi tutti» non passano)
// alla domanda «quanti?» il numero vale solo se le altre parole sono di contorno: «tutti tranne due», «ne mancano due»,
// «non trenta», «quasi cento» hanno un numero dentro ma vogliono dire un'altra cosa
const PAROLE_NUMERO = new Set(['sono', 'ne', 'e', 'ho', 'abbiamo', 'ha', 'hanno', 'ci', 'c', 'di', 'in', 'si', 'ok', 'allora', 'ecco', 'direi', 'credo', 'penso', 'erano', 'era',
  'tutto', 'tutti', 'tutte', 'totale', 'solo', 'soltanto', 'un', 'una', 'il', 'la', 'i', 'le', 'gli', 'esatti', 'esatte', 'giusti', 'giuste', 'precisi', 'precise',
  'fatto', 'fatta', 'fatti', 'fatte', 'prodotto', 'prodotta', 'prodotti', 'prodotte', 'caricato', 'caricata', 'caricati', 'caricate', 'messo', 'messa', 'messi', 'messe',
  'preso', 'presa', 'presi', 'prese', 'arrivato', 'arrivata', 'arrivati', 'arrivate', 'contato', 'contata', 'contati', 'contate',
  'carico', 'carica', 'prendo', 'prendi', 'metto', 'metti', 'mettine', 'stampa', 'stampo', 'stampane', 'facciamo', 'fai', 'fanne', 'segna', 'scrivi', 'voglio', 'vorrei', 'servono', 'serve',
  'grazie', 'eh', 'beh', 'be', 'dai', 'per', 'favore', 'piacere', 'oggi', 'adesso', 'ora', 'stamattina', 'stamani', 'ieri', 'poi', 'li', 'lo']);
const DICE_TUTTI = /^(si )?((sono|e|ne sono) )?(arrivat[oie] )?tutt[oie]( quant[oie])?( arrivat[oie])?$/;
const UNITA_RISPOSTA = { rocche: ['rocche'], etichette: ['etichette', 'rocche'], box: ['box'], chili: ['chili'] };
const GIORNI_PIU_PRESI = 60;
const SCAFFALE_NEL_TESTO = /\b([A-Z]{2}-\d{1,2}(?:-\d{1,2})?)\b/;
const GIA_REGISTRATA = /già stata registrata/;
const TROPPO_TEMPO = new Error('l\'archivio non risponde');

// le parole di una risposta a voce, per confrontarle con le scelte sullo schermo
const VUOTE = new Set(['il', 'lo', 'la', 'i', 'le', 'un', 'una', 'di', 'del', 'della', 'in', 'e', 'per', 'quello', 'quella', 'partita', 'scaffale', 'colore', 'tipo', 'numero', 'si', 'no', 'va', 'aggiungo']);
const suona = t => t.replace(/h/g, '').replace(/y/g, 'i').replace(/k/g, 'c').replace(/(.)\1+/g, '$1');
function gettoni(testo) {
  const numeri = leggiFrase(testo).numeri.filter(n => n.valore !== null).map(n => String(n.valore));
  const parole = norm(testo).split(' ').filter(t => t && !/^\d+$/.test(t) && numeroDa(t) === null && !VUOTE.has(t)).map(suona);
  return [...new Set([...parole, ...numeri])];
}
// davanti al cartello: una correzione del numero è una frase fatta SOLO di queste parole, del numero e della sua unità
// («no, erano cinquanta», «anzi quaranta rocche»). Con qualunque altra parola (un verbo, «il», «tra», «settimane») si chiede.
const PAROLE_CORREZIONE = new Set(['no', 'anzi', 'invece', 'pero', 'erano', 'era', 'sono', 'ne', 'e', 'facciamo', 'metti', 'scusa', 'volevo', 'dire', 'un', 'una']);
const DICE_CORREZIONE = new Set(['no', 'anzi', 'invece', 'pero', 'erano', 'era', 'sono', 'facciamo', 'metti', 'volevo']);
// …e quelle che possono accompagnare un sì che ripete la quantità del cartello («sì, sono trenta»)
const INIZIO_SI = new Set(['si', 'confermo', 'ok', 'okay', 'esatto', 'giusto', 'certo']);
const PAROLE_DEL_SI = new Set([...INIZIO_SI, 'sono', 'erano', 'proprio', 'e']);
// Negli arrivi una frase si legge solo se OGNI sua parola è ammessa: i nomi delle righe, il fornitore, un numero di box,
// e le parole qui sotto. Con qualunque altra parola («domani», «metà», «arriva», «ritardo»…) il programma non spunta niente.
const PAROLE_ARRIVO = new Set(['e', 'sono', 'arrivato', 'arrivata', 'arrivati', 'arrivate', 'ricevuto', 'ricevuta', 'ricevuti', 'ricevute',
  'portato', 'portata', 'portati', 'portate', 'consegnato', 'consegnata', 'consegnati', 'consegnate', 'il', 'lo', 'la', 'i', 'gli', 'le', 'l', 'un', 'una', 'di', 'del', 'della', 'dei', 'delle', 'dello', 'degli', 'da', 'dal', 'dalla',
  'merce', 'ordine', 'filato', 'filati', 'roba', 'materiale', 'anche', 'solo', 'soltanto', 'pure', 'ne', 'ci', 'c', 'mi', 'qui', 'ho', 'abbiamo', 'si', 'ok', 'ecco', 'allora',
  'oggi', 'adesso', 'ora', 'stamattina', 'stamani', 'ieri', 'appena', 'finalmente',
  'tutto', 'tutta', 'tutti', 'tutte', 'box', 'scatola', 'scatole', 'cartone', 'cartoni', 'chili', 'chilo', 'kg', 'chilogrammi']);
// Parole che vanno bene solo quando NON si nomina una riga («è arrivato tutto col corriere», «è arrivato il bancale di Indorama»).
// Accanto al nome di una riga possono dire che non è arrivata («la castagna è col corriere», «la consegna della castagna è oggi») o una
// quantità che non so in box («un pacco di castagna»): lì non si spunta niente.
const SOLO_SENZA_RIGHE = new Set(['pacco', 'pacchi', 'bancale', 'bancali', 'collo', 'colli', 'pallet', 'corriere', 'camion', 'consegna', 'spedizione', 'con', 'col']);
// «ha», «hanno», «stato»: valgono solo dentro «(mi) hanno portato / consegnato», «è stato consegnato» («il corriere ha la castagna» no)
const AUSILIARE = /^(ha|hanno|stat[oaie])$/, PORTATO = /^(portat|consegnat)[oaie]$/;
// Una risposta «nuda»: solo i nomi delle righe con articoli e congiunzioni («la castagna e il verde», «solo il verde»). Con altre parole
// attorno la riga si spunta solo se la frase dice che è arrivata («è arrivata», «ho ricevuto», «c'è», «è qui»): «la castagna oggi» no.
const NUDE = new Set(['e', 'il', 'lo', 'la', 'i', 'gli', 'le', 'l', 'un', 'una', 'di', 'del', 'della', 'dei', 'delle', 'dello', 'degli', 'anche', 'pure', 'solo', 'soltanto', 'si', 'ok',
  'tutto', 'tutta', 'tutti', 'tutte', 'box', 'scatola', 'scatole', 'cartone', 'cartoni', 'chili', 'chilo', 'kg', 'chilogrammi']);
const SEGNO_ARRIVO = /\b(arrivat[oaie]|ricevut[oaie]|portat[oaie]|consegnat[oaie]|qui|c e|ci sono|abbiamo|ho)\b/;
const TRANNE = new Set(['tranne', 'meno', 'eccetto', 'salvo', 'fuorche']);
const uguali = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export function creaDialogo({ stato, azioni, stampa, adesso = () => Date.now(), nome = '', memoria = null, dopoScrittura = async () => {}, attesaMassima = 15000, inViaggio = null }) {
  // Un dubbio trovato nella memoria (lasciato da un'altra scheda, o da prima di ricaricare la pagina) può essere ancora in viaggio:
  // finché è più giovane di questo tempo, «non c'è» non vuol dire «non registrato».
  const TEMPO_IN_VIAGGIO = inViaggio ?? 2 * attesaMassima;
  let passi = [], attesa = null, modo = null, occupato = false, corrente = null;
  let detti = [];                                   // le risposte date a voce dopo la prima frase: finiscono nello storico insieme a lei
  let ultimaLocale = null, memoriaBuona = true;
  let sospesa = null;                               // l'operazione di cui non so l'esito: { azione, chiave, testo, ora, inCorso } (inCorso: l'archivio non ha ancora risposto)
  // Un dubbio che si è chiarito da solo (la risposta arrivata in ritardo, un controllo finito mentre lui faceva altro) e che lui
  // può non aver visto: { chiave, azione, testo, ora, esito: 'registrata' | 'no', detta }. L'inizio lo dice una volta; e se era
  // stata registrata, prima di registrarne un'altra lo ridico e richiedo il Sì.
  let risolta = null;
  const esiti = new Map();                          // chiave → 'registrata' | 'no': com'è finita ogni operazione rimasta in dubbio (vale per tutti i controlli in corso)
  const oraDelSi = new Map();                       // chiave → l'ora del primo Sì: se l'operazione risulta scritta da un tentativo di prima, è quella che si ricorda
  const dette = new Set();                          // i dubbi il cui esito è già comparso sullo schermo
  let mosse = 0;                                    // frasi e tocchi fatti da lui: l'apertura non gli copre lo schermo se nel frattempo si è mosso

  const S = () => stato();
  const attivi = () => (S().prodottiFiniti ?? []).filter(p => !p.eliminato);
  const stessoGiorno = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

  // ── L'ultima operazione di oggi e, se c'è, quella in dubbio: stanno nella memoria del browser.
  //    L'ultima si rilegge ogni volta: con due schede aperte vale l'ultima vera.
  const valida = u => (u && u.ricetta && typeof u.testo === 'string' && Number.isFinite(u.ora) ? u : null);
  const leggiMemoria = () => { const m = memoria.leggi(); return m?.ricetta ? { ultima: m } : (m ?? {}); };     // una volta si salvava solo l'ultima
  function prendiUltima() {
    if (memoria && memoriaBuona) { try { ultimaLocale = valida(leggiMemoria().ultima); } catch { /* illeggibile adesso: resta quella che ho */ } }
    return ultimaLocale && stessoGiorno(ultimaLocale.ora, adesso()) ? ultimaLocale : null;
  }
  const vistaUltima = () => { const u = prendiUltima(); return u ? { testo: u.testo, ora: oraBreve(new Date(u.ora)) } : null; };
  const perMemoria = s => (s ? { azione: s.azione, chiave: s.chiave, testo: s.testo, ora: s.ora } : null);
  const dubbioValido = s => (s && s.azione && typeof s.chiave === 'string' && typeof s.testo === 'string' && Number.isFinite(s.ora) ? s : null);
  // Nella memoria ognuno riscrive solo il suo pezzo (l'ultima operazione, o il proprio dubbio): il resto può averlo scritto
  // un'altra scheda, e si lascia com'è.
  function aggiornaMemoria(cambia) {
    if (!memoria) return;
    try {
      let m; try { m = leggiMemoria(); } catch { m = { ultima: ultimaLocale, sospesa: perMemoria(sospesa) }; }   // illeggibile adesso: scrivo quello che so
      const n = cambia({ ultima: m.ultima ?? null, sospesa: m.sospesa ?? null });
      memoria.scrivi(n.ultima || n.sospesa ? n : null);
    } catch { memoriaBuona = false; }
  }
  function ricorda(testo, ricetta, ora = adesso()) { ultimaLocale = { testo, ora, ricetta }; aggiornaMemoria(m => ({ ...m, ultima: ultimaLocale })); }
  // un'operazione ritrovata o arrivata in ritardo diventa «l'ultima» solo se nel frattempo non ne è stata registrata una più recente (anche da un'altra scheda)
  function ricordaSeUltima(testo, ricetta, ora) { prendiUltima(); if (!ultimaLocale || ultimaLocale.ora <= ora) ricorda(testo, ricetta, ora); }
  function dimentica() { ultimaLocale = null; aggiornaMemoria(m => ({ ...m, ultima: null })); }
  // (togliendo il dubbio, dalla memoria si toglie solo se è proprio il mio: quello di un'altra scheda resta)
  function sospendi(s) {
    const mia = sospesa?.chiave ?? null;
    sospesa = s;
    aggiornaMemoria(m => ({ ...m, sospesa: s ? perMemoria(s) : (m.sospesa && m.sospesa.chiave !== mia ? m.sospesa : null) }));
  }
  // il dubbio di un'altra scheda, scritto nella memoria: prima di registrare lo guardo anch'io
  function dubbioAltrui(chiave) {
    if (!memoria || !memoriaBuona) return null;
    try { const s = dubbioValido(leggiMemoria().sospesa); return s && s.chiave !== chiave && s.chiave !== sospesa?.chiave && !esiti.has(s.chiave) ? s : null; } catch { return null; }
  }
  // Il dubbio è finito: mi segno com'è andata (lo leggono anche gli altri controlli in corso), lo tolgo e, se era stata
  // registrata, la ricordo come ultima con l'ora del suo Sì.
  function chiarita(s, esito, ricetta) {
    esiti.set(s.chiave, esito);
    if (sospesa?.chiave === s.chiave) sospendi(null);
    if (esito === 'registrata' && ricetta) ricordaSeUltima(s.testo, ricetta, s.ora);
  }
  const daDireDopo = (s, esito) => { if (!dette.has(s.chiave)) risolta = { chiave: s.chiave, azione: s.azione, testo: s.testo, ora: s.ora, esito, detta: false }; };
  // l'esito di un dubbio è comparso sullo schermo. Se era stata registrata me lo tengo ancora un po': se rifà proprio quell'operazione
  // subito dopo, prima chiedo (può non aver letto, o credere che non fosse andata)
  function segnaDetta(s, esito) {
    dette.add(s.chiave);
    risolta = esito === 'registrata' ? { chiave: s.chiave, azione: s.azione, testo: s.testo, ora: s.ora, esito, detta: true } : (risolta?.chiave === s.chiave ? null : risolta);
  }
  const RIPETE_ENTRO = 10 * 60000;                  // …ma solo per poco: ore dopo, lo stesso carico è un carico nuovo come tanti
  const impronta = u => `${u.ora}·${JSON.stringify(u.ricetta)}`;        // per riconoscere «l'ultima» non basta l'ora: due operazioni possono avere lo stesso istante
  // pagina riaperta con un'operazione rimasta in dubbio: la ritrovo, e la chiarisco prima di ogni altra cosa
  try {
    const s = memoria ? dubbioValido(leggiMemoria().sospesa) : null;
    if (s) sospesa = { ...s, inCorso: false, adottato: true };
  } catch { /* memoria illeggibile: si parte senza */ }

  // ── Mattoni delle scene
  function P(testo, fn, extra = {}) { passi.push(fn); return { id: passi.length - 1, testo, sotto: extra.sotto ?? '', stile: extra.stile ?? 'neutro', ...(extra.soloTocco ? { soloTocco: true } : {}) }; }
  function nuova() { passi = []; attesa = null; }
  const vistaDubbio = () => (sospesa ? { testo: sospesa.testo, ora: oraBreve(new Date(sospesa.ora)) } : null);
  function scena(o) { corrente = { indietro: true, sotto: '', pulsanti: [], ...o, ultima: vistaUltima(), dubbio: vistaDubbio() }; return corrente; }
  function ripeti(dire, sotto) { corrente = { ...corrente, dire, sotto: sotto ?? corrente.sotto, ultima: vistaUltima(), dubbio: vistaDubbio() }; return corrente; }
  const casaP = () => P('Torna all\'inizio', () => inizio(), { stile: 'blu' });
  // una scena di arrivo: l'operazione è finita, il pulsante grande scelto prima non vale più
  function finale(dire, sotto = '', extra = {}) { nuova(); modo = null; return scena({ tipo: 'scelte', dire, sotto, pulsanti: [casaP()], ...extra }); }
  // domanda con più risposte: si tocca, o si dice («la sedici», «blu», «sì»). Le voci «soloTocco» non si scelgono a voce.
  function scelte(dire, sotto, opzioni, extra = {}) {
    nuova();
    attesa = { tipo: 'scegli', opzioni };
    return scena({ tipo: 'scelte', dire, sotto: sotto ?? '', pulsanti: opzioni.map(o => P(o.testo, o.fn, { sotto: o.sotto, stile: o.stile, soloTocco: o.soloTocco })), ...extra });
  }
  const base = (op, frase = '', quantita = null) => conScelta(daFuori({ op, quantita }, frase), { op, opOk: true });
  const storico = frase => [frase, ...detti].filter(Boolean).join(' / ');

  // ── Inizio
  function inizio(dire, sotto) {
    nuova(); modo = null; detti = [];
    if (dire === undefined && risolta && !risolta.detta) {
      const r = risolta, quale = `${r.testo}, delle ${oraBreve(new Date(r.ora))}`;
      segnaDetta(r, r.esito);
      dire = r.esito === 'no' ? 'L\'operazione di prima non era stata registrata.' : 'L\'operazione di prima era stata registrata.';
      sotto = r.esito === 'no' ? `Era: ${quale}. Se serve, rifalla.` : `Era: ${quale}. La trovi qui sotto, come ultima cosa fatta.`;
    }
    const h = new Date(adesso()).getHours();
    const saluto = h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
    const tasto = (titolo, sottoT, classe, ico, fn) => ({ ...P(titolo, fn), sotto: sottoT, classe, ico });
    return scena({ tipo: 'inizio', indietro: false,
      dire: dire ?? `${saluto}${nome ? ' ' + nome : ''}, cosa vuoi fare?`,
      sotto: sotto ?? 'Tocca un pulsante, oppure scrivilo o dillo a voce qui sotto.',
      tasti: [
        tasto('Caricare rocche', 'Ho prodotto delle rocche', 'carico', '📦', () => guidaRocche('carico_rocche')),
        tasto('Prendo filato', 'Prendo un box di filato per produrre', 'prelievo', '🧵', () => guidaFilato('prelievo_filato')),
        tasto('È arrivata merce', 'Spunto un ordine in arrivo', 'arrivo', '🚚', () => flussoArrivo()),
        tasto('Etichette', 'Stampo le etichette col codice a barre', 'etichette', '🏷️', () => guidaRocche('etichette')),
      ],
      domande: domandePronte() });
  }
  const domandePronte = () => [
    P('Cosa sta finendo?', () => rispondi({ quale: 'finendo' })),
    P('Cosa metto in produzione?', () => rispondi({ quale: 'produrre' })),
    P('Cosa deve arrivare?', () => rispondi({ quale: 'arrivare' })),
  ];

  // ── Percorso a tocchi: tipo → colore (rocche), fornitore → filato
  function guidaRocche(op) {
    detti = [];
    const tipi = [...new Set(attivi().map(p => p.nome))].sort(alfabetico);
    if (!tipi.length) return finale('In magazzino non c\'è nessun prodotto.');
    const r = scelte(op === 'etichette' ? 'Di quale prodotto stampo le etichette?' : 'Quale prodotto hai fatto?', 'Tocca il tipo, oppure dimmi tipo e colore.',
      tipi.map(t => { const n = new Set(attivi().filter(p => p.nome === t).map(p => p.colore)).size; return { testo: t, sotto: n === 1 ? '1 colore' : `${n} colori`, fn: () => guidaColori(op, t) }; }));
    modo = op;
    return r;
  }
  function guidaColori(op, tipo) {
    const colori = [...new Set(attivi().filter(p => p.nome === tipo).map(p => p.colore))].sort(alfabetico);
    const scegli = c => vai(conScelta(base(op), { prodotto: { nome: tipo, colore: c } }));
    if (colori.length === 1) { modo = op; return scegli(colori[0]); }
    const r = scelte(`${tipo}: quale colore?`, 'Tocca il colore, oppure dimmelo.', colori.map(c => ({ testo: c, fn: () => scegli(c) })), { fitte: colori.length > 12 });
    modo = op;
    return r;
  }
  const filatiPer = op => (S().prodotti ?? []).filter(m => (op === 'prelievo_filato' ? (m.quantitaDisponibile ?? 0) > 0 : true));
  const voceFilato = (op, m) => ({ testo: nomeMP(m), sotto: `codice ${m.codice ?? '—'} · ${m.quantitaDisponibile ?? 0} box${m.congelato ? ' · congelato' : ''}`, fn: () => vai(conScelta(base(op), { idMP: m.id })) });
  function guidaFilato(op) {
    detti = [];
    const tutti = filatiPer(op);
    if (!tutti.length) return finale(op === 'prelievo_filato' ? 'In magazzino non c\'è filato da prendere.' : 'Non c\'è nessun filato in elenco.');
    const domanda = op === 'prelievo_filato' ? 'Quale filato prendi?' : op === 'ordine_filato' ? 'Quale filato hai ordinato?' : 'Quale filato carichi?';
    const fornitori = [...new Set(tutti.map(m => m.idFornitore ?? '—'))].sort(alfabetico);
    const perFornitore = fornitori.map(f => { const n = tutti.filter(m => (m.idFornitore ?? '—') === f).length; return { testo: f, sotto: n === 1 ? '1 filato' : `${n} filati`, fn: () => guidaFilatiDi(op, f) }; });
    if (fornitori.length === 1) return guidaFilatiDi(op, fornitori[0]);
    // i più presi negli ultimi due mesi, per non cercarli ogni volta. Si scelgono solo col tocco: a voce «nero» vale per
    // tutti i neri del magazzino, non solo per quello che è tra i più presi.
    const dal = adesso() - GIORNI_PIU_PRESI * 86400000, conta = new Map();
    if (op === 'prelievo_filato') for (const m of S().movimentiMP ?? []) {
      const t = m.timestamp?.toMillis ? m.timestamp.toMillis() : new Date(m.timestamp ?? NaN).getTime();
      if (m.tipo === 'prelievo' && !m.annullato && t >= dal) conta.set(m.idProdotto, (conta.get(m.idProdotto) ?? 0) + 1);
    }
    const soliti = tutti.filter(m => conta.has(m.id)).sort((a, b) => conta.get(b.id) - conta.get(a.id) || alfabetico(a.nome, b.nome)).slice(0, 6).map(m => ({ ...voceFilato(op, m), soloTocco: true }));
    const r = scelte(domanda, 'Tocca il fornitore, oppure dimmi colore e fornitore.', [...soliti, ...perFornitore],
      soliti.length ? { gruppi: [{ titolo: 'I più presi', quanti: soliti.length }, { titolo: 'Tutti, per fornitore', quanti: perFornitore.length }] } : {});
    modo = op;
    return r;
  }
  function guidaFilatiDi(op, fornitore) {
    const suoi = filatiPer(op).filter(m => (m.idFornitore ?? '—') === fornitore).sort((a, b) => alfabetico(a.nome, b.nome));
    const r = scelte(`${fornitore}: quale filato?`, 'Tocca il colore, oppure dimmelo.', suoi.map(m => voceFilato(op, m)), { fitte: suoi.length > 12 });
    modo = op;
    return r;
  }

  // ── Dalla proposta alla scena: decide tutto valuta()
  // senzaOrdine: ha già detto che quel filato lo carica a parte, fuori dall'ordine in arrivo
  function vai(proposta, senzaOrdine = false) {
    const e = valuta(proposta, S());
    switch (e.esito) {
      case 'conferma': {
        const mostra = () => cartello(e, { seMolto: () => vai(conScelta(e.proposta, { sicuro: true }), true), frase: e.proposta.frase ?? '',
          correggi: n => vai(conScelta(e.proposta, { quantita: n }), true) });
        // Un filato caricato a mano mentre è in un ordine in arrivo: quasi sempre è proprio quella merce, e caricata qui
        // si conterebbe due volte (qui, e poi di nuovo quando si chiude l'ordine). Prima lo chiedo.
        const o = e.azione.tipo === 'carico_filato' && !senzaOrdine ? ordiniInArrivo(S()).find(x => (x.prodotti ?? []).some(l => !l.ricevuto && l.idProdotto === e.azione.idMP)) : null;
        if (o) return scelte(`${e.cartello.nome} è in un ordine in arrivo. È quella merce?`, 'Se è la merce dell\'ordine la segno arrivata lì: così entra in magazzino una volta sola.', [
          { testo: 'Sì, apro l\'ordine', sotto: 'segno le righe arrivate', fn: () => flussoArrivo(o.id, '', [], { vuota: true }) },
          { testo: 'No, la carico a parte', sotto: 'l\'ordine resta in arrivo', fn: mostra }]);
        return mostra();
      }
      case 'scegli': {
        const r = scelte(e.domanda, e.sotto ?? '', e.opzioni.map(o => ({ testo: o.testo, sotto: o.sotto, fn: () => vai(o.proposta) })));
        attesa.proposta = proposta;                  // serve se dice uno scaffale che non è tra le scelte
        return r;
      }
      case 'numero':   return chiediNumero(e.domanda, n => vai(conScelta(e.proposta, { quantita: n })), e.unita ?? 'rocche');
      case 'scaffale': nuova(); attesa = { tipo: 'scaffale', ok: s => vai(conScelta(e.proposta, { scaffale: s })) };
        return scena({ tipo: 'scaffale', dire: e.domanda, sotto: e.sotto ?? 'Dimmi le due lettere e il numero, per esempio «A B 11», oppure toccali qui sotto.' });
      case 'partita':  nuova(); attesa = { tipo: 'partita', ok: t => vai(conScelta(e.proposta, { partita: t })) };
        return scena({ tipo: 'partita', dire: e.domanda, sotto: 'Dimmi o scrivi il numero della partita, oppure usa i tasti.' });
      case 'rifiuto':  nuova();
        return scena({ tipo: 'scelte', tono: 'errore', dire: e.dire, sotto: e.sotto ?? '', pulsanti: [
          ...(e.motivo === 'numero' ? [P('Cambio il numero', () => chiediNumero('Dimmi il numero giusto.', n => vai(conScelta(proposta, { quantita: n })), e.unita ?? (proposta.op === 'etichette' ? 'etichette' : proposta.op === 'carico_rocche' ? 'rocche' : 'box')))] : []), casaP()] });
      case 'non_trovato': return nonTrovato(e.cosa, proposta);
      case 'palmare':  return finale('Le rocche si prelevano col palmare.', 'Ti dice lui cosa prendere e in quale scaffale: qui non registro niente.');
      case 'arrivo':   return flussoArrivo(e.idOrdine, proposta.frase ?? '');
      case 'annulla':  return chiediAnnulla();
      case 'niente':   return inizio('Va bene, non registro niente.', 'Dimmi di nuovo cosa vuoi fare.');
      default:         return nonTrovato('operazione', proposta);
    }
  }
  function nonTrovato(cosa, p) {
    nuova();
    const op = p?.op, pulsanti = [];
    const dire = cosa === 'filato' ? 'Non ho capito quale filato.' : cosa === 'prodotto' ? 'Non ho capito quale prodotto.' : cosa === 'ordine' ? 'Non trovo più questo ordine.' : 'Non ho capito cosa vuoi fare.';
    if (cosa === 'prodotto' && (op === 'carico_rocche' || op === 'etichette')) { pulsanti.push(P('Scelgo dall\'elenco', () => guidaRocche(op))); modo = op; }
    if (cosa === 'filato' && NOME_OP[op]) { pulsanti.push(P('Scelgo dall\'elenco', () => guidaFilato(op))); modo = op; }
    pulsanti.push(casaP());
    return scena({ tipo: 'scelte', dire, sotto: 'Riprova con altre parole, oppure scegli dall\'elenco.', sentito: p?.frase ?? '', pulsanti });
  }
  // «tutti»: quando la risposta più comune è un numero che il programma sa già (i chili ordinati), c'è un pulsante che lo dice,
  // e a voce vale «tutti», «sono arrivati tutti». Il numero resta una risposta sua: senza tocco o parola non si dà per buono.
  function chiediNumero(dire, ok, unita = 'rocche', sotto, tutti = null) {
    nuova();
    attesa = { tipo: 'numero', ok, unita, tutti };
    return scena({ tipo: 'numero', dire, sotto: sotto ?? 'Dillo, scrivilo, oppure usa i tasti.', titolo: TITOLO_NUMERO[unita] ?? 'Quantità',
      pulsanti: tutti != null ? [P(`Tutti e ${tutti}`, () => ok(tutti), { stile: 'si' })] : [] });
  }

  // ── Il cartello: ecco cosa ho capito. Si registra solo dopo il Sì.
  // I numeri che, detti lì davanti senza unità, NON possono essere la quantità nuova: le partite e gli scaffali di quel
  // prodotto, il codice del filato.
  function numeriVietati(e) {
    const a = e.azione, c = e.cartello, vietati = new Set();
    const sua = attivi().find(p => p.id === (a.idPF ?? a.idModello));
    if (sua) for (const r of attivi().filter(x => x.nome === sua.nome && x.colore === sua.colore))
      for (const v of [senzaZeri(cifrePartita(r.partita)), ...cifreDi(r.ubicazione)]) if (v) vietati.add(v);
    for (const v of [senzaZeri(cifrePartita(c.partita ?? '')), senzaZeri(cifrePartita(a.partita ?? '')), ...cifreDi(c.scaffale), ...cifreDi(c.codice)]) if (v) vietati.add(v);
    return vietati;
  }
  function cartello(e, { seMolto, frase = '', seNo = null, correggi = null, arrivo = false }) {
    nuova();
    const chiave = nuovaChiave(), c = e.cartello;
    const si = () => (c.molto ? seMolto() : registra(e, chiave, storico(frase)));
    const no = seNo ?? (() => inizio('Va bene, non registro niente.', 'Dimmi di nuovo cosa vuoi fare.'));
    attesa = { tipo: 'conferma', si, no, correggi, arrivo, op: e.proposta?.op ?? null, unita: c.unita, quanti: c.quanti ?? null, vietati: numeriVietati(e) };
    return scena({ tipo: 'cartello', dire: c.dire, sotto: c.sotto ?? '', cartello: c,
      pulsanti: [P(c.molto ? 'Sì, sono sicuro' : 'SÌ, CONFERMO', si, { stile: 'si' }), P('NO, SBAGLIATO', no, { stile: 'no' })] });
  }
  function testoUltima(e) {
    const a = e.azione, c = e.cartello;
    if (a.tipo === 'arrivo') return `arrivo ${c.nome}: ${c.righe.map(x => x.nome).join(', ')}`;
    if (a.tipo === 'ordine_filato') return `ordine di ${a.quantita} ${c.unita} · ${c.nome}`;
    if (a.tipo === 'prelievo_filato') return `${a.quantita === 1 ? 'preso 1 box' : `presi ${a.quantita} box`} · ${c.nome}`;
    if (a.tipo === 'carico_filato') return `${a.quantita === 1 ? 'caricato 1 box' : `caricati ${a.quantita} box`} · ${c.nome}`;
    return `carico di ${a.quantita} rocche · ${c.nome}`;
  }
  // aspetta l'archivio, ma non per sempre. Se la risposta (o il rifiuto) arriva dopo il tempo massimo, lo riceve chi ha chiamato.
  function conTempo(promessa, seTardi, seRifiutoTardi) {
    let timer, scaduta = false;
    const limite = new Promise((_, no) => { timer = setTimeout(() => { scaduta = true; no(TROPPO_TEMPO); }, attesaMassima); });
    promessa.then(r => { if (scaduta) seTardi?.(r); }, err => { if (scaduta) seRifiutoTardi?.(err); });
    return Promise.race([promessa, limite]).finally(() => clearTimeout(timer));
  }
  // L'operazione in dubbio: 'registrata' (la ricordo come ultima, con la sua ora), 'no' (non c'è), 'niente' (non ce n'erano),
  // oppure null se ancora non si può sapere. Finché è null non si registra altro e non si annulla niente.
  async function chiarisci() {
    const s = sospesa;
    if (!s) return 'niente';
    try {
      const v = await conTempo(azioni.recupera(s.azione, s.chiave));
      if (esiti.has(s.chiave)) return esiti.get(s.chiave);                  // nel frattempo l'ha chiarita un altro controllo, o la risposta arrivata in ritardo: vale quell'esito
      if (v) { chiarita(s, 'registrata', v.annulla); return 'registrata'; }
      if (s.inCorso || (s.adottato && adesso() - s.ora < TEMPO_IN_VIAGGIO)) return null;   // non c'è ancora, ma può ancora arrivare
      chiarita(s, 'no');
      return 'no';
    } catch { return esiti.get(s.chiave) ?? null; }
  }
  function daChiarire() {
    nuova(); modo = null;
    const s = sospesa;
    const controlla = async () => {
      const x0 = await chiarisci();
      if (x0 === null) return daChiarire();
      // 'niente': nel frattempo il dubbio si è chiarito da solo (la risposta arrivata in ritardo). Com'è finito lo so, e lo dico qui.
      const x = x0 === 'niente' && s ? (esiti.get(s.chiave) ?? 'niente') : x0;
      if (s && x !== 'niente') segnaDetta(s, x);
      return inizio(x === 'registrata' ? 'Era stata registrata.' : x === 'no' ? 'Non era stata registrata.' : 'Adesso è tutto a posto.',
        x === 'no' ? 'Adesso ridimmi quello che volevi fare.' : 'Qui sotto c\'è l\'ultima cosa fatta. Adesso ridimmi quello che volevi fare.');
    };
    return scena({ tipo: 'scelte', tono: 'errore', dire: 'Prima devo capire se l\'operazione di prima è stata registrata.',
      sotto: `${s ? `«${s.testo}», delle ${oraBreve(new Date(s.ora))}: ` : ''}il magazzino non ha ancora risposto. Aspetta un momento e tocca «Controlla»; se non si sblocca, ricarica la pagina.`,
      pulsanti: [P('Controlla', controlla, { stile: 'blu' }), casaP()] });
  }
  function eraRegistrata(s, e, chiave, frase) {
    nuova(); modo = null;
    dette.add(s.chiave); if (risolta?.chiave === s.chiave) risolta = null;
    const si = () => registra(e, chiave, frase), no = () => inizio('Va bene, non registro altro.', 'Qui sotto c\'è l\'ultima cosa fatta.');
    attesa = { tipo: 'conferma', si, no };
    return scena({ tipo: 'scelte', tono: 'errore', dire: `L'operazione di prima era stata registrata: ${s.testo}, delle ${oraBreve(new Date(s.ora))}.`, sotto: 'Vuoi registrare anche questa?',
      pulsanti: [P('Sì, registra anche questa', si, { stile: 'si' }), P('No, basta quella', no, { stile: 'no' })] });
  }
  // All'apertura della pagina: se era rimasta un'operazione in dubbio la chiarisco subito e lo dico. Ritorna la scena da
  // mostrare, oppure null se non c'è niente da dire.
  async function apertura() {
    const s = sospesa;
    if (!s) return null;
    const prima = mosse;
    const x = await chiarisci(), quale = `${s.testo}, delle ${oraBreve(new Date(s.ora))}`;
    // se nel frattempo lui ha già cominciato a fare altro non gli copro lo schermo: l'esito glielo dice la scena che ha
    // davanti (se sta registrando) oppure il prossimo inizio
    if (mosse !== prima) { if (x === 'registrata' || x === 'no') daDireDopo(s, x); return null; }
    if (x === null) return daChiarire();
    if (x !== 'niente') segnaDetta(s, x);
    return inizio(x === 'no' ? 'L\'operazione rimasta in dubbio non era stata registrata.' : 'L\'operazione rimasta in dubbio era stata registrata.',
      x === 'no' ? `Era: ${quale}. Se serve, rifalla.` : `Era: ${quale}. La trovi qui sotto, come ultima cosa fatta.`);
  }
  async function registra(e, chiave, frase) {
    if (occupato) return corrente;
    occupato = true;
    try {
      const a = e.azione;
      if (a.tipo === 'etichette') {
        const riga = attivi().find(p => p.id === a.idPF);
        return riga ? stampaEtichette(riga, a.quantita, true) : finale('Non trovo più questo prodotto.', '', { tono: 'errore' });
      }
      // una sola operazione in dubbio per volta: prima di registrarne un'altra si chiarisce quella. E se risulta registrata
      // lo dico e richiedo il Sì: può darsi che stia ripetendo proprio quella, credendo che non fosse andata.
      // Lo stesso vale per un dubbio che si è chiarito da solo senza che nessuna scena lo dicesse (la risposta arrivata in
      // ritardo): se non l'ha ancora visto, o se sta rifacendo proprio quell'operazione.
      if (risolta?.esito === 'registrata' && risolta.chiave !== chiave && (!risolta.detta || (adesso() - risolta.ora < RIPETE_ENTRO && JSON.stringify(risolta.azione) === JSON.stringify(a))))
        return eraRegistrata(risolta, e, chiave, frase);
      if (sospesa && sospesa.chiave !== chiave) {
        const s = sospesa, x = await chiarisci();
        if (x === null) return daChiarire();
        if (x === 'registrata') return eraRegistrata(s, e, chiave, frase);
        if (x === 'no') daDireDopo(s, 'no');
      } else if (!sospesa) {
        // …e per il dubbio lasciato nella memoria da un'altra scheda: se risulta registrato lo dico e richiedo il Sì (dalla
        // memoria non lo tolgo: lo chiarirà la sua scheda)
        const s = dubbioAltrui(chiave);
        const v = s ? await conTempo(azioni.recupera(s.azione, s.chiave)).catch(() => undefined) : undefined;
        if (v) { esiti.set(s.chiave, 'registrata'); ricordaSeUltima(s.testo, v.annulla, s.ora); return eraRegistrata(s, e, chiave, frase); }
        if (s && v === null) {
          // non c'è. Se è giovane può essere ancora in viaggio dall'altra scheda: lo prendo in carico e prima si capisce.
          // Se è vecchio non è mai stato scritto: me lo segno e non lo riguardo più a ogni registrazione.
          if (adesso() - s.ora < TEMPO_IN_VIAGGIO) { sospesa = { ...s, inCorso: false, adottato: true }; return daChiarire(); }
          esiti.set(s.chiave, 'no');
        }
      }
      // l'ora che si ricorda: quella di questo tentativo se è lui a scrivere; quella del primo Sì se l'operazione risulta
      // già scritta da un tentativo di prima (un «Riprova» che trova «già registrata»)
      const testo = testoUltima(e), ora = adesso();
      if (!oraDelSi.has(chiave)) oraDelSi.set(chiave, ora);
      const mia = { azione: a, chiave, testo, ora };
      let trovata = false;
      // il rifiuto arrivato in ritardo: se è un nostro «no» non ha scritto niente; se è «già registrata» o un errore
      // dell'archivio il dubbio resta, ma adesso si può chiarire leggendo
      const chiusa = err => {
        if (sospesa?.chiave !== chiave || esiti.has(chiave)) return;
        if (GIA_REGISTRATA.test(err?.message ?? '') || err?.code) sospesa.inCorso = false; else { chiarita(mia, 'no'); daDireDopo(mia, 'no'); }
      };
      // la risposta arrivata in ritardo: è registrata. Nessuna scena lo dice in quel momento, quindi me lo segno per dirlo.
      const arrivataTardi = tardi => { if (!esiti.has(chiave)) { chiarita(mia, 'registrata', tardi.annulla); daDireDopo(mia, 'registrata'); } };
      let r;
      try { r = await conTempo(azioni.esegui(a, frase, chiave), arrivataTardi, chiusa); }
      catch (err) {
        if (err === TROPPO_TEMPO) { sospendi({ azione: a, chiave, testo, ora, inCorso: true }); return nonSo(e, chiave, frase); }
        // «già registrata» (un Riprova dopo una risposta persa) o un errore dell'archivio: può darsi che abbia scritto.
        // La cerco con la stessa chiave: se c'è, è fatta. Un nostro rifiuto invece non ha scritto niente.
        const forse = GIA_REGISTRATA.test(err?.message ?? '') || !!err?.code;
        if (!forse) throw err;
        r = await conTempo(azioni.recupera(a, chiave)).catch(() => null);
        if (!r) { if (err?.code) sospendi({ azione: a, chiave, testo, ora, inCorso: false }); throw err; }
        trovata = true;
      }
      // fatta, e lo vede adesso: se era rimasta in dubbio (un «Riprova») il dubbio è finito
      const eraInDubbio = sospesa?.chiave === chiave || esiti.has(chiave);
      esiti.set(chiave, 'registrata'); dette.add(chiave);
      if (sospesa?.chiave === chiave) sospendi(null);
      if (risolta?.chiave === chiave || risolta?.detta) risolta = null;        // l'ha vista, e nel frattempo ha registrato altro: non serve più
      const quando = trovata ? oraDelSi.get(chiave) : ora;
      if (eraInDubbio || trovata) ricordaSeUltima(testo, r.annulla, quando); else ricorda(testo, r.annulla, quando);
      await dopoScrittura();
      return fatto(e, r);
    } catch (err) {
      return errore(err, () => registra(e, chiave, frase));
    } finally {
      occupato = false;
    }
  }
  function nonSo(e, chiave, frase) {
    nuova(); modo = null;
    return scena({ tipo: 'scelte', tono: 'errore', dire: 'Non so se ho registrato.', sotto: 'Il magazzino non risponde. Aspetta un momento, poi tocca «Controlla».',
      pulsanti: [P('Controlla', () => controlla(e, chiave, frase), { stile: 'blu' }), casaP()] });
  }
  async function controlla(e, chiave, frase) {
    if (occupato) return corrente;
    occupato = true;
    try {
      const r = await conTempo(azioni.recupera(e.azione, chiave));
      if (r) {
        // se l'aveva già chiarita la risposta arrivata in ritardo, l'ultima è già a posto (con l'ora del Sì): non la tocco
        if (esiti.get(chiave) !== 'registrata') chiarita({ chiave, testo: testoUltima(e), ora: sospesa?.chiave === chiave ? sospesa.ora : (oraDelSi.get(chiave) ?? adesso()) }, 'registrata', r.annulla);
        dette.add(chiave); if (risolta?.chiave === chiave) risolta = null;       // lo vede adesso: «Fatto»
        await dopoScrittura();
        return fatto(e, r);
      }
      nuova();
      return scena({ tipo: 'scelte', tono: 'errore', dire: 'Non risulta registrato.', sotto: 'Puoi riprovare: anche riprovando, non registro due volte.',
        pulsanti: [P('Riprova', () => registra(e, chiave, frase), { stile: 'blu' }), casaP()] });
    } catch {
      return nonSo(e, chiave, frase);
    } finally {
      occupato = false;
    }
  }
  function fatto(e, r) {
    const a = e.azione, c = e.cartello;
    modo = null;
    if (a.tipo === 'carico_rocche' || a.tipo === 'carico_rocche_nuova_riga') {
      const modello = attivi().find(p => p.id === (a.idPF ?? a.idModello)) ?? {};
      const riga = a.tipo === 'carico_rocche' ? modello : { ...modello, id: r.idPF, partita: a.partita ?? '', ubicazione: a.ubicazione ?? '' };
      if (!riga.nome || !descrizioneDi(riga.nome)) return finale('Fatto.', `${c.nome}: adesso ${r.dopo} rocche.`);
      nuova();
      const si = () => stampaEtichette(riga, a.quantita);
      attesa = { tipo: 'conferma', si, no: () => inizio(), appenaFatto: true };      // qui «ho sbagliato» parla del carico appena registrato
      return scena({ tipo: 'scelte', dire: `Fatto. Stampo le etichette di ${c.nome}?`, sotto: `Adesso in magazzino: ${r.dopo} rocche.`, pulsanti: [
        P(`Sì, ${a.quantita} etichette`, si, { stile: 'si', sotto: 'una per rocca' }),
        P('Un altro numero', () => chiediNumero('Quante etichette?', n => stampaEtichette(riga, n), 'etichette')),
        P('No, grazie', () => inizio())] });
    }
    if (a.tipo === 'prelievo_filato' || a.tipo === 'carico_filato') return finale('Fatto.', `${c.nome}: adesso ${r.dopo === 1 ? 'c\'è 1 box' : `ci sono ${r.dopo} box`}.`);
    if (a.tipo === 'arrivo') return finale(c.restano.length ? `Caricato. Resta da arrivare: ${c.restano.join(', ')}.` : 'Caricato tutto. L\'ordine è chiuso.', r.righe.map(x => (x.chili != null ? `${maiuscole(x.nome)}: ${x.chili} chili in ${x.box} box` : `${maiuscole(x.nome)}: ${x.box} box`)).join(' · '));
    return finale('Segnato.', 'Lo ritrovi in «È arrivata merce» quando arriva.');
  }
  function errore(err, riprova) {
    nuova(); modo = null;
    const nostro = err instanceof Error && !err.code;          // le frasi delle nostre scritture sono già scritte per lui; quelle dell'archivio no
    const dire = nostro ? err.message : 'Non sono riuscito a registrare.';
    if (/già stata annullata/.test(dire)) dimentica();
    return scena({ tipo: 'scelte', tono: 'errore', dire, sotto: nostro ? '' : 'Controlla il collegamento a internet e riprova: anche riprovando, non registro due volte.',
      pulsanti: [...(!nostro && riprova ? [P('Riprova', riprova, { stile: 'blu' })] : []), casaP()] });
  }

  // ── Etichette (non scrivono niente: le stampa la pagina)
  const descrizioneDi = nomeTipo => { const d = S().descrizioni ?? {}; const k = Object.keys(d).find(x => x.trim().toLowerCase() === String(nomeTipo).trim().toLowerCase()); return k ? d[k] : null; };
  function stampaEtichette(riga, n, sicuro = false) {
    const descrizione = descrizioneDi(riga.nome);
    if (!descrizione) return finale(`Per ${riga.nome} manca la descrizione da stampare sull'etichetta.`, 'Si aggiunge dal Menu completo: Catalogo, Descrizioni Tipologie.', { tono: 'errore' });
    const richiedi = () => chiediNumero('Quante etichette?', x => stampaEtichette(riga, x), 'etichette');
    if (!Number.isInteger(n) || n < 1) return richiedi();
    if (n >= LIMITI.etichetteImpossibile) { nuova(); return scena({ tipo: 'scelte', tono: 'errore', dire: `${n} etichette sono troppe.`, sotto: 'Ridimmi il numero.', pulsanti: [P('Cambio il numero', richiedi), casaP()] }); }
    if (n > LIMITI.etichetteSolito && !sicuro) {
      nuova();
      const si = () => stampaEtichette(riga, n, true);
      attesa = { tipo: 'conferma', si, no: () => inizio() };
      return scena({ tipo: 'scelte', dire: `${n} etichette sono molte. Sei sicuro?`, pulsanti: [P('Sì, sono sicuro', si, { stile: 'si' }), P('No', () => inizio(), { stile: 'no' })] });
    }
    try { stampa({ riga, descrizione, quante: n }); }
    catch { return finale('Non riesco a stampare.', 'Controlla la stampante e riprova.', { tono: 'errore' }); }
    return finale(`In stampa ${n === 1 ? '1 etichetta' : `${n} etichette`} di ${nomePF(riga)}.`, 'Controlla che nella stampante ci siano le etichette.');
  }

  // ── È arrivata merce: l'ordine c'è già, lui spunta le righe
  // A voce si legge solo quello che è chiaro. Una frase vale solo se ogni sua parola è ammessa (PAROLE_ARRIVO, i nomi
  // delle righe, il fornitore, un numero di box) più le poche parole proprie di una di queste forme:
  //  · 'tutte'   nessuna riga nominata: «è arrivato Indorama», «è arrivato tutto»
  //  · 'righe'   – solo righe nominate: «è arrivata la castagna» → quelle e solo quelle (con una riga sola e i box detti,
  //                anche i box: «sono arrivati due box di castagna»);
  //              – «tutto tranne / meno / eccetto / a parte X» → tutte meno X;
  //              – «manca X» in testa alla frase, anche con «il resto è arrivato», e «… ma manca X» → tutte meno X;
  //              – «X ma non Y», «X e non Y» → X sì, Y no, le altre no;
  //              – una riga sola con «non è arrivata» → tutte meno quella.
  //  · 'dubbio'  tutto il resto (una parola in più, un punto di domanda, due righe che non si distinguono): all'apertura
  //              non si spunta NIENTE, con la lista aperta non cambia niente.
  //  · 'niente'  «non è arrivato niente».
  // In 'righe': si/no = righe da spuntare/togliere; altre = cosa fare delle altre all'apertura ('si'/'no');
  // tuttoIlResto = l'ha detto lui («tutto», «il resto»): vale anche con la lista già aperta.
  // L'errore possibile deve restare sempre «non arrivata»: quello che non carica niente.
  const paroleNome = s => norm(s).split(' ').filter(x => x.length > 1).map(suona);
  // i modi di dire una riga: il nome, quello tra parentesi, tutti e due di fila («CASTAGNA (CAFFE')»: castagna, caffè, castagna caffè)
  function modiDi(r) {
    const nome = String(r.mp.nome ?? ''), fuori = paroleNome(nome.replace(/\([^)]*\)/g, ' ')), dentro = [...nome.matchAll(/\(([^)]*)\)/g)].map(m => paroleNome(m[1])).filter(x => x.length);
    return [fuori, ...dentro, ...dentro.map(d => [...fuori, ...d])].filter(x => x.length);
  }
  // Le righe nominate, una parola dopo l'altra: in ogni punto vale il nome più lungo («verde acqua» non è «verde»; ma in
  // «il verde e il verde acqua» ci sono tutte e due). Se in un punto due righe diverse tornano uguali, non si distinguono.
  function menzioni(w, righe) {
    const s = w.map(suona), modi = righe.map(r => ({ r, modi: modiDi(r) })), lista = [];
    let confuse = false;
    for (let i = 0; i < s.length;) {
      let lungo = 0, chi = new Set();
      for (const m of modi) for (const modo of m.modi) if (uguali(s.slice(i, i + modo.length), modo)) {
        if (modo.length > lungo) { lungo = modo.length; chi = new Set([m.r]); } else if (modo.length === lungo) chi.add(m.r);
      }
      if (!lungo) { i++; continue; }
      if (chi.size > 1) confuse = true; else lista.push({ r: [...chi][0], i, n: lungo });
      i += lungo;
    }
    return { lista, confuse };
  }
  function leggiArrivo(testo, righe, fornitore = '') {
    if (/^non e (ancora )?arrivato (ancora )?(niente|nulla)$/.test(norm(testo))) return { tipo: 'niente' };
    const nonMancaNiente = /\bnon manca (niente|nulla)\b/.test(norm(testo));
    const t = norm(testo).replace(/\bnon manca (niente|nulla)\b/g, ' ').replace(/\btutt([oaie]) quant[oaie]\b/g, 'tutt$1').replace(/\s+/g, ' ').trim();     // «non manca niente» vuol dire che c'è tutto; «tutto quanto» è «tutto»
    const w = t.split(' ').filter(Boolean), M = menzioni(w, righe);
    const nominate = [...new Set(M.lista.map(m => m.r))], numeri = leggiFrase(testo).numeri;
    // nomina: parla di questo arrivo (una riga, un numero); righe: nomina proprio una riga di questa lista
    const DUBBIO = { tipo: 'dubbio', nomina: nominate.length > 0 || numeri.length > 0 || M.confuse, righe: nominate.length > 0 || M.confuse };
    if (/\?\s*$/.test(String(testo)) || M.confuse) return DUBBIO;
    // «è arrivato tutto, non manca niente, solo la castagna»: può voler dire «manca solo la castagna»
    if (nominate.length && nonMancaNiente) return DUBBIO;
    // le parole che restano, tolti i nomi delle righe, il fornitore, i numeri e le unità: devono essere tutte ammesse
    const delleRighe = new Set(M.lista.flatMap(m => Array.from({ length: m.n }, (_, k) => m.i + k))), delFornitore = new Set(norm(fornitore).split(' ').filter(Boolean));
    const altre = w.map((x, i) => ({ x, i })).filter(d => !delleRighe.has(d.i) && !delFornitore.has(d.x) && !/^\d+$/.test(d.x) && numeroDa(d.x) === null);
    // «il corriere ha portato la castagna»: qui il corriere è chi l'ha portata, e va bene anche con la riga nominata
    const corriereSoggetto = /^(il |un )?(corriere|camion) ((mi|ci) )?ha (appena )?(portat|consegnat)[oaie]\b/.test(t);
    if (nominate.length && altre.some(d => SOLO_SENZA_RIGHE.has(d.x) && !(corriereSoggetto && /^(corriere|camion)$/.test(d.x)))) return DUBBIO;   // «un pacco di castagna», «la castagna è col corriere»
    if (altre.some(d => AUSILIARE.test(d.x) && !PORTATO.test(w[d.i + 1] === 'appena' ? (w[d.i + 2] ?? '') : (w[d.i + 1] ?? '')))) return DUBBIO;        // «il corriere ha la castagna»
    const speciali = altre.filter(d => !PAROLE_ARRIVO.has(d.x) && !SOLO_SENZA_RIGHE.has(d.x) && !AUSILIARE.test(d.x)), parole = speciali.map(d => d.x);
    const haSolo = w.some(x => x === 'solo' || x === 'soltanto'), haTutto = w.some(x => /^tutt[oaie]$/.test(x));
    const nuda = altre.every(d => NUDE.has(d.x));
    const esito = (si, no, altreRighe, tuttoIlResto = false, box = null, chili = null) => ({ tipo: 'righe', si, no, altre: altreRighe, tuttoIlResto, box, chili });
    const posto = r => Math.min(...M.lista.filter(m => m.r === r).map(m => m.i)), primo = nominate.length ? Math.min(...nominate.map(posto)) : -1;
    if (!speciali.length) {
      if (!nominate.length) return numeri.length ? DUBBIO : { tipo: 'tutte' };
      if (haSolo && haTutto) return DUBBIO;                                    // «tutto» e «solo» insieme: non so quale dei due vale
      if (!nuda && !SEGNO_ARRIVO.test(t)) return DUBBIO;                       // «la castagna oggi», «la castagna adesso»: non dice che è arrivata
      // «solo la castagna»: lo dice lui che le altre non sono arrivate, quindi vale anche con la lista già aperta (anche coi box
      // detti: «sono arrivati solo due box di castagna»)
      if (!numeri.length) return esito(nominate, [], 'no', haSolo);
      const n = numeri[0], uno = nominate.length === 1 && numeri.length === 1 && n.ruolo === 'quantita' && Number.isInteger(n.valore) && n.valore >= 1;
      if (uno && !nominate[0].kg && n.unita === 'box') return esito(nominate, [], 'no', haSolo, n.valore);
      // una riga a chili coi chili detti («sono arrivati sessanta chili di cuoio»): i box in cui sono arrivati glieli chiedo dopo
      if (uno && nominate[0].kg && n.unita === 'chili') return esito(nominate, [], 'no', haSolo, null, n.valore);
      return DUBBIO;                                                         // numeri che non so di quale riga sono, o nell'unità sbagliata
    }
    if (numeri.length || !nominate.length) return DUBBIO;
    const iTutto = w.findIndex(x => /^tutt[oaie]$/.test(x));
    // «tutto tranne X», «tutto meno X», «tutto a parte X»
    if (iTutto >= 0 && ((parole.length === 1 && TRANNE.has(parole[0])) || uguali(parole, ['a', 'parte'])) && speciali[0].i > iTutto && primo > speciali[speciali.length - 1].i) return esito([], nominate, 'si', true);
    // «manca X», «manca solo X, il resto è arrivato»: «arrivato» può esserci solo dentro «il resto è arrivato»
    const RESTO = /\b(il resto|tutto il resto|le altre|gli altri) (e|sono) arrivat[oaie]\b/, ilResto = RESTO.test(t);
    const senzaResto = parole.filter(x => !(ilResto && /^(resto|altre|altri)$/.test(x)));
    if (senzaResto.length === 1 && /^manca(no)?$/.test(senzaResto[0]) && speciali[0].i <= 1 && /^manca(no)?$/.test(speciali[0].x) && primo > speciali[0].i && !/\barrivat[oaie]\b/.test(t.replace(RESTO, ' '))) return esito([], nominate, 'si', ilResto);
    // «è arrivata la merce ma manca X»: prima del «ma» nessuna riga
    if (parole.length === 2 && parole[0] === 'ma' && /^manca(no)?$/.test(parole[1]) && speciali[1].i === speciali[0].i + 1 && primo > speciali[1].i) return esito([], nominate, 'si');
    const iNon = speciali.find(d => d.x === 'non')?.i ?? -1;
    // «X ma non Y», «X e non Y»
    if (iNon >= 0 && (uguali(parole, ['ma', 'non']) ? speciali[0].i === iNon - 1 : uguali(parole, ['non']) && w[iNon - 1] === 'e')) {
      const si = nominate.filter(r => posto(r) < iNon), no = nominate.filter(r => posto(r) > iNon);
      if (si.length && no.length && M.lista.every(m => (m.i < iNon) === (posto(m.r) < iNon))) return esito(si, no, 'no');
    }
    // una riga sola: «la nocciola non è arrivata», «non è ancora arrivata la nocciola»
    if (nominate.length === 1 && (uguali(parole, ['non']) || uguali([...parole].sort(), ['ancora', 'non'])) && /\bnon (e|sono) (ancora )?arrivat[oaie]\b/.test(t)) return esito([], nominate, 'si');
    return DUBBIO;
  }
  function flussoArrivo(idOrdine = null, frase = '', fornitori = [], { vuota = false } = {}) {
    modo = null;
    const aperti = ordiniInArrivo(S());
    const voceNuovo = { testo: '➕ Ho fatto un ordine nuovo', sotto: 'lo segno in arrivo', fn: () => guidaFilato('ordine_filato') };
    if (!aperti.length) {
      nuova();
      return scena({ tipo: 'scelte', dire: 'Non ci sono ordini in arrivo.', sotto: 'Se hai fatto un ordine dimmelo, per esempio «ho ordinato tre box di nero Indorama».',
        pulsanti: [P('Ho fatto un ordine nuovo', () => guidaFilato('ordine_filato')), casaP()] });
    }
    const aperte = o => (o.prodotti ?? []).filter(l => !l.ricevuto);
    const voce = o => ({ testo: o.idFornitore ?? '—', sotto: `ordinato il ${dataBreve(o.dataOrdine) || '—'} · ${aperte(o).map(l => maiuscole(l.nome)).join(', ')}`, fn: () => flussoArrivo(o.id, frase) });
    if (!idOrdine) {
      let tra = aperti;
      const nominati = frase ? filatiDetti(frase, S().prodotti ?? []) : [];
      if (nominati.length) {                                   // ha detto un filato: vale solo un ordine dove quel filato c'è
        const ids = new Set(nominati.map(m => m.id));
        tra = aperti.filter(o => aperte(o).some(l => ids.has(l.idProdotto)));
        if (!tra.length) {
          const q = leggiFrase(frase).numeri.filter(n => n.ruolo === 'quantita' && n.valore !== null);
          return scelte(`${nominati.length === 1 ? nomeMP(nominati[0]) : 'Questo filato'} non è in nessun ordine in arrivo. Cosa vuoi fare?`, '', [
            ...aperti.map(o => ({ ...voce(o), testo: `Apro l'ordine ${o.idFornitore ?? ''}`.trim(), fn: () => flussoArrivo(o.id, '', [], { vuota: true }) })),
            { testo: 'Lo carico senza ordine', sotto: 'entra in magazzino così com\'è', fn: () => vai(base('carico_filato', frase, q.length === 1 ? q[0].valore : null)) }, voceNuovo]);
        }
      }
      const delFornitore = tra.filter(o => fornitori.includes(o.idFornitore));
      const senzaSpunte = o => ({ ...voce(o), fn: () => flussoArrivo(o.id, '', [], { vuota: true }) });
      if (fornitori.length && !delFornitore.length && !nominati.length) return scelte(`Da ${fornitori.join(' e ')} non c'è nessun ordine in arrivo. È uno di questi?`, '', [...aperti.map(voce), voceNuovo]);
      // ha detto un fornitore, ma il filato nominato sta nell'ordine di un altro: non scelgo io
      if (fornitori.length && !delFornitore.length) return scelte('Quale ordine è arrivato?', `Hai detto ${fornitori.join(' e ')}, ma quel filato è in un altro ordine.`, [...aperti.map(senzaSpunte), voceNuovo]);
      if (delFornitore.length) tra = delFornitore;
      if (tra.length > 1) return scelte('Quale ordine è arrivato?', '', [...tra.map(voce), voceNuovo]);
      idOrdine = tra[0].id;
    }
    const ordine = aperti.find(o => o.id === idOrdine);
    if (!ordine) return finale('Questo ordine non è più in arrivo.', 'Riapri «È arrivata merce».', { tono: 'errore' });
    const righe = (ordine.prodotti ?? []).map((l, indice) => ({ l, indice })).filter(x => !x.l.ricevuto)
      .map(({ l, indice }) => ({ indice, nome: maiuscole(l.nome), ordinati: l.quantitaOrdinata ?? 0, kg: String(l.unita).toUpperCase() === 'KG', arrivata: !vuota, box: null, chili: null,
        mp: (S().prodotti ?? []).find(m => m.id === l.idProdotto) ?? { id: l.idProdotto, nome: l.nome, idFornitore: ordine.idFornitore, codice: l.codice } }));
    let toccata = vuota, nota = '';
    if (frase) {
      const l = leggiArrivo(frase, righe, ordine.idFornitore);
      if (l.tipo === 'niente') return inizio('Va bene, non registro niente.', 'Quando arriva dimmelo, oppure tocca «È arrivata merce».');
      if (l.tipo === 'righe') {                                              // ogni parola della frase è tornata: righe di questo ordine e parole ammesse
        for (const r of righe) r.arrivata = l.si.includes(r) ? true : l.no.includes(r) ? false : l.altre === 'si';
        if (l.box !== null && l.box !== l.si[0].ordinati) l.si[0].box = l.box;
        if (l.chili !== null) l.si[0].chili = l.chili;
        toccata = true;
      } else if (l.tipo !== 'tutte') {                                       // nel dubbio non spunto niente da solo, e lo dico
        righe.forEach(r => { r.arrivata = false; }); toccata = true;
        // se ha nominato un filato che in questo ordine non c'è (e che non è un modo di chiamare una delle righe), dico quello
        const fuori = [...new Set(filatiDetti(frase, S().prodotti ?? []).filter(m => !righe.some(r => r.mp.id === m.id || modiDi(r).some(x => uguali(x, paroleNome(String(m.nome ?? '').replace(/\([^)]*\)/g, ' ')))))).map(m => maiuscole(m.nome)))];
        nota = fuori.length ? `${fuori.join(' e ')} non ${fuori.length === 1 ? 'è' : 'sono'} in questo ordine.` : 'Non ho capito bene quali righe sono arrivate.';
      }
    }
    return listaArrivo(ordine, righe, frase, toccata, nota);
  }
  function listaArrivo(ordine, righe, frase, toccata = false, nota = '') {
    nuova();
    const n = righe.filter(r => r.arrivata).length, del = dataBreve(ordine.dataOrdine), chi = `${ordine.idFornitore ?? ''}${del ? ` del ${del}` : ''}`;
    // a metà: meno box di quelli ordinati (riga a box) o meno chili (riga a chili: lì «box» sono i cartoni, non si confrontano coi chili)
    const aMeta = righe.some(r => r.arrivata && (r.kg ? r.chili != null && r.chili < r.ordinati : r.box != null && r.box < r.ordinati)), tutto = n === righe.length && !aMeta;
    const conferma = () => chiudiArrivo(ordine, righe, frase, false);
    const niente = () => inizio('Va bene, non registro niente.');
    const ridisegna = () => listaArrivo(ordine, righe, frase, true);
    // il Sì a voce vale per quello che la lista mostra: all'inizio «è arrivato tutto?», dopo un cambio «è giusto così?»
    attesa = { tipo: 'arrivo', righe, fornitore: ordine.idFornitore, idOrdine: ordine.id, si: n > 0 ? conferma : null, no: niente, ridisegna };
    const dire = !toccata && tutto ? `In arrivo c'è l'ordine ${chi}. È arrivato tutto?`
      : n === 0 ? `${nota ? nota + ' ' : ''}Ordine ${chi}: tocca le righe che sono arrivate.`
      : `Ordine ${chi}: ${n === 1 ? 'segnata 1 riga' : `segnate ${n} righe`} su ${righe.length}${aMeta ? ', con una riga arrivata a metà' : ''}. È giusto così?`;
    return scena({ tipo: 'arrivo', titolo: `Ordine ${chi}`, dire, sotto: !toccata && tutto ? 'Se manca qualcosa, tocca la riga che non è arrivata.' : 'Tocca una riga per cambiarla.',
      righe: righe.map(r => ({ nome: r.nome, stato: r.arrivata ? 'arr' : 'man',
        quanto: r.kg ? (r.chili != null && r.chili !== r.ordinati ? `${r.chili} chili su ${r.ordinati}` : `${r.ordinati} chili`) : (r.box != null && r.box !== r.ordinati ? `${r.box} box su ${r.ordinati}` : `${r.ordinati} box`),
        tocca: P(r.arrivata ? '✔ Arrivato' : '✖ Non arrivato', () => { r.arrivata = !r.arrivata; if (!r.arrivata) { r.box = null; r.chili = null; } return ridisegna(); }),
        // riga a chili: qui dice i chili; i box in cui sono arrivati glieli chiedo alla conferma
        meno: r.arrivata && r.ordinati > 1
          ? P('Ne sono arrivati meno', () => (r.kg
            ? chiediNumero(`${r.nome}: quanti chili sono arrivati?`, x => { r.chili = x; r.box = null; return ridisegna(); }, 'chili', `Ordinati: ${r.ordinati} chili.`)
            : chiediNumero(`${r.nome}: quanti box sono arrivati?`, x => { r.box = x; return ridisegna(); }, 'box', `Ordinati: ${r.ordinati} box.`))) : null })),
      pulsanti: [
        ...(n > 0 ? [P(tutto ? 'SÌ, È ARRIVATO TUTTO' : n === 1 ? `Confermo: arrivata 1 riga su ${righe.length}` : `Confermo: arrivate ${n} righe su ${righe.length}`, conferma, { stile: 'si' })] : []),
        ...(n < righe.length ? [P('Segna tutte arrivate', () => { righe.forEach(r => { r.arrivata = true; }); return ridisegna(); })] : []),
        P('Non è arrivato niente', niente), P('Ho fatto un ordine nuovo', () => guidaFilato('ordine_filato'), { stile: 'tenue' })] });
  }
  function chiudiArrivo(ordine, righe, frase, sicuro) {
    const segnate = righe.filter(r => r.arrivata).map(r => ({ indice: r.indice, ...(r.box != null ? { box: r.box } : {}), ...(r.kg && r.chili != null ? { chili: r.chili } : {}) }));
    const e = controllaArrivo(S(), { idOrdine: ordine.id, righe: segnate, sicuro });
    const lista = () => listaArrivo(ordine, righe, frase, true);
    if (e.esito === 'numero') {
      // riga a chili: prima i chili arrivati (col pulsante «Tutti e N»), poi i box in cui sono arrivati
      const r = righe.find(x => x.indice === e.indice), campo = e.campo === 'chili' ? 'chili' : 'box';
      return chiediNumero(e.domanda, n => { r[campo] = n; return chiudiArrivo(ordine, righe, frase, sicuro); }, e.unita ?? 'box', e.sotto, campo === 'chili' ? (e.tutti ?? null) : null);
    }
    if (e.esito === 'conferma') return cartello(e, { seMolto: () => chiudiArrivo(ordine, righe, frase, true), frase, arrivo: true });
    nuova();
    if (e.esito === 'rifiuto' && e.motivo === 'numero')
      return scena({ tipo: 'scelte', tono: 'errore', dire: e.dire, sotto: e.sotto ?? '', pulsanti: [P('Cambio i numeri', () => { righe.forEach(r => { r.box = null; r.chili = null; }); return lista(); }), casaP()] });
    if (e.esito === 'rifiuto' && segnate.length === 0) return scena({ tipo: 'scelte', tono: 'errore', dire: e.dire, sotto: e.sotto ?? '', pulsanti: [P('Torno alle righe', lista), casaP()] });
    return scena({ tipo: 'scelte', tono: 'errore', dire: e.dire ?? 'Non trovo più questo ordine.', sotto: e.sotto ?? '', pulsanti: [P('Riapro «È arrivata merce»', () => flussoArrivo()), casaP()] });
  }

  // ── Annulla l'ultima operazione di oggi: sempre dopo una conferma che dice quale e di che ora.
  //    Se c'è un'operazione in dubbio, prima si chiarisce: se è stata registrata è lei l'ultima.
  async function chiediAnnulla() {
    if ((await chiarisci()) === null) return finale('Non riesco a controllare l\'ultima operazione.', 'Il magazzino non ha ancora risposto: riprova tra poco.', { tono: 'errore' });
    const u = prendiUltima();
    if (!u) return inizio('Non c\'è niente da annullare.', 'Oggi non hai ancora registrato niente da qui.');
    nuova();
    const si = () => faiAnnulla(null, impronta(u));
    const no = () => inizio('Va bene, lascio tutto com\'è.');
    attesa = { tipo: 'conferma', si, no, annullo: true };
    return scena({ tipo: 'scelte', dire: `Annullo: ${u.testo}, delle ${oraBreve(new Date(u.ora))}. Confermi?`, sotto: 'Rimetto i numeri com\'erano prima.', pulsanti: [P('Sì, annulla', si, { stile: 'no' }), P('No, lascia così', no)] });
  }
  async function faiAnnulla(perDifferenza, quale) {
    if (occupato) return corrente;
    const u = prendiUltima();
    if (!u || impronta(u) !== quale) return inizio('Nel frattempo l\'ultima operazione è cambiata.', 'Guarda qui sotto qual è adesso, poi tocca «Annulla».');   // un'altra scheda ha registrato o annullato
    occupato = true;
    try {
      const r = await conTempo(azioni.annulla(u.ricetta, { perDifferenza }));
      if (r.daConfermare) {
        nuova();
        const si = () => faiAnnulla(r.perDifferenza, quale), no = () => inizio('Va bene, lascio tutto com\'è.');
        attesa = { tipo: 'conferma', si, no, annullo: true };
        return scena({ tipo: 'scelte', dire: r.dire, pulsanti: [P('Sì, annulla', si, { stile: 'no' }), P('No, lascia così', no)] });
      }
      dimentica();
      if (risolta && risolta.ora === u.ora && risolta.testo === u.testo) { dette.add(risolta.chiave); risolta = null; }   // era quella rimasta in dubbio: adesso non è più registrata
      await dopoScrittura();
      return inizio('Annullato.', `Ho tolto: ${u.testo}.`);
    } catch (err) {
      if (err === TROPPO_TEMPO) return finale('Non so se ho annullato.', 'Il magazzino non risponde. Tra un momento tocca di nuovo «Annulla» qui sotto: se era già annullato, te lo dico.', { tono: 'errore' });
      return errore(err, () => faiAnnulla(perDifferenza, quale));
    } finally {
      occupato = false;
    }
  }

  // ── Le domande: risponde il programma, coi numeri dell'app
  function rispondi({ quale, pf = [], mp = [], conVerbo = false }) {
    nuova(); modo = null;
    const st = S(), t = adesso();
    let r;
    if (quale === 'finendo') r = cosaStaFinendo(st, t);
    else if (quale === 'produrre') r = cosaProdurre(st, t);
    else if (quale === 'arrivare') {
      const ids = new Set(mp.map(m => m.id));
      r = cosaDeveArrivare(ids.size ? { ...st, ordini: (st.ordini ?? []).map(o => ({ ...o, prodotti: (o.prodotti ?? []).filter(l => l.ricevuto || ids.has(l.idProdotto)) })) } : st);
      if (ids.size && !r.elenco.length) r = { dire: `Per ${mp.map(nomeMP).join(' e ')} non c'è nessun ordine in arrivo.`, sotto: '', elenco: mp.map(m => scheda('mp', m.id, st, t)).filter(Boolean) };
    } else if (quale === 'scheda') {
      const righe = pf.flatMap(g => g.righe).slice(0, 12);
      const elenco = [...righe.map(x => scheda('pf', x.id, st, t)), ...mp.map(m => scheda('mp', m.id, st, t))].filter(Boolean);
      const frasi = [
        ...pf.map(g => { const tot = g.righe.reduce((s, x) => s + (x.quantitaRocche ?? 0), 0); return `${nomePF(g)}: ${tot === 1 ? '1 rocca' : `${tot} rocche`}${g.righe.length > 1 ? ` in ${g.righe.length} scaffali` : ''}`; }),
        ...mp.map(m => `${nomeMP(m)}: ${(m.quantitaDisponibile ?? 0) === 1 ? '1 box' : `${m.quantitaDisponibile ?? 0} box`}`)];
      r = { dire: frasi.join('; ') + '.', sotto: '', elenco };
    } else r = { dire: 'A questa domanda non so ancora rispondere.', sotto: 'Per ora so dirti cosa sta finendo, cosa produrre, cosa deve arrivare e quanto c\'è di un prodotto o di un filato.', elenco: [] };
    // se nella domanda c'era anche un verbo («quanti box ho preso…»), dico chiaro che non ho registrato
    const sotto = [r.sotto, conVerbo ? 'Non ho registrato niente: l\'ho presa per una domanda.' : ''].filter(Boolean).join(' ');
    return scena({ tipo: 'elenco', dire: r.dire, sotto, elenco: r.elenco, pulsanti: [...(quale === 'altro' ? domandePronte() : []), casaP()] });
  }
  function guida() { nuova(); modo = null; return scena({ tipo: 'guida', dire: 'Ecco come si usa.', sotto: 'Si registra solo dopo il tuo Sì.', voci: GUIDA, pulsanti: [casaP()] }); }

  // ── Risposte a voce o scritte, quando la scena aspetta qualcosa
  // La scelta detta: una sola voce deve tornare con le parole dette. Uno scaffale vale solo se è proprio quello scritto
  // sul pulsante («a b uno» non è AB-11); se non è tra le scelte lo dice, così chi chiama può chiedere se è un posto nuovo.
  function sceltaDetta(testo, opzioni) {
    const voci = opzioni.filter(o => !o.soloTocco);
    const sc = leggiScaffale(testo) || (leggiFrase(testo).scaffali.length === 1 ? leggiFrase(testo).scaffali[0] : '');
    const conScaffale = voci.filter(o => SCAFFALE_NEL_TESTO.test(o.testo));
    if (sc && conScaffale.length) {
      const uguali = conScaffale.filter(o => o.testo.match(SCAFFALE_NEL_TESTO)[1] === sc);
      return uguali.length === 1 ? uguali[0] : { scaffaleNonTraLeScelte: sc };
    }
    const g = gettoni(testo);
    if (!g.length) return null;
    const adatte = voci.map(o => ({ o, og: gettoni(o.testo) })).filter(x => g.every(t => x.og.includes(t)));
    if (adatte.length === 1) return adatte[0].o;
    const precise = adatte.filter(x => x.og.length === g.length);                 // «beige» è il Beige, non il Beige Oro
    return precise.length === 1 ? precise[0].o : null;
  }
  const nominaQualcosa = testo => prodottiDetti(testo, attivi()).prodotti.length > 0 || filatiDetti(testo, S().prodotti ?? []).length > 0;
  function numeroDetto(testo, unita) {
    const q = leggiFrase(testo).numeri.filter(n => n.ruolo === 'quantita');
    if (q.length !== 1 || q[0].valore === null) return null;
    if (nominaQualcosa(testo)) return null;                                       // è una frase nuova, non una risposta
    if (q[0].unita && !(UNITA_RISPOSTA[unita] ?? []).includes(q[0].unita)) return 'unita';
    const altre = norm(testo).split(' ').filter(x => x && !/^\d+$/.test(x) && numeroDa(x) === null && !classeUnita(x));
    if (!altre.every(x => PAROLE_NUMERO.has(x))) return 'contorno';               // c'è una parola che può cambiare il senso del numero
    return q[0].valore;
  }
  function partitaDettaDa(testo) {
    const L = leggiFrase(testo);
    if (L.partite.length === 1 && !L.partite[0].rotta) return L.partite[0].testo;
    const q = L.numeri.filter(n => n.valore !== null);
    if (!L.partite.length && q.length === 1) return String(q[0].valore);
    return null;
  }
  // «sì, sono trenta», «sì, trenta rocche»: un sì che ripete proprio la quantità scritta sul cartello (e nient'altro)
  function siConLaQuantita(testo, a) {
    if (a.quanti == null || /\?\s*$/.test(testo)) return false;
    const w = norm(testo).split(' ').filter(Boolean), n = leggiFrase(testo).numeri;
    if (!INIZIO_SI.has(w[0]) || n.length !== 1 || n[0].ruolo !== 'quantita' || n[0].valore !== a.quanti) return false;
    if (n[0].unita && !(UNITA_RISPOSTA[a.unita] ?? []).includes(n[0].unita)) return false;
    return w.filter(x => !/^\d+$/.test(x) && numeroDa(x) === null && !classeUnita(x)).every(x => PAROLE_DEL_SI.has(x));
  }
  // Un numero detto davanti al cartello. È la quantità nuova solo se la frase è fatta soltanto per correggerla: parole di
  // correzione, il numero, la sua unità («no, erano cinquanta», «cinquanta rocche»). 'dubbio' se c'è un numero ma la frase
  // dice anche altro, o il numero potrebbe essere una partita o uno scaffale; null se non c'è un numero o è una frase nuova.
  function correzioneDetta(testo, a) {
    const L = leggiFrase(testo);
    if (!L.numeri.length || nominaQualcosa(testo)) return null;
    const q = L.numeri.filter(n => n.ruolo === 'quantita');
    if (/\?\s*$/.test(testo) || L.numeri.length !== 1 || q.length !== 1 || q[0].valore === null) return 'dubbio';
    const n = q[0], altre = norm(testo).split(' ').filter(x => x && !/^\d+$/.test(x) && numeroDa(x) === null && !classeUnita(x));
    if (!altre.every(x => PAROLE_CORREZIONE.has(x))) return 'dubbio';       // un verbo, «il», «tra», «settimane»…: non è solo una correzione
    if (n.unita) return (UNITA_RISPOSTA[a.unita] ?? []).includes(n.unita) ? n.valore : 'dubbio';
    if (a.vietati.has(String(n.valore))) return 'dubbio';
    return altre.some(x => DICE_CORREZIONE.has(x)) ? n.valore : 'dubbio';   // un numero da solo no
  }
  const comando = c => ['proposta', 'domanda', 'aiuto', 'cosa_fare', 'negazione', 'indietro'].includes(c.tipo) || (c.tipo === 'annulla' && c.esplicito);
  const lasciaStare = () => inizio('Va bene, non registro niente.', 'Dimmi di nuovo cosa vuoi fare.');
  const toccaSiONo = () => (corrente.tipo === 'cartello' ? 'Tocca SÌ per registrare, oppure NO.' : 'Tocca una delle scelte.');

  // ── Le porte per la pagina
  async function frase(testo) {
    testo = String(testo ?? '').trim();
    if (!testo || occupato) return corrente;
    // le parole scritte su un pulsante dello schermo valgono come toccarlo («sì, annulla», «no, lascia così», «sì, sono sicuro»)
    const detto = norm(testo);
    // (non i pulsanti che si scelgono solo col tocco; e se due pulsanti hanno lo stesso testo non se ne preme nessuno)
    const stessi = [...(corrente?.pulsanti ?? []), ...(corrente?.tasti ?? []), ...(corrente?.domande ?? [])].filter(b => !b.soloTocco && norm(b.testo) === detto);
    if (detto && stessi.length === 1 && passi[stessi[0].id]) return passi[stessi[0].id]();
    const c = capisci(testo, S(), { modo });
    const a = attesa;
    const consumata = f => { detti.push(testo); return f(); };            // una risposta: resta nello storico insieme alla frase
    const fraseNuova = () => nominaQualcosa(testo);                       // nomina un prodotto o un filato: è un comando nuovo, non la risposta («le ho caricate in a b tre» invece è la risposta)
    if (a) {
      // «annulla», «ho sbagliato» davanti a qualcosa di aperto: si chiude quello, non si tocca l'operazione di prima
      if (c.tipo === 'annulla' && !c.esplicito) {
        if (a.appenaFatto) return chiediAnnulla();                          // dopo «Fatto.» parla dell'operazione appena registrata
        if (a.annullo) return ripeti('Tocca «Sì, annulla» oppure «No, lascia così».');   // sta già rispondendo alla domanda sull'annullo
        if (a.tipo === 'arrivo') return ripeti('Va bene: sistema le righe qui sotto.', 'Oppure tocca «Non è arrivato niente».');
        return a.tipo === 'conferma' ? a.no() : lasciaStare();
      }
      if (a.tipo === 'conferma') {
        // vale come Sì solo un sì netto: «sì, la sedici», «sì ma…», «sì, è arrivata solo la castagna» non confermano niente
        if (c.tipo === 'si' || c.tipo === 'no') return c.tipo === 'si' ? a.si() : a.no();
        if (c.tipo === 'domanda' && c.quale === 'altro') return ripeti(toccaSiONo());          // «va bene?», «giusto?»: sta chiedendo a me, e la risposta è sullo schermo
        if (siConLaQuantita(testo, a)) return a.si();
        if (a.correggi) {
          const n = correzioneDetta(testo, a);
          if (Number.isInteger(n)) return consumata(() => a.correggi(n));
          if (n === 'dubbio') return ripeti('Non ho capito se è il numero da cambiare.', 'Per cambiarlo dimmi per esempio «no, sono cinquanta rocche». Altrimenti tocca SÌ o NO.');
        } else if (leggiFrase(testo).numeri.length && !comando(c)) return ripeti(toccaSiONo());
        // davanti al cartello di un arrivo, quello che dice dell'arrivo non cambia niente da qui: si tocca
        if (a.arrivo && (c.tipo === 'cosa_fare' || c.tipo === 'non_capito' || (c.tipo === 'proposta' && c.proposta.op === 'arrivo')))
          return ripeti('Tocca SÌ per registrare, oppure NO.', 'Se le righe non sono giuste tocca NO e riapri «È arrivata merce».');
        // nomina un prodotto o un filato senza dire cosa farne («no, il limone»): davanti a un cartello è la stessa operazione
        // su un'altra cosa; dove l'operazione non c'è (un annullo, le etichette) resta tutto com'è
        if (c.tipo === 'cosa_fare' && !c.voci) {
          if (a.op && NOME_OP[a.op]) { detti = []; return vai(base(a.op, testo, c.quantita)); }
          return ripeti('Non ho capito.', toccaSiONo());
        }
      }
      if (a.tipo === 'arrivo') {
        if (c.tipo === 'si') return a.si ? a.si() : ripeti('Non c\'è nessuna riga segnata come arrivata.', 'Tocca le righe che sono arrivate.');
        if (c.tipo === 'no') return ripeti('Va bene: tocca le righe per sistemarle.', 'Ogni tocco cambia una riga. Se non è arrivato niente, tocca «Non è arrivato niente».');
        const l = leggiArrivo(testo, a.righe, a.fornitore);
        if (l.tipo === 'niente') return a.no();
        const detti = filatiDetti(testo, S().prodotti ?? []).filter(m => !a.righe.some(r => r.mp.id === m.id));     // filati nominati che in questa lista non ci sono
        if (l.tipo === 'righe') {
          // il nome detto è anche quello di un filato di un ALTRO ordine in arrivo («il caffè»: la CASTAGNA (CAFFE') di qui, o il
          // CAFFE' di Filsaronno?): non scelgo io, e non cambio niente
          const altrove = detti.filter(m => ordiniInArrivo(S()).some(o => o.id !== a.idOrdine && (o.prodotti ?? []).some(x => !x.ricevuto && x.idProdotto === m.id)));
          if (altrove.length) return ripeti('Non ho capito di quale ordine parli.', `${[...new Set(altrove.map(m => maiuscole(m.nome)))].join(' e ')} è anche in un altro ordine in arrivo. Se parli di questo ordine tocca la riga qui sotto; se è arrivato l'altro, prima chiudi questo.`);
          // con la lista aperta una frase cambia solo le righe che nomina; le altre solo se dice «tutto», «il resto» o «solo»
          return consumata(() => {
            const togli = r => { r.arrivata = false; r.box = null; r.chili = null; };
            for (const r of a.righe) {
              if (l.si.includes(r)) r.arrivata = true;
              else if (l.no.includes(r)) togli(r);
              else if (l.tuttoIlResto) { if (l.altre === 'si') r.arrivata = true; else togli(r); }
            }
            if (l.box !== null) l.si[0].box = l.box === l.si[0].ordinati ? null : l.box;
            if (l.chili !== null) { l.si[0].chili = l.chili; l.si[0].box = null; }
            return a.ridisegna();
          });
        }
        // un filato che in questa lista non c'è, o un altro fornitore: è un arrivo nuovo, si esce dalla lista
        // (non conta l'omonimo di una riga di qui: con la lista Indorama aperta «il nero» è il nero di questa lista, non quello di un altro fornitore)
        const omonimo = m => a.righe.some(r => modiDi(r).some(x => uguali(x, paroleNome(String(m.nome ?? '').replace(/\([^)]*\)/g, ' ')))));
        const altroArrivo = detti.some(m => !omonimo(m)) || (c.fornitori ?? []).some(f => f !== a.fornitore);
        // Esce dalla lista solo un comando vero: «torna indietro», l'aiuto, «annulla l'ultima», una domanda sul magazzino,
        // un'operazione detta col suo verbo. Resta invece tutto quello che parla di QUESTO arrivo: una frase sull'arrivo che non
        // ho saputo leggere, una riga nominata (anche con «carica»: è la merce di questo ordine, e caricata a parte si
        // conterebbe due volte), un numero, e le risposte alla domanda «è arrivato tutto?» («c'è tutto», «abbiamo tutto»).
        const esce = c.tipo === 'indietro' || c.tipo === 'aiuto' || (c.tipo === 'annulla' && c.esplicito);
        const nominaRiga = l.tipo === 'dubbio' && l.righe, parlaDiQui = l.tipo === 'dubbio' && l.nomina;
        const altraOperazione = c.tipo === 'proposta' && c.proposta.op !== 'arrivo' && !(nominaRiga && /^carico_/.test(c.proposta.op));
        const altraDomanda = c.tipo === 'domanda' && c.quale !== 'altro' && !parlaDiQui;
        if (!altroArrivo && !esce && !altraOperazione && !altraDomanda) {
          if (nominaRiga && c.tipo === 'proposta' && /^carico_/.test(c.proposta.op))
            return ripeti('Questa merce è nell\'ordine qui sotto.', 'Per caricarla segna le righe che sono arrivate e conferma: così entra in magazzino una volta sola.');
          if (parlaDiQui) return ripeti('Non ho capito quali righe.', 'Toccale qui sotto: ogni tocco cambia una riga. Se di una riga è arrivato di meno, tocca «Ne sono arrivati meno».');
          if (l.tipo === 'tutte' || c.tipo === 'domanda' || (c.tipo === 'proposta' && c.proposta.op === 'arrivo'))
            return ripeti('Le righe sono come le hai lasciate.', a.si ? 'Se è giusto così di\' «sì» o tocca il pulsante verde; altrimenti tocca le righe da cambiare.' : 'Tocca le righe che sono arrivate.');
        }
      }
      if (a.tipo === 'scegli') {
        if (c.tipo === 'si' || c.tipo === 'no') {
          const adatte = a.opzioni.filter(o => (c.tipo === 'si' ? /^s[iì](?![a-zà-ù])/i : /^no(?![a-zà-ù])/i).test(o.testo));
          return adatte.length === 1 ? adatte[0].fn() : ripeti('Tocca una delle scelte.');
        }
        const o = sceltaDetta(testo, a.opzioni);
        if (o?.scaffaleNonTraLeScelte) return a.proposta ? consumata(() => vai(conScelta(a.proposta, { scaffale: o.scaffaleNonTraLeScelte })))
          : ripeti(`${o.scaffaleNonTraLeScelte} non è tra le scelte.`, 'Tocca una delle scelte.');
        if (o) return consumata(o.fn);
      }
      if (a.tipo === 'numero') {
        // «tutti», «sono arrivati tutti»: vale il numero del pulsante «Tutti e N», solo se la frase è tutta lì
        if (a.tutti != null && DICE_TUTTI.test(detto)) return consumata(() => a.ok(a.tutti));
        const n = numeroDetto(testo, a.unita);
        if (Number.isInteger(n)) return consumata(() => a.ok(n));
        // Non è il numero. Dalla domanda escono solo i comandi veri (indietro, aiuto, annulla, una domanda) e una frase che nomina un
        // prodotto o un filato (un'operazione nuova). Tutto il resto resta qui, col prodotto già scelto: con un pulsante grande
        // premuto ogni frase diventa una «proposta», e non per questo deve far perdere la strada fatta («trenta, forse quaranta»).
        if (!['indietro', 'aiuto', 'annulla', 'domanda', 'negazione'].includes(c.tipo) && !fraseNuova())
          return ripeti('Dimmi solo il numero.', a.tutti != null ? `Oppure tocca «Tutti e ${a.tutti}».` : undefined);
      }
      // «quale scaffale?», «che numero ha la partita?»: una frase che nomina un prodotto o ha un verbo è una frase nuova, non la risposta
      if (a.tipo === 'scaffale' && !fraseNuova()) {
        const s = leggiScaffale(testo) || (leggiFrase(testo).scaffali.length === 1 ? leggiFrase(testo).scaffali[0] : '');
        if (s) return consumata(() => a.ok(s));
        if (!comando(c) && c.tipo !== 'si' && c.tipo !== 'no') return a.ok(testo);       // non è uno scaffale: lo dirà valuta()
      }
      if (a.tipo === 'partita' && !fraseNuova()) {
        const p = partitaDettaDa(testo);
        if (p) return consumata(() => a.ok(p));
        if (!comando(c) && c.tipo !== 'si' && c.tipo !== 'no') return a.ok(testo);
      }
    }
    switch (c.tipo) {
      case 'si': case 'no': return ripeti(a ? 'Tocca una delle scelte.' : 'Adesso non c\'è niente da confermare.');
      case 'indietro':  return inizio();
      case 'annulla':   return chiediAnnulla();
      case 'aiuto':     return guida();
      case 'domanda':   return rispondi(c);
      case 'negazione': {
        nuova(); modo = null;
        return scena({ tipo: 'scelte', dire: 'Non registro niente.', sentito: testo,
          sotto: vistaUltima() ? 'Se volevi togliere l\'ultima cosa registrata, tocca «Annulla l\'ultima». Altrimenti ridimmi cosa hai fatto.' : 'Ridimmi cosa hai fatto, senza «non».',
          pulsanti: [...(vistaUltima() ? [P('Annulla l\'ultima', () => chiediAnnulla())] : []), casaP()] });
      }
      case 'proposta':
        detti = [];
        return c.proposta.op === 'arrivo' ? flussoArrivo(null, testo, c.fornitori ?? []) : vai(c.proposta);
      case 'cosa_fare': {
        detti = [];
        const voci = c.voci ?? (c.materia === 'rocche' ? ['carico_rocche', 'etichette'] : c.materia === 'filato' ? ['prelievo_filato', 'carico_filato', 'ordine_filato']
          : ['carico_rocche', 'etichette', 'prelievo_filato', 'ordine_filato']).map(op => ({ op, testo: NOME_OP[op] }));
        const fai = v => (v.op === 'niente' ? lasciaStare() : v.op === 'arrivo' ? flussoArrivo(null, c.frase, c.fornitori ?? []) : vai(base(v.op, c.frase, c.quantita)));
        return scelte(c.domanda ?? 'Cosa devo fare?', `Ho sentito: «${testo}»`, voci.map(v => ({ testo: v.testo, sotto: v.sotto, fn: () => fai(v) })));
      }
      default:
        return a ? ripeti('Non ho capito.', 'Riprova con altre parole, oppure tocca una delle scelte.')
                 : inizio('Non ho capito.', `Ho sentito: «${testo}». Riprova con altre parole, oppure tocca un pulsante.`);
    }
  }
  const protetto = (f, conta = true) => async (...arg) => { if (conta) mosse++; try { return await f(...arg); } catch (err) { return errore(err, null); } };
  return {
    inizio: () => inizio(),
    scena: () => corrente,
    frase: protetto(frase),
    tocca: protetto(async id => (occupato || !passi[id] ? corrente : passi[id]())),
    numero: protetto(async n => (attesa?.tipo === 'numero' && Number.isInteger(n) && n > 0 && !occupato ? attesa.ok(n) : corrente)),
    scaffale: protetto(async s => (attesa?.tipo === 'scaffale' && !occupato ? attesa.ok(String(s)) : corrente)),
    partita: protetto(async t => (attesa?.tipo === 'partita' && String(t).trim() && !occupato ? attesa.ok(String(t).trim()) : corrente)),
    annullaUltima: protetto(async () => (occupato ? corrente : chiediAnnulla())),
    aiuto: protetto(async () => guida()),
    apertura: protetto(apertura, false),
  };
}
