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
import { norm, leggiFrase, classeUnita, scaffale as leggiScaffale, numero as numeroDa, cifrePartita, dataBreve, oraBreve, operazioneDetta } from './testi.js';
import { paroleNonSentite, prodottiDetti, filatiDetti, fornitoriDetti } from './nomi.js';
import { GUIDA } from './guida.js';

const maiuscole = s => String(s ?? '').toLowerCase().replace(/(^|[\s(\-'])([a-zà-ù])/g, (m, a, b) => a + b.toUpperCase());
const alfabetico = (a, b) => String(a).localeCompare(String(b), 'it', { numeric: true });
const senzaZeri = c => String(c ?? '').replace(/^0+(?=\d)/, '');
const cifreDi = s => (String(s ?? '').match(/\d+/g) ?? []).map(senzaZeri);
// Le cose del magazzino che questa schermata non fa, e dove si fanno (le stesse chiavi dell'elenco chiuso dato all'AI: server/src/istruzioni.mjs)
const ALTROVE = {
  catalogo: 'Un articolo da qui non si crea e non si cambia. Si fa dall\'app di sempre, nel Catalogo: lo può fare solo Giovanni.',
  prodotto_finito: 'Questo da qui non si fa. Aggiungere a mano un prodotto, spostare le rocche di scaffale o togliere una riga si fa dall\'app di sempre: nel Magazzino, linguetta Prodotto Finito.',
  produzione: 'Gli ordini dell\'hub da qui non si fanno. Si preparano col palmare, oppure dall\'app di sempre nella Produzione.',
  alert: 'Gli avvisi da qui non si toccano. Si mettono e si tolgono dall\'app di sempre, negli Alert.',
  bacheca: 'La bacheca da qui non si usa. I messaggi si scrivono e si leggono dall\'app di sempre, nella Bacheca.',
  fornitori: 'I fornitori da qui non si toccano. Un fornitore nuovo si aggiunge dall\'app di sempre: nel Magazzino, linguetta Materia Prima, dentro la scheda di un filato.',
  correzione: 'Una quantità da qui non si corregge. Se è l\'ultima cosa che hai fatto qui, tocca «Annulla» in basso; altrimenti si corregge dall\'app di sempre.',
  altro: 'Questo da qui non si fa. Qui posso caricare rocche, prendere e caricare filato, segnare merce arrivata e ordini, stampare etichette e rispondere a domande sul magazzino.',
};
const NOME_OP = { carico_rocche: '📦 Caricare rocche', etichette: '🏷️ Etichette', prelievo_filato: '🧵 Prendo filato', carico_filato: 'Carico filato', ordine_filato: 'Ho fatto un ordine' };
// come si dice un'operazione quando la propone l'AI («Ho capito che vuoi caricare rocche. È giusto?»)
const VUOI = { carico_rocche: 'caricare rocche', etichette: 'stampare le etichette', prelievo_filato: 'prendere filato', carico_filato: 'caricare filato in magazzino', ordine_filato: 'segnare un ordine che hai fatto', arrivo: 'segnare merce arrivata' };
const DI_ROCCHE = new Set(['carico_rocche', 'etichette', 'prelievo_rocche']);
const TITOLO_NUMERO = { rocche: 'Quante rocche', box: 'Quanti box', chili: 'Quanti chili', etichette: 'Quante etichette' };
// alla domanda «quanti chili sono arrivati?»: la frase intera dev'essere questa («non tutti», «quasi tutti» non passano)
// alla domanda «quanti?» il numero vale solo se le altre parole sono di contorno: «tutti tranne due», «ne mancano due»,
// «non trenta», «quasi cento» hanno un numero dentro ma vogliono dire un'altra cosa
const PAROLE_NUMERO = new Set(['sono', 'ne', 'e', 'ho', 'abbiamo', 'ha', 'hanno', 'ci', 'c', 'di', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'in', 'si', 'ok', 'allora', 'ecco', 'direi', 'credo', 'penso', 'erano', 'era',
  'tutto', 'tutti', 'tutte', 'totale', 'solo', 'soltanto', 'un', 'una', 'il', 'la', 'i', 'le', 'gli', 'esatti', 'esatte', 'giusti', 'giuste', 'precisi', 'precise',
  'fatto', 'fatta', 'fatti', 'fatte', 'prodotto', 'prodotta', 'prodotti', 'prodotte', 'caricato', 'caricata', 'caricati', 'caricate', 'messo', 'messa', 'messi', 'messe',
  'preso', 'presa', 'presi', 'prese', 'arrivato', 'arrivata', 'arrivati', 'arrivate', 'contato', 'contata', 'contati', 'contate',
  'carico', 'carica', 'prendo', 'prendi', 'metto', 'metti', 'mettine', 'stampa', 'stampo', 'stampane', 'facciamo', 'fai', 'fanne', 'segna', 'scrivi', 'voglio', 'vorrei', 'servono', 'serve',
  'grazie', 'eh', 'beh', 'be', 'dai', 'oggi', 'adesso', 'ora', 'stamattina', 'stamani', 'ieri', 'poi', 'li', 'lo']);
// «per» da solo cambia il senso del numero («diciotto chili per cartone», «trenta per scatola»): vale solo dentro la cortesia
const CORTESIA = /\bper (favore|piacere|cortesia)\b/g;
// alla domanda «che numero ha la partita?»: le sole parole che possono stare attorno a un numero detto senza la parola «partita»
// («sono» e «ha» no: «sono trenta», «ha trenta» parlano di quante rocche, non di che partita è)
const PAROLE_PARTITA = new Set(['la', 'il', 'e', 'numero', 'quella', 'del', 'della', 'di', 'nuova', 'ok', 'allora', 'ecco', 'direi', 'credo', 'penso']);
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
// Il carico di filato, quando la domanda è «quale operazione?», si sceglie solo col tocco (dal giro dopo la diciottesima passata): a voce
// non ci si arriva, e una risposta che andrebbe bene anche per lui («filato» con «Prendo filato» e «Carico filato») non sceglie l'altra.
const CARICO_A_TOCCO = { soloTocco: true, caricoATocco: true };
// Davanti alla lista di un arrivo: parole che dicono che NON è arrivato tutto
const DICE_MENO = /\b(non|manca|mancano|meta|quasi|parte|niente|nulla|nessun[oa]?|meno|poc[oa]|pochi|poche|qualc[a-z]*|alcun[oaie]?|mezz[oa]|solo|soltanto|parzial[ei]|incomplet[oaie])\b/;
// A quale famiglia di verbi appartiene ogni operazione (le stesse famiglie di operazioneDetta, in testi.js)
const FAMIGLIA_DI = { carico_rocche: 'carico', carico_filato: 'carico', prelievo_filato: 'prelievo', prelievo_rocche: 'prelievo', etichette: 'etichette', ordine_filato: 'ordine' };
// davanti al cartello: una correzione del numero è una frase fatta SOLO di queste parole, del numero e della sua unità
// («no, erano cinquanta», «anzi quaranta rocche»). Con qualunque altra parola (un verbo, «il», «tra», «settimane») si chiede.
const PAROLE_CORREZIONE = new Set(['no', 'anzi', 'invece', 'pero', 'erano', 'era', 'sono', 'ne', 'e', 'facciamo', 'metti', 'scusa', 'volevo', 'dire', 'un', 'una']);
// le parole di chi si corregge davanti a un cartello nominando un'altra cosa («no, volevo dire il verde», «scusa, intendevo il limone»)
const PAROLE_DI_CHI_SI_CORREGGE = new Set([...PAROLE_CORREZIONE, 'intendevo', 'sbagliato', 'sbagliata', 'meglio', 'dico', 'dicevo', 'cioe', 'invece', 'piuttosto', 'scusami', 'confuso', 'sbagliavo']);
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
// Le parole di tempo. Con più righe nominate valgono solo PRIMA della prima («oggi sono arrivate la nocciola e la castagna»): dopo, possono
// dire quando arriva una riga che non è ancora arrivata («è arrivata la nocciola, la castagna oggi»).
// alla domanda su una riga dell'arrivo: le sole parole di una risposta che dice «non è arrivata»
// Alla domanda su una riga dell'arrivo, dice che la riga NON è arrivata solo una risposta fatta tutta di FORME INTERE che lo dicono, una
// dopo l'altra: «non è arrivato», «non c'è», «non ci sono», «manca», «niente», «nessuno». Le parole di contorno si tolgono prima.
// «Manca» attaccato a «niente / nulla / nessuno» vuol dire il contrario («manca niente», «niente manca») o non si capisce: non vale; e
// «non manca», «non ci manca niente» non sono forme. (Per tre passate il difetto è stato una combinazione nuova di parole negative che
// insieme dicevano «c'è»: per questo qui non si guarda più un insieme di parole, ma le forme. Tutto il resto resta sulla domanda.)
const CONTORNO_NEGA = new Set(['il', 'la', 'lo', 'l', 'proprio', 'purtroppo', 'ancora', 'ora', 'adesso', 'per', 'del', 'della', 'di']);   // («no» si toglie solo in testa: «manca? no» vuol dire il contrario)
const FORME_NEGA = /^(?:(?:non (?:e|sono) arrivat[oaie](?: niente| nulla)?|non c e(?: niente| nulla)?|non ci sono|manca(?:no)?|niente|nulla|nessun[oa]?)(?: |$))+$/;
// Le parole con cui si risponde alla domanda su una riga. Una frase fatta SOLO di queste, senza punto di domanda, parla di quella riga:
// non è una domanda sul magazzino («non manca, c'è», «non c'è niente, manca» da sole sarebbero «cosa sta finendo?»). Se non è una delle
// forme qui sopra, si resta sulla domanda.
const PAROLE_DI_RIGA = new Set([...CONTORNO_NEGA, 'no', 'che', 'non', 'e', 'sono', 'c', 'ci', 'ne', 'arrivato', 'arrivata', 'arrivati', 'arrivate', 'manca', 'mancano', 'niente', 'nulla', 'nessuno', 'nessuna', 'nessun']);
const soloParoleDiRiga = risposta => { const w = norm(risposta).split(' ').filter(Boolean); return w.length > 0 && w.every(x => PAROLE_DI_RIGA.has(x)); };
function diceNonArrivata(risposta) {
  const t = norm(risposta).split(' ').filter((x, i) => x && !CONTORNO_NEGA.has(x) && !(x === 'no' && i === 0)).join(' ');
  return !!t && FORME_NEGA.test(t) && !/\b(niente|nulla|nessun[oa]?) manca(no)?\b|\bmanca(no)? (niente|nulla|nessun[oa]?)\b/.test(t);
}
const TEMPO_ARRIVO = new Set(['oggi', 'adesso', 'ora', 'stamattina', 'stamani', 'ieri']);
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

// ai(frase, stato, adesso): il collegamento all'AI (ai.js → creaAI), oppure null. Entra solo dove il programma da solo non arriva.
// fermo(): un testo se adesso non si può registrare (la lettura del magazzino è caduta, manca la rete), altrimenti ''.
// primaDiScrivere() → un segno che torna a dopoScrittura(segno): la pagina lo usa per aspettare che il magazzino letto in tempo reale
// abbia dentro l'operazione appena fatta.
export function creaDialogo({ stato, azioni, stampa, adesso = () => Date.now(), nome = '', memoria = null, dopoScrittura = async () => {}, primaDiScrivere = () => null, fermo = () => '', ai = null, attesaAI = 13000, attesaMassima = 15000, inViaggio = null }) {
  // Un dubbio trovato nella memoria (lasciato da un'altra scheda, o da prima di ricaricare la pagina) può essere ancora in viaggio:
  // finché è più giovane di questo tempo, «non c'è» non vuol dire «non registrato».
  const TEMPO_IN_VIAGGIO = inViaggio ?? 2 * attesaMassima;
  let passi = [], attesa = null, modo = null, occupato = false, corrente = null, aiFerma = false;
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
  const doppioToccato = new Set();                  // le operazioni per cui ha TOCCATO «Sì, registra anche questa»: quelle passano
  let mosse = 0;                                    // frasi e tocchi fatti da lui: l'apertura non gli copre lo schermo se nel frattempo si è mosso
  let chiesteAI = new Set();                        // le frasi già passate all'AI in questo giro: la stessa non si richiede due volte
  let risposteAI = new Map();                       // …e di alcune tengo la risposta, per riusarla senza richiamarla (vedi conAI)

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
      const n = cambia({ ultima: m.ultima ?? null, sospesa: m.sospesa ?? null, risolta: m.risolta ?? null });
      memoria.scrivi(n.ultima || n.sospesa || n.risolta ? n : null);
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
  // «Era stata registrata», non ancora detto: si tiene anche nella memoria del browser (ventitreesima passata). Se la pagina si
  // ricarica prima che lui lo veda, o se rifà l'operazione da un'altra scheda, il programma lo sa ancora: lo dice, e prima di registrare
  // di nuovo proprio quell'operazione chiede (col tocco). Dalla memoria si toglie quando compare sullo schermo.
  const ricordaRisolta = s => aggiornaMemoria(m => ({ ...m, risolta: perMemoria(s) }));
  const scordaRisolta = chiave => { if (memoria && memoriaBuona) aggiornaMemoria(m => (m.risolta?.chiave === chiave ? { ...m, risolta: null } : m)); };
  const risoltaInMemoria = () => { if (!memoria || !memoriaBuona) return null; try { return dubbioValido(leggiMemoria().risolta); } catch { return null; } };
  const detta = chiave => { dette.add(chiave); scordaRisolta(chiave); };
  const daDireDopo = (s, esito) => { if (!dette.has(s.chiave)) { risolta = { chiave: s.chiave, azione: s.azione, testo: s.testo, ora: s.ora, esito, detta: false }; if (esito === 'registrata') ricordaRisolta(s); } };
  // l'esito di un dubbio è comparso sullo schermo. Se era stata registrata me lo tengo ancora un po': se rifà proprio quell'operazione
  // subito dopo, prima chiedo (può non aver letto, o credere che non fosse andata)
  function segnaDetta(s, esito) {
    detta(s.chiave);
    risolta = esito === 'registrata' ? { chiave: s.chiave, azione: s.azione, testo: s.testo, ora: s.ora, esito, detta: true } : (risolta?.chiave === s.chiave ? null : risolta);
  }
  const RIPETE_ENTRO = 10 * 60000;                  // …ma solo per poco: ore dopo, lo stesso carico è un carico nuovo come tanti
  const impronta = u => `${u.ora}·${JSON.stringify(u.ricetta)}`;        // per riconoscere «l'ultima» non basta l'ora: due operazioni possono avere lo stesso istante
  // pagina riaperta con un'operazione rimasta in dubbio: la ritrovo, e la chiarisco prima di ogni altra cosa
  try {
    const s = memoria ? dubbioValido(leggiMemoria().sospesa) : null;
    if (s) sospesa = { ...s, inCorso: false, adottato: true };
  } catch { /* memoria illeggibile: si parte senza */ }
  // …e con un «era stata registrata» che la pagina di prima non aveva ancora detto: lo dirà il primo inizio
  try {
    const r = risoltaInMemoria();
    if (r && r.chiave !== sospesa?.chiave) risolta = { ...r, esito: 'registrata', detta: false, daMemoria: true };
  } catch { /* si parte senza */ }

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
    nuova(); modo = null; detti = []; chiesteAI = new Set(); risposteAI = new Map();
    if (dire === undefined && risolta && !risolta.detta) {
      const r = risolta, quale = `${r.testo}, delle ${oraBreve(new Date(r.ora))}`;
      // «Era stata registrata… la trovi qui sotto» si dice solo se è ancora lei l'ultima cosa fatta: da un'altra scheda può essere
      // stata annullata, o seguita da un'altra. In quel caso qui non dico niente: se la rifà, registra() la rilegge prima di chiedere.
      const u = prendiUltima(), ancoraLei = r.esito === 'no' || (!!u && u.ora === r.ora && u.testo === r.testo);
      if (ancoraLei) {
        segnaDetta(r, r.esito);
        dire = r.esito === 'no' ? 'L\'operazione di prima non era stata registrata.' : 'L\'operazione di prima era stata registrata.';
        sotto = r.esito === 'no' ? `Era: ${quale}. Se serve, rifalla.` : `Era: ${quale}. La trovi qui sotto, come ultima cosa fatta.`;
      }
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
    const perTipo = tipi.map(t => { const n = new Set(attivi().filter(p => p.nome === t).map(p => p.colore)).size; return { testo: t, sotto: n === 1 ? '1 colore' : `${n} colori`, fn: () => guidaColori(op, t) }; });
    // Etichette: per primi i carichi di oggi fatti da questa schermata. Le etichette si stampano dal computer, i carichi si possono fare
    // a voce dal telefono: così al computer si ritrovano in due tocchi, con le rocche già giuste.
    const oggi = op === 'etichette' ? caricatiOggi() : [];
    const r = scelte(op === 'etichette' ? 'Di quale prodotto stampo le etichette?' : 'Quale prodotto hai fatto?', 'Tocca il tipo, oppure dimmi tipo e colore.', [...oggi, ...perTipo],
      oggi.length ? { gruppi: [{ titolo: 'Caricati oggi', quanti: oggi.length }, { titolo: 'Tutti i prodotti', quanti: perTipo.length }] } : {});
    modo = op;
    return r;
  }
  // I carichi di rocche di oggi registrati da questa schermata e non annullati, dal più recente (al massimo sei). Si scelgono solo col
  // tocco, come «I più presi»: a voce un nome vale per tutti i prodotti, non solo per quelli di oggi.
  function caricatiOggi() {
    const t = adesso(), millis = x => (x?.toMillis ? x.toMillis() : new Date(x ?? NaN).getTime());
    return (S().movimentiPF ?? [])
      .filter(m => m.origine === 'assistente' && m.tipo === 'carico' && !m.annullato && Number.isInteger(m.quantita) && m.quantita > 0 && stessoGiorno(millis(m.timestamp), t))
      .sort((a, b) => millis(b.timestamp) - millis(a.timestamp)).slice(0, 6)
      .map(m => {
        const riga = attivi().find(p => p.id === m.idProdotto);
        return riga && { testo: `${nomePF(riga)} · ${m.quantita === 1 ? '1 etichetta' : `${m.quantita} etichette`}`, soloTocco: true,
          sotto: `caricate alle ${oraBreve(new Date(millis(m.timestamp)))} · partita ${cifrePartita(riga.partita) || '—'} · scaffale ${riga.ubicazione || '—'}`, fn: () => stampaEtichette(riga, m.quantita) };
      }).filter(Boolean);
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

  // C'è nella frase una parola (di almeno quattro lettere) che il programma non conosce? Cioè che non è un numero, non è una delle parole
  // di tutti i giorni di queste frasi, e non sta per intero nel nome o nel colore di un prodotto o nel nome di un filato. È il segno di
  // un nome storpiato dal microfono («sublaim», «verdone», «gins»): lì vale la pena chiedere all'AI. Se sbaglia per eccesso costa solo
  // due secondi; non decide niente.
  const PAROLE_COMUNI = new Set(('ho abbiamo fatto fatta fatti fatte faccio carico caricato caricate caricare carica prendo preso prese presi prelevo stampa stampami stampare etichetta etichette rocca rocche box scatola scatole cartone cartoni '
    + 'chilo chili della delle dello degli dalla dalle nella nelle sulla sulle alla alle questo questa quello quella oggi adesso stamattina ieri partita nuova scaffale filato cordino cordini prodotto colore tipo anche ancora altre altri altro altra '
    + 'sono erano tutto tutti tutte tutta solo sola soli dentro sopra sotto prima dopo poi per favore piacere grazie allora ecco bene '
    + 'nello nella nell nelle negli sullo sugli sulle dallo dagli dalle dello degli allo agli alle quelle quelli quegli questi queste quel nuovo nuove nuovi vecchio vecchia vecchi vecchie messo messa messi messe finito finita finiti finite '
    + 'pronto pronta pronti pronte stesso stessa stessi stesse come quando dove perche cosa quale quali quanto quanta quanti quante mattina sera pomeriggio domani subito appena molto poco tanto troppo sempre forse circa quasi verso senza '
    + 'dietro davanti vicino primo secondo terzo ultimo ultima mezzo mezza meta numero posto magazzino macchina macchine produzione lavorazione stanno stava stavano hanno avevo aveva siamo sono dato data dati date detto detta').split(' '));
  const NUMERO_A_PAROLE = /^(\d+|zero|un[oa]?|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|tredici|quattordici|quindici|sedici|diciassette|diciotto|diciannove|(venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta|cento|duecento|trecento|mille)[a-z]*)$/;
  // (le parole dei nomi si guardano con l'orecchio del programma, paroleNonSentite in nomi.js: «schinni» lo sente come Skinny, e allora
  //  non è una parola sconosciuta; «sublaim», «verdone», «antico» sì)
  function parolaSconosciuta(frase, ancheQueste = null) {
    return paroleNonSentite(frase, attivi(), S().prodotti ?? []).some(x => !NUMERO_A_PAROLE.test(x) && !PAROLE_COMUNI.has(x) && !ancheQueste?.has(x));
  }

  // ── Dalla proposta alla scena: decide tutto valuta()
  // senzaOrdine: ha già detto che quel filato lo carica a parte, fuori dall'ordine in arrivo
  function vai(proposta, senzaOrdine = false) {
    const e = valuta(proposta, S());
    // L'operazione che si sta facendo è quella della proposta arrivata fin qui: le frasi dopo senza un loro verbo («no, il verde») parlano
    // di QUESTA operazione, non di quella del pulsante premuto prima.
    if (modo && ['conferma', 'numero', 'scaffale', 'partita'].includes(e.esito) && NOME_OP[e.proposta?.op] && e.proposta.op !== modo) modo = e.proposta.op;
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
        const mostra = () => {
          const diOperazione = new Set(e.opzioni.map(o => o.proposta?.op).filter(x => x && x !== 'niente')).size > 1;       // la domanda è «quale operazione?»: lì il carico di filato si tocca
          const r = scelte(e.domanda, e.sotto ?? '', e.opzioni.map(o => ({ testo: o.testo, sotto: o.sotto, fn: () => vai(o.proposta), ...(diOperazione && o.proposta?.op === 'carico_filato' ? CARICO_A_TOCCO : {}), ...(o.siATocco ? { soloTocco: true, siATocco: true } : {}) })));
          attesa.proposta = proposta;                // serve se dice uno scaffale che non è tra le scelte
          return r;
        };
        // Un nome detto a metà o storpiato («tai sublaim verdone» → tutti i Thai): prima di far scegliere da un elenco chiedo all'AI
        // se ne riconosce uno. Può solo restringere tra quelli che ho già trovato io, e la scelta va confermata («Ho capito X. È
        // giusto?», in controlli.js). Una volta sola per frase, e mai se lui ha già scelto qualcosa a tocchi.
        const S0 = proposta._scelto ?? {};
        // (e solo se nella frase c'è una parola che non conosco: con «ho fatto trenta rocche di sublime» il colore manca e basta, e
        //  l'AI non avrebbe niente in più su cui decidere)
        if (e.cosa && proposta.frase && !aiFerma && !proposta._aiChiesta && !(proposta.candidatiPF?.length || proposta.candidatiMP?.length) && !S0.tipo && !S0.prodotto && !S0.idMP && !S0.idPF && !S0.senzaAI
          && parolaSconosciuta(proposta.frase))
          return conAI(proposta.frase, 'nome', mostra, { ...proposta, _restringi: true });
        return mostra();
      }
      case 'numero':   return chiediNumero(e.domanda, n => vai(conScelta(e.proposta, { quantita: n })), e.unita ?? 'rocche', undefined, null, null, null, [], e.proposta?.op ?? null);
      case 'scaffale': nuova(); attesa = { tipo: 'scaffale', ok: s => vai(conScelta(e.proposta, { scaffale: s })) };
        return scena({ tipo: 'scaffale', dire: e.domanda, sotto: e.sotto ?? 'Dimmi le due lettere e il numero, per esempio «A B 11», oppure toccali qui sotto.' });
      case 'partita':  nuova(); attesa = { tipo: 'partita', ok: t => vai(conScelta(e.proposta, { partita: t })) };
        return scena({ tipo: 'partita', dire: e.domanda, sotto: 'Dimmi o scrivi il numero della partita, oppure usa i tasti.' });
      case 'rifiuto':  nuova();
        return scena({ tipo: 'scelte', tono: 'errore', dire: e.dire, sotto: e.sotto ?? '', pulsanti: [
          ...(e.motivo === 'numero' ? [P('Cambio il numero', () => chiediNumero('Dimmi il numero giusto.', n => vai(conScelta(proposta, { quantita: n })), e.unita ?? (proposta.op === 'etichette' ? 'etichette' : proposta.op === 'carico_rocche' ? 'rocche' : 'box')))] : []), casaP()] });
      // so cosa vuole fare ma non di quale prodotto o filato (il microfono storpia i nomi): chiedo all'AI i candidati, che i
      // controlli gli faranno confermare («Ho capito X. È giusto?»)
      case 'non_trovato': return (e.cosa === 'prodotto' || e.cosa === 'filato') && proposta.frase && !aiFerma ? conAI(proposta.frase, 'nome', () => nonTrovato(e.cosa, proposta), proposta) : nonTrovato(e.cosa, proposta);
      case 'palmare':  return finale('Le rocche si prelevano col palmare.', 'Ti dice lui cosa prendere e in quale scaffale: qui non registro niente.');
      case 'arrivo':   return flussoArrivo(e.idOrdine, proposta.frase ?? '');
      case 'annulla':  return chiediAnnulla();
      case 'niente':   return inizio('Va bene, non registro niente.', 'Dimmi di nuovo cosa vuoi fare.');
      default:         return nonTrovato('operazione', proposta);
    }
  }
  // ── L'AI (ai.js). Entra solo dove il programma da solo non arriva: una frase di cui non ha capito niente ('frase'), un nome
  //    che non riconosce ('nome'), una domanda a cui non sa rispondere ('domanda'). Propone e basta: quello che dice passa dagli
  //    stessi controlli di ogni altra proposta, e di suo non conferma e non registra niente. Se non c'è, non risponde o risponde
  //    male, si fa quello che si faceva senza (altrimenti).
  // conVerbo: la domanda aveva dentro anche un verbo di operazione («ho fatto trenta rocche…, dove le metto?»).
  async function conAI(testo, cosa, altrimenti, proposta = null, conVerbo = false, servonoSchede = false) {
    // Due risposte dell'AI si tengono da parte per la stessa frase (diciannovesima passata), così non la si richiama e non si perde:
    //  · «altrove»: la frase ridetta deve avere la stessa risposta («da qui non si fa»), non «Cosa devo fare?»;
    //  · la proposta avuta quando chiedevo SOLO «altrove»: serve subito dopo, se lui sceglie l'operazione e resta da capire il nome
    //    storpiato («tai sublaim verdone trenta rocche» → «Cosa devo fare?» → «caricare rocche» → «Ho capito Thai Sublime Verde…»).
    let r = risposteAI.get(testo) ?? null, timer;
    if (!r) {
      if (!ai || occupato || chiesteAI.has(testo)) return altrimenti();
      chiesteAI.add(testo);
      occupato = true;
      // un tetto suo, qualunque cosa faccia il collegamento (un token che non arriva, una risposta che non finisce): la conversazione non
      // resta mai ferma ad aspettare l'AI
      const tetto = new Promise(fatto => { timer = setTimeout(() => fatto(null), attesaAI); });
      try { r = await Promise.race([Promise.resolve().then(() => ai(testo, S(), adesso())), tetto]); } catch { /* resta null: si fa come senza */ } finally { clearTimeout(timer); occupato = false; }
      if (r?.tipo === 'altrove' || (cosa === 'altrove' && r?.tipo === 'operazione')) risposteAI.set(testo, r);
    }
    // UNA COSA CHE QUESTA SCHERMATA NON FA («voglio aggiungere un articolo», «scrivi in bacheca…»): l'AI dice solo A QUALE PARTE del
    // programma appartiene, scegliendo da un elenco chiuso; la frase è del programma (ALTROVE), quindi si può anche dire a voce. Invece di
    // «Non ho capito» lui sa che da qui non si fa, e dove si fa. Non per un nome non riconosciuto: lì so già cosa vuole fare.
    // (la parte si cerca solo tra le voci scritte qui: «constructor», «__proto__» non sono voci)
    // (e non al posto di una risposta che il programma ha già: una domanda precisa, «cosa sta finendo di giletti?»)
    if (r?.tipo === 'altrove' && cosa !== 'nome' && !(cosa === 'domanda' && servonoSchede) && typeof r.dove === 'string' && Object.hasOwn(ALTROVE, r.dove)) {
      nuova(); modo = null;
      return scena({ tipo: 'scelte', dire: ALTROVE[r.dove], sotto: 'Non ho registrato niente. Per andare all\'app di sempre tocca «Menu» in alto.', sentito: testo, pulsanti: [casaP()] });
    }
    if (cosa === 'altrove') return altrimenti();                             // lì dell'AI vale solo «altrove»: per tutto il resto resta la domanda del programma
    if (!r || (r.tipo !== 'operazione' && r.tipo !== 'risposta')) return altrimenti();
    if (r.tipo === 'risposta') {
      // Il testo dell'AI si usa solo per rispondere a una DOMANDA. Se lui non ha fatto una domanda (una frase non capita, un nome non
      // riconosciuto) una frase dell'AI potrebbe sembrare un «Fatto»: lì non si mostra mai.
      if (cosa !== 'domanda') return altrimenti();
      // LA VOCE NON LEGGE MAI IL TESTO DELL'AI (dodicesima passata: tre passate di fila una sua frase è riuscita a sembrare un «fatto»).
      // A voce va solo testo del programma: cosa ha trovato, coi numeri letti dalle schede. La frase dell'AI, se passa i controlli di
      // ai.js, resta scritta in piccolo sotto; se nella domanda c'era un'operazione («ho messo trenta rocche…, va bene?») nemmeno quella.
      const elenco = Array.isArray(r.elenco) ? r.elenco : [], lettura = typeof r.lettura === 'string' ? r.lettura : '';
      // (dal 05/12 la nota scritta si mostra SEMPRE che c'è, anche quando nella domanda c'era un'operazione: è il solo posto dove lui
      //  trova la risposta dell'AI. Passa da un filtro suo, notaScritta in ai.js, e non va mai alla voce.)
      const scritta = typeof r.nota === 'string' && r.nota ? `L'assistente dice: «${r.nota}»` : '';
      if (!elenco.length && (!scritta || servonoSchede)) return altrimenti();
      nuova(); modo = null;
      const testa = conVerbo ? 'Non ho registrato niente: l\'ho presa per una domanda.' : elenco.length ? 'Ecco cosa ho trovato.' : 'Su questo non ho numeri da leggerti.';
      const dire = [testa, elenco.length ? lettura : 'Guarda la nota scritta qui sotto.'].filter(Boolean).join(' ');
      return scena({ tipo: 'elenco', dire, sotto: ['Non ho registrato niente: è solo una risposta.', scritta].filter(Boolean).join(' · '), elenco, pulsanti: [casaP()] });
    }
    if (cosa === 'domanda') return altrimenti();                             // una domanda non diventa mai un'operazione
    const p = r.proposta ?? {}, pf = Array.isArray(p.candidatiPF) ? p.candidatiPF : [], mp = Array.isArray(p.candidatiMP) ? p.candidatiMP : [];
    if (cosa === 'nome') {
      // l'operazione e il numero li ha già letti il programma dalla frase: dell'AI si prendono solo i candidati del tipo giusto
      const suoi = DI_ROCCHE.has(proposta.op) ? { candidatiPF: pf, candidatiMP: [] } : { candidatiPF: [], candidatiMP: mp };
      return suoi.candidatiPF.length || suoi.candidatiMP.length ? vai({ ...proposta, ...suoi, _aiChiesta: true }) : altrimenti();
    }
    // non avevo capito niente: anche l'operazione è una sua ipotesi, e prima di tutto gliela faccio confermare
    const op = p.op;
    if (op === 'prelievo_rocche') return vai(daFuori({ op, candidatiPF: pf }, testo));          // lo dirà: le rocche si prelevano col palmare
    if (!VUOI[op]) return altrimenti();
    const si = () => (op === 'arrivo' ? flussoArrivo(null, testo, fornitoriDetti(testo, S().prodotti ?? []))
      : vai(conScelta(daFuori({ op, candidatiPF: pf, candidatiMP: mp, quantita: p.quantita ?? null }, testo), { op, opOk: true })));
    return scelte(`Ho capito che vuoi ${VUOI[op]}. È giusto?`, '', [{ testo: 'Sì', fn: si }, { testo: 'No', sotto: 'non registro niente', fn: () => lasciaStare() }], { sentito: testo });
  }
  function nonTrovato(cosa, p) {
    nuova();
    const op = p?.op, pulsanti = [];
    const dire = cosa === 'filato' ? 'Non ho capito quale filato.' : cosa === 'prodotto' ? 'Non ho capito quale prodotto.' : cosa === 'ordine' ? 'Non trovo più questo ordine.' : 'Non ho capito cosa vuoi fare.';
    // Il pulsante grande di quell'operazione si accende (così la frase dopo, col solo nome, la completa) soltanto se la frase ha detto
    // DI COSA parla: «carico trenta rocche di…», «prendo due box di…». Con «carico» da solo, o «sì, lo carico», le rocche sono solo la
    // materia di riserva: la frase dopo («verde indorama, tre») diventava un carico di rocche che nessuno aveva chiesto.
    const dettaLaMateria = /\b(rocc(a|he)|etichett[ae]|box|scatol[ae]|carton[ei]|filat[oi]|chil[oi]|kg)\b/.test(norm(p?.frase ?? ''));
    // (le etichette e l'ordine hanno una materia sola: lì non c'è dubbio. Se l'operazione l'ha scelta lui da un elenco, vale. In ogni
    //  altro caso il pulsante grande di PRIMA si spegne: «Prendo filato» → «voglio caricare» → «tornado limone, tre» non è un prelievo.)
    const senzaDubbio = op === 'etichette' || op === 'ordine_filato';
    const accendi = () => { modo = (dettaLaMateria || senzaDubbio || modo === op || !!p?._scelto?.opOk) ? op : null; };
    if (cosa === 'prodotto' && (op === 'carico_rocche' || op === 'etichette')) { pulsanti.push(P('Scelgo dall\'elenco', () => guidaRocche(op))); accendi(); }
    if (cosa === 'filato' && NOME_OP[op]) { pulsanti.push(P('Scelgo dall\'elenco', () => guidaFilato(op))); accendi(); }
    pulsanti.push(casaP());
    return scena({ tipo: 'scelte', dire, sotto: 'Riprova con altre parole, oppure scegli dall\'elenco.', sentito: p?.frase ?? '', pulsanti });
  }
  // «tutti»: quando la risposta più comune è un numero che il programma sa già (i chili ordinati), c'è un pulsante che lo dice,
  // e a voce vale «tutti», «sono arrivati tutti». Il numero resta una risposta sua: senza tocco o parola non si dà per buono.
  // soggetto: la riga dell'arrivo di cui si chiede. La risposta può ripeterne il nome («sessanta chili di cuoio») senza per questo
  // diventare una frase nuova.
  // torna: come si torna alla lista dell'arrivo senza perdere le righe (se la risposta parla della riga ma non è un numero).
  // vicine: le altre righe dello stesso arrivo (una frase che ne nomina una parla ancora di questo arrivo: si torna alla lista).
  // op: l'operazione di cui si chiede il numero, quando la domanda nasce da una proposta (serve a riconoscere il verbo di un'ALTRA operazione nella risposta)
  function chiediNumero(dire, ok, unita = 'rocche', sotto, tutti = null, soggetto = null, torna = null, vicine = [], op = null) {
    nuova();
    attesa = { tipo: 'numero', ok, unita, tutti, soggetto, torna, vicine, op };
    return scena({ tipo: 'numero', dire, sotto: sotto ?? 'Dillo, scrivilo, oppure usa i tasti.', titolo: TITOLO_NUMERO[unita] ?? 'Quantità',
      pulsanti: [...(tutti != null ? [P(`Tutti e ${tutti}`, () => ok(tutti), { stile: 'si' })] : []), ...(torna ? [P('Torna alle righe', torna)] : [])] });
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
  function cartello(e, { seMolto, frase = '', seNo = null, correggi = null, arrivo = false, lista = null }) {
    nuova();
    const chiave = nuovaChiave(), c = e.cartello;
    const si = () => (c.molto ? seMolto() : registra(e, chiave, storico(frase)));
    const no = seNo ?? (() => inizio('Va bene, non registro niente.', 'Dimmi di nuovo cosa vuoi fare.'));
    attesa = { tipo: 'conferma', si, no, correggi, arrivo, lista, op: e.proposta?.op ?? null, unita: c.unita, quanti: c.quanti ?? null, vietati: numeriVietati(e) };
    const aTocco = e.proposta?.op === 'carico_filato';
    return scena({ tipo: 'cartello', dire: aTocco ? `${c.dire} Se è giusto tocca il SÌ sullo schermo.` : c.dire, sotto: aTocco ? 'Il carico di filato si conferma col tocco.' : (c.sotto ?? ''), cartello: c,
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
    detta(s.chiave);
    // (resta in mente ancora per un po', contando da ADESSO: se alla domanda non tocca e ridice la stessa operazione, o dice «torna
    //  all'inizio» e poi la rifà, la domanda torna. Prima qui si dimenticava, e la guardia si saltava a voce. Il Sì toccato passa.)
    risolta = { chiave: s.chiave, azione: s.azione, testo: s.testo, ora: s.ora, esito: 'registrata', detta: true, vista: adesso() };
    const si = () => { doppioToccato.add(chiave); return registra(e, chiave, frase); }, no = () => inizio('Va bene, non registro altro.', 'Qui sotto c\'è l\'ultima cosa fatta.');
    // (Ventiduesima passata: la domanda era solo scritta sotto, e la voce legge solo la frase grande. Chi ascolta sentiva «…era stata
    //  registrata» e rispondeva «ok», cioè «ho capito»: e si registrava un doppione. Ora la domanda si sente, e qui il SÌ si tocca
    //  sempre, per ogni operazione: è la guardia contro la registrazione doppia. Il «no» a voce vale, perché non scrive niente.)
    attesa = { tipo: 'conferma', si, no, aTocco: true };
    return scena({ tipo: 'scelte', tono: 'errore', dire: `L'operazione di prima era stata registrata: ${s.testo}, delle ${oraBreve(new Date(s.ora))}. Vuoi registrare anche questa? Tocca la risposta sullo schermo.`, sotto: 'Vuoi registrare anche questa?',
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
      // la lettura del magazzino è caduta, o manca la rete: i controlli lavorerebbero su numeri vecchi. Non si registra.
      const guasto = fermo();
      if (guasto) return nonAdesso(guasto, () => registra(e, chiave, frase));
      // una sola operazione in dubbio per volta: prima di registrarne un'altra si chiarisce quella. E se risulta registrata
      // lo dico e richiedo il Sì: può darsi che stia ripetendo proprio quella, credendo che non fosse andata.
      // Lo stesso vale per un dubbio che si è chiarito da solo senza che nessuna scena lo dicesse (la risposta arrivata in
      // ritardo): se non l'ha ancora visto, o se sta rifacendo proprio quell'operazione.
      // (un esito non ancora detto lasciato nella memoria da un'altra scheda, o dalla pagina di prima: vale se è la STESSA operazione)
      if (!risolta) { const r = risoltaInMemoria(); if (r && r.chiave !== chiave && !dette.has(r.chiave) && !esiti.has(r.chiave)) risolta = { ...r, esito: 'registrata', detta: false, daMemoria: true }; }
      const stessaDiPrima = () => JSON.stringify(risolta.azione) === JSON.stringify(a);
      if (risolta?.esito === 'registrata' && risolta.chiave !== chiave && !doppioToccato.has(chiave)
        && (risolta.daMemoria ? stessaDiPrima() : (!risolta.detta || (adesso() - (risolta.vista ?? risolta.ora) < RIPETE_ENTRO && stessaDiPrima())))) {
        // …ma prima la rileggo: da un'altra scheda può essere stata annullata nel frattempo, e allora non c'è più niente da dire
        // (se non riesco a leggerla resta com'era: lo dico e chiedo)
        const r = risolta;
        let ancora; try { ancora = await conTempo(azioni.recupera(r.azione, r.chiave)); } catch { ancora = undefined; }
        if (ancora !== null) return eraRegistrata(r, e, chiave, frase);
        detta(r.chiave); if (risolta?.chiave === r.chiave) risolta = null;
      }
      if (sospesa && sospesa.chiave !== chiave) {
        const s = sospesa, x = await chiarisci();
        if (x === null) return daChiarire();
        if (x === 'registrata') return eraRegistrata(s, e, chiave, frase);
        if (x === 'no') daDireDopo(s, 'no');
      } else if (!sospesa) {
        // …e per il dubbio lasciato nella memoria da un'altra scheda: se risulta registrato lo dico e richiedo il Sì (dalla
        // memoria non lo tolgo: lo chiarirà la sua scheda)
        const s = dubbioAltrui(chiave);
        // se non riesco a leggerlo (errore dell'archivio, tempo scaduto) non posso dire «non c'è»: lo prendo in carico, e prima si capisce
        let v;
        if (s) { try { v = await conTempo(azioni.recupera(s.azione, s.chiave)); } catch { sospesa = { ...s, inCorso: false, adottato: true }; return daChiarire(); } }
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
      const segno = primaDiScrivere();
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
      esiti.set(chiave, 'registrata'); detta(chiave);
      if (sospesa?.chiave === chiave) sospendi(null);
      if (risolta?.chiave === chiave || risolta?.detta) risolta = null;        // l'ha vista, e nel frattempo ha registrato altro: non serve più
      const quando = trovata ? oraDelSi.get(chiave) : ora;
      if (eraInDubbio || trovata) ricordaSeUltima(testo, r.annulla, quando); else ricorda(testo, r.annulla, quando);
      await dopoScrittura(trovata ? null : segno);
      return fatto(e, r);
    } catch (err) {
      return errore(err, () => registra(e, chiave, frase));
    } finally {
      occupato = false;
    }
  }
  function nonAdesso(guasto, riprova) {
    nuova(); modo = null;
    return scena({ tipo: 'scelte', tono: 'errore', dire: 'Adesso non posso registrare.', sotto: guasto, pulsanti: [P('Riprova', riprova, { stile: 'blu' }), casaP()] });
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
        detta(chiave); if (risolta?.chiave === chiave) risolta = null;       // lo vede adesso: «Fatto»
        await dopoScrittura(null);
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
    // numeri scritti «2-3» o «2/3»: due o tre? due terzi? Non lo so, e non spunto niente
    if (/\d\s*[-\/]\s*\d/.test(String(testo))) return { ...DUBBIO, nomina: true };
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
    // «è arrivata la nocciola, la castagna oggi»: l'«arrivata» è della nocciola, della castagna dice solo «oggi» (arriva oggi?)
    if (nominate.length > 1 && altre.some(d => TEMPO_ARRIVO.has(d.x) && d.i > primo)) return DUBBIO;
    if (!speciali.length) {
      if (!nominate.length) return numeri.length || haSolo ? DUBBIO : { tipo: 'tutte' };      // («è arrivata solo una riga»: «solo» senza dire quale non è «tutto»)
      if (haSolo && haTutto) return DUBBIO;                                    // «tutto» e «solo» insieme: non so quale dei due vale
      if (nuda && w[0] === 'e') return DUBBIO;                                 // «e la castagna» detto a voce è «e la castagna?»: sta chiedendo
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
            { testo: 'Lo carico senza ordine', sotto: 'entra in magazzino così com\'è', fn: () => vai(base('carico_filato', frase, q.length === 1 ? q[0].valore : null)), ...CARICO_A_TOCCO }, voceNuovo]);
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
            ? chiediNumero(`${r.nome}: quanti chili sono arrivati?`, x => { r.chili = x; r.box = null; return ridisegna(); }, 'chili', `Ordinati: ${r.ordinati} chili.`, null, r, ridisegna, righe.filter(x => x !== r))
            : chiediNumero(`${r.nome}: quanti box sono arrivati?`, x => { r.box = x; return ridisegna(); }, 'box', `Ordinati: ${r.ordinati} box.`, null, r, ridisegna, righe.filter(x => x !== r)))) : null })),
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
      return chiediNumero(e.domanda, n => { r[campo] = n; return chiudiArrivo(ordine, righe, frase, sicuro); }, e.unita ?? 'box', e.sotto, campo === 'chili' ? (e.tutti ?? null) : null, r, lista, righe.filter(x => x !== r));
    }
    if (e.esito === 'conferma') return cartello(e, { seMolto: () => chiudiArrivo(ordine, righe, frase, true), frase, arrivo: true, lista });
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
    const guasto = fermo();
    if (guasto) return nonAdesso(guasto, () => faiAnnulla(perDifferenza, quale));
    occupato = true;
    try {
      const segno = primaDiScrivere();
      const r = await conTempo(azioni.annulla(u.ricetta, { perDifferenza }));
      if (r.daConfermare) {
        nuova();
        const si = () => faiAnnulla(r.perDifferenza, quale), no = () => inizio('Va bene, lascio tutto com\'è.');
        attesa = { tipo: 'conferma', si, no, annullo: true };
        return scena({ tipo: 'scelte', dire: r.dire, pulsanti: [P('Sì, annulla', si, { stile: 'no' }), P('No, lascia così', no)] });
      }
      dimentica();
      if (risolta && risolta.ora === u.ora && risolta.testo === u.testo) { detta(risolta.chiave); risolta = null; }   // era quella rimasta in dubbio: adesso non è più registrata
      await dopoScrittura(segno);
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
        ...pf.map(g => { const tot = g.righe.reduce((s, x) => s + (x.quantitaRocche ?? 0), 0); const dove = new Set(g.righe.filter(x => (x.quantitaRocche ?? 0) > 0).map(x => x.ubicazione || '—')).size; return `${nomePF(g)}: ${tot === 1 ? '1 rocca' : `${tot} rocche`}${dove > 1 ? ` in ${dove} scaffali` : ''}`; }),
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
    // Le altre parole: tolti il numero e la SUA unità (una sola, quella che il numero porta con sé). Un'altra parola di unità
    // resta, e cambia il senso: «diciotto chili per cartone», «trenta per scatola» non sono la quantità.
    let unitaTolta = !q[0].unita;
    const altre = norm(testo).replace(CORTESIA, ' ').split(' ').filter(x => {
      if (!x || /^\d+$/.test(x) || numeroDa(x) !== null) return false;
      if (!unitaTolta && classeUnita(x)) { unitaTolta = true; return false; }
      return true;
    });
    if (!altre.every(x => PAROLE_NUMERO.has(x))) return 'contorno';               // c'è una parola che può cambiare il senso del numero
    return q[0].valore;
  }
  // La risposta a una domanda su una riga dell'arrivo, tolto il nome di quella riga («sessanta chili di cuoio» → «sessanta chili di»)
  function senzaSoggetto(testo, soggetto) {
    const w = norm(testo).split(' ').filter(Boolean), M = menzioni(w, [soggetto]);
    if (!M.lista.length) return testo;
    const via = new Set(M.lista.flatMap(m => Array.from({ length: m.n }, (_, k) => m.i + k)));
    return w.filter((_, i) => !via.has(i)).join(' ');
  }
  // Il numero della partita detto in risposta alla domanda. Vale la partita detta con la sua parola («partita dodici»), oppure un
  // numero NUDO: senza unità, senza uno scaffale nella frase, e con attorno solo parole di contorno. «La metto in a b tre»,
  // «trenta rocche», «ne ho fatte trenta» non sono un numero di partita: creare una riga con la partita sbagliata è l'errore peggiore.
  function partitaDettaDa(testo) {
    const L = leggiFrase(testo);
    if (L.partite.length === 1 && !L.partite[0].rotta) return L.partite[0].testo;
    const q = L.numeri.filter(n => n.valore !== null);
    if (L.partite.length || L.scaffali.length || L.numeri.length !== 1 || q.length !== 1) return null;
    if (q[0].ruolo !== 'quantita' || q[0].unita || q[0].conUnita) return null;
    const altre = norm(testo).split(' ').filter(x => x && !/^\d+$/.test(x) && numeroDa(x) === null);
    return altre.every(x => PAROLE_PARTITA.has(x)) ? String(q[0].valore) : null;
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
  const TOCCA_IL_SI = () => (corrente.tipo === 'cartello' ? 'Guarda il cartello: se è giusto tocca SÌ sullo schermo, altrimenti tocca NO.' : 'Tocca una delle scelte sullo schermo.');
  const DETTO_A_TOCCO = () => (attesa?.op === 'carico_filato' ? 'Il carico di filato si conferma col tocco.' : 'Qui si risponde col tocco.');

  // ── Le porte per la pagina
  async function frase(testo) {
    testo = String(testo ?? '').trim();
    if (!testo || occupato) return corrente;
    // le parole scritte su un pulsante dello schermo valgono come toccarlo («sì, annulla», «no, lascia così», «sì, sono sicuro»)
    const detto = norm(testo);
    // (non i pulsanti che si scelgono solo col tocco; e se due pulsanti hanno lo stesso testo non se ne preme nessuno)
    const stessi = [...(corrente?.pulsanti ?? []), ...(corrente?.tasti ?? []), ...(corrente?.domande ?? [])].filter(b => !b.soloTocco && norm(b.testo) === detto);
    // …ma non il pulsante di CONFERMA quando la frase di prima non è stata capita («sì, confermo», «sì, annulla», «sì è arrivato
    // tutto»): lì il Sì si tocca, come per il «sì» semplice. La frase prosegue, e più sotto trova la risposta giusta.
    // IL CARICO DI FILATO SI SCEGLIE E SI CONFERMA SOLO COL TOCCO (dalla diciottesima passata). È un'operazione rara (il filato entra
    // quasi sempre da un arrivo) e fa salire la giacenza: per cinque passate di fila il difetto grave è stato una strada nuova, a voce,
    // verso questo cartello. Così, da qualunque frase ci si arrivi, senza guardare lo schermo e toccare non si scrive.
    const filatoATocco = attesa?.tipo === 'conferma' && (attesa.op === 'carico_filato' || !!attesa.aTocco);
    const confermaBloccata = (!!attesa?.nonCapita || filatoATocco) && stessi.length === 1 && !!attesa.si && passi[stessi[0].id] === attesa.si;
    if (detto && stessi.length === 1 && passi[stessi[0].id] && !confermaBloccata) return passi[stessi[0].id]();
    let c = capisci(testo, S(), { modo });
    // I modi «larghi» di chiedere il consiglio del giorno («cosa mi consigli?», «da dove comincio?») valgono quando lo schermo è libero.
    // Con un cartello o una domanda aperti sono una domanda qualunque, come prima: non devono portarsi via quello che c'è.
    // (un elenco di scelte aperto non è una cosa da proteggere: lì il consiglio vale come a schermo libero)
    if (attesa && attesa.tipo !== 'scegli' && c.tipo === 'domanda' && c.giornata) c = { ...c, quale: 'altro' };
    // Con qualcosa di aperto che non è un elenco di scelte (un cartello, una domanda «quanti?», la lista di un arrivo) per questa frase
    // l'AI non si chiama sui nomi, da nessuna strada: lì una frase strana è più facilmente una risposta detta male. (Un tocco la riaccende.)
    aiFerma = !!attesa && attesa.tipo !== 'scegli';   // (con un elenco di scelte aperto, come dopo «Caricare rocche», l'AI serve eccome)
    const a = attesa;
    const consumata = f => { detti.push(testo); return f(); };            // una risposta: resta nello storico insieme alla frase
    const fraseNuova = () => nominaQualcosa(testo);
    // un carico che nomina una riga dell'arrivo è la merce di quell'ordine («carica i tre box di castagna»); se dice «rocche» è il
    // carico di un prodotto finito, un'altra operazione («carico trenta rocche di thai sublime castagna»)
    // (se però dice anche un'unità del filato, «carico tre box di castagna, rocche», resta la merce dell'ordine)
    const caricoDiRiga = () => c.tipo === 'proposta' && /^carico_/.test(c.proposta.op) && (!/\brocc(a|he)\b/.test(norm(testo)) || /\b(box|scatol[ae]|carton[ei]|chil[oi]|kg)\b/.test(norm(testo)));
    const altraOp = () => c.tipo === 'proposta' && c.proposta.op !== 'arrivo' && !caricoDiRiga();                       // nomina un prodotto o un filato: è un comando nuovo, non la risposta («le ho caricate in a b tre» invece è la risposta)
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
        // Dopo una frase che non ho capito, un «sì» a voce non conferma: può voler dire «sì, è da cambiare», o lui può credere che la
        // frase sia stata applicata («trentacinque rocche, non trenta» → «sì»). Il Sì si tocca, guardando quello che c'è scritto.
        const nonCapita = (dire, sotto) => { a.nonCapita = true; return ripeti(dire, sotto); };
        // (vale per ogni modo di dire sì: «sì», «sì, confermo», le parole del pulsante, «sì, sono trenta»)
        if (a.nonCapita && (c.tipo === 'si' || confermaBloccata || siConLaQuantita(testo, a)))
          return ripeti('La frase di prima non l\'ho capita: non ho cambiato niente.', corrente.tipo === 'cartello' ? 'Se quello che vedi è giusto tocca SÌ sullo schermo, altrimenti tocca NO.' : 'Tocca una delle scelte sullo schermo.');
        if (filatoATocco && (c.tipo === 'si' || confermaBloccata || siConLaQuantita(testo, a)))
          return ripeti(DETTO_A_TOCCO(), TOCCA_IL_SI());
        if (c.tipo === 'si' || c.tipo === 'no') return c.tipo === 'si' ? a.si() : a.no();
        if (c.tipo === 'domanda' && c.quale === 'altro') return ripeti(toccaSiONo());          // «va bene?», «giusto?»: sta chiedendo a me, e la risposta è sullo schermo
        if (siConLaQuantita(testo, a)) return a.si();
        // Davanti al cartello di un arrivo, quello che dice dell'arrivo («manca la castagna», «la castagna è col corriere», «due box»)
        // da qui non cambia niente: si torna alla lista, con le righe com'erano, e lì le sistema. Il cartello di prima non vale più.
        if (a.arrivo && a.lista && (c.tipo === 'cosa_fare' || c.tipo === 'non_capito' || (c.tipo === 'negazione' && c.senzaVerbo) || (c.tipo === 'proposta' && c.proposta.op === 'arrivo') || (leggiFrase(testo).numeri.length > 0 && !comando(c)))) {
          a.lista(); attesa.nonCapita = true;
          return ripeti('Non ho registrato niente, e le righe sono rimaste com\'erano.', 'Guardale qui sotto: tocca quelle da cambiare, poi il pulsante verde.');
        }
        if (a.correggi) {
          const n = correzioneDetta(testo, a);
          if (Number.isInteger(n)) return consumata(() => a.correggi(n));
          if (n === 'dubbio') return nonCapita('Non ho capito se è il numero da cambiare.', `Il numero è rimasto ${a.quanti}. Se è giusto tocca SÌ; per cambiarlo dimmi il numero con ${a.unita === 'box' ? 'i box' : a.unita === 'chili' ? 'i chili' : a.unita === 'etichette' ? 'le etichette' : 'le rocche'}, per esempio «cinquanta ${a.unita ?? 'rocche'}».`);
        } else if (leggiFrase(testo).numeri.length && !comando(c)) return nonCapita('Non ho capito.', toccaSiONo());
        // nomina un prodotto o un filato senza dire cosa farne («no, il limone»): davanti a un cartello è la stessa operazione
        // su un'altra cosa; dove l'operazione non c'è (un annullo, le etichette) resta tutto com'è
        // (non quando la domanda nasce da una regola che ha letto il verbo e non si fida: «ho fatto tre box di verde», «ho caricato il
        //  carrello…», «ho preso… dal corriere», «mi hanno portato…». Lì si chiede anche davanti a un cartello.)
        // (e non quando nella frase c'è una parola che non conosco, tolte quelle di chi si corregge: «sposta le rocche del verde»,
        //  «metti un avviso sul verde» non sono «un nome senza verbo». Lì resta tutto com'è, e il «sì» a voce non vale più.)
        // Un'AGGIUNTA non è una correzione («e anche due box di verde», «poi venti di thai sublime verde»): prima il cartello di prima
        // spariva in silenzio, col sì si scriveva solo la cosa nuova e lui credeva fatte tutte e due. Una cosa per volta: resta tutto com'è.
        if ((c.tipo === 'cosa_fare' || c.tipo === 'proposta') && (/^(e|ed)\b/i.test(testo.trim()) || /\b(anche|pure|poi|ancora|inoltre|piu|altri|altre|dopo|adesso)\b/.test(norm(testo))) && nominaQualcosa(testo)) return nonCapita('Non ho capito.', toccaSiONo());
        // Col pulsante grande acceso una frase senza verbo è l'operazione del pulsante, e così «devo tre box di verde», «sposta le rocche
        // del verde» saltavano il controllo qui sotto. Vale lo stesso: con una parola che non conosco non è una correzione.
        if (c.tipo === 'proposta' && !operazioneDetta(testo).operazione && nominaQualcosa(testo) && parolaSconosciuta(testo, PAROLE_DI_CHI_SI_CORREGGE)) return nonCapita('Non ho capito.', toccaSiONo());
        if (c.tipo === 'cosa_fare' && !c.voci && !c.arrivo && !c.perRegola) {
          if (a.op && NOME_OP[a.op] && !parolaSconosciuta(testo, PAROLE_DI_CHI_SI_CORREGGE)) { detti = []; return vai(base(a.op, testo, c.quantita)); }
          return nonCapita('Non ho capito.', toccaSiONo());
        }
        // Una frase che dice un'operazione ma non nomina niente («sì, lo carico», «carico», «no, lo prendo», «sì, caricali»): davanti a un
        // cartello o a una domanda sì/no non è un comando nuovo, e NON è un sì. Resta tutto com'è, come per ogni frase non capita, e il
        // «sì» a voce dopo non vale più: si tocca. (Diciannovesima passata: il cartello spariva e la frase dopo poteva diventare un'altra
        // operazione. Ventesima: «sì» più un verbo, preso per un sì, confermava anche il cartello dell'operazione contraria. Ventunesima:
        // rispondere «per confermare di' solo sì» dopo «no, lo prendo» o «no, l'ho già caricato» era il programma a chiedere il sì
        // sbagliato. Quindi: nessuna conferma col verbo e nessun invito.) Vale anche quando la frase, col pulsante grande acceso, è
        // diventata la domanda «Cosa vuoi fare?» (le voci): davanti a un cartello quella domanda non lo sostituisce.
        // («ordino» all'orecchio del programma somiglia a «Cordino»: qui è il verbo, e non conta tra i nomi.)
        const soloVerbo = (c.tipo === 'proposta' && c.proposta.op !== 'arrivo') || (c.tipo === 'cosa_fare' && !!c.voci && !c.arrivo);
        if (soloVerbo && !nominaQualcosa(norm(testo).replace(/\bordin[oa]\b/g, ' ')))
          return filatoATocco ? ripeti(DETTO_A_TOCCO(), TOCCA_IL_SI()) : nonCapita('Non ho capito.', toccaSiONo());
        // una frase senza capo né coda (o un «non…» senza verbo): resta tutto com'è, e il «sì» a voce non vale più
        if (c.tipo === 'non_capito' || (c.tipo === 'negazione' && c.senzaVerbo)) return nonCapita('Non ho capito.', toccaSiONo());
      }
      if (a.tipo === 'arrivo') {
        // dopo una frase su questo arrivo che non ho capito, un «sì» a voce non conferma: lui può credere che la frase sia stata
        // applicata («sono arrivati 2-3 box di castagna» → «sì»). Le righe si guardano, e si conferma col pulsante.
        if (a.nonCapita && (c.tipo === 'si' || confermaBloccata)) return ripeti('La frase di prima non l\'ho capita: le righe sono rimaste com\'erano.', 'Guardale qui sotto e tocca quelle da cambiare; quando sono giuste, tocca il pulsante verde.');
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
        const altraOperazione = c.tipo === 'proposta' && c.proposta.op !== 'arrivo' && !(nominaRiga && caricoDiRiga());
        const altraDomanda = c.tipo === 'domanda' && c.quale !== 'altro' && !parlaDiQui;
        if (!altroArrivo && !esce && !altraOperazione && !altraDomanda) {
          if (nominaRiga && caricoDiRiga())
            return ripeti('Questa merce è nell\'ordine qui sotto.', 'Per caricarla segna le righe che sono arrivate e conferma: così entra in magazzino una volta sola.');
          if (parlaDiQui) { a.nonCapita = true; return ripeti('Non ho capito quali righe.', 'Toccale qui sotto: ogni tocco cambia una riga. Se di una riga è arrivato di meno, tocca «Ne sono arrivati meno».'); }
          // («non è arrivato tutto», «è arrivata metà», «manca qualcosa»: dice che NON è tutto, e io non so quali righe. Niente invito al sì,
          //  e il «sì» a voce dopo non vale più. Ogni frase che resta sulla lista passa di qui, anche quelle che poi finiscono in «Non ho capito.».)
          if (l.tipo !== 'tutte' && DICE_MENO.test(norm(testo))) a.nonCapita = true;      // (se l'ho capita come «tutto», «…non manca niente», il sì resta)
          if (l.tipo === 'tutte' || c.tipo === 'domanda' || (c.tipo === 'proposta' && c.proposta.op === 'arrivo'))
            return ripeti('Le righe sono come le hai lasciate.', !a.si ? 'Tocca le righe che sono arrivate.' : a.nonCapita ? 'Se sono giuste tocca il pulsante verde; altrimenti tocca le righe da cambiare.'
              : 'Se è giusto così di\' «sì» o tocca il pulsante verde; altrimenti tocca le righe da cambiare.');
        }
      }
      if (a.tipo === 'scegli') {
        // (una domanda, «cosa mi consigli?», «cosa devo fare?», «cosa sta finendo?», davanti a «È un'altra volta?», «È quella merce?»,
        //  «Lo hai già ordinato?»: la domanda sì/no resta)
        if (c.tipo === 'domanda' && a.opzioni.some(o => /^(s[iì]|no)(?![a-zà-ù])/i.test(o.testo))) return ripeti('Tocca una delle scelte.');
        if (c.tipo === 'si' || c.tipo === 'no') {
          const adatte = a.opzioni.filter(o => (c.tipo === 'si' ? /^s[iì](?![a-zà-ù])/i : /^no(?![a-zà-ù])/i).test(o.testo));
          if (adatte.length === 1 && adatte[0].siATocco) return ripeti('Qui si risponde col tocco.', 'Tocca una delle scelte sullo schermo.');      // («Sì, è un'altra volta»: una guardia contro il doppione)
          return adatte.length === 1 ? adatte[0].fn() : ripeti('Tocca una delle scelte.');
        }
        // una risposta che comincia con «no» non sceglie mai un pulsante «Sì» («no, il verde» a «Ho capito Thai Sublime Verde. È giusto?»)
        const o = sceltaDetta(testo, /^no\b/.test(norm(testo)) ? a.opzioni.filter(x => !/^s[iì](?![a-zà-ù])/i.test(x.testo)) : a.opzioni);
        // la parola detta è l'inizio di PIÙ scelte («filato» con «Filato che prendo» e «Filato che carico»): non ne scelgo una io e non
        // butto via la domanda. Si tocca.
        // (si guardano le parole che contano: «il filato», «è filato» valgono come «filato»)
        const utile = norm(testo).split(' ').filter(x => x && !/^(il|la|lo|l|i|le|gli|e|un|una|del|della|di|quello|quella)$/.test(x)).join(' ');
        if (!o && utile && a.opzioni.filter(x => (norm(x.testo) + ' ').startsWith(utile + ' ')).length > 1) return ripeti('Tocca una delle scelte.');
        // Tra le scelte c'è il carico di filato, che si sceglie solo col tocco.
        // Le parole dette vanno bene ANCHE per lui («filato» con «Prendo filato» e «Carico filato», «il filato» con «Filato che prendo»
        // e «Filato che carico»): non scelgo io l'altra voce, si tocca.
        const g = gettoni(testo), ancheIlCarico = g.length > 0 && a.opzioni.some(x => x.caricoATocco && g.every(k => gettoni(x.testo).includes(k)));
        if (o && !o.scaffaleNonTraLeScelte && ancheIlCarico) return ripeti('Tocca una delle scelte.');
        if (!o && g.length > 0 && a.opzioni.some(x => x.siATocco && g.every(k => gettoni(x.testo).includes(k)))) return ripeti('Qui si risponde col tocco.', 'Tocca una delle scelte sullo schermo.');   // (le parole di «Sì, è un'altra volta»)
        // Le parole dette vanno bene solo per lui («in magazzino» con «Li carico in magazzino»), o la frase parla di un carico: lo dico,
        // e la domanda resta (non la prendo per una frase nuova).
        if (!o && (ancheIlCarico || (/\bcaric/.test(norm(testo)) && a.opzioni.some(x => x.caricoATocco)))) return ripeti('Il carico di filato si sceglie col tocco.', 'Tocca una delle scelte sullo schermo.');
        if (o?.scaffaleNonTraLeScelte) return a.proposta ? consumata(() => vai(conScelta(a.proposta, { scaffale: o.scaffaleNonTraLeScelte })))
          : ripeti(`${o.scaffaleNonTraLeScelte} non è tra le scelte.`, 'Tocca una delle scelte.');
        if (o) return consumata(o.fn);
      }
      if (a.tipo === 'numero') {
        // la domanda è su una riga dell'arrivo: la risposta può ripeterne il nome («sessanta chili di cuoio»), e si legge senza
        const risposta = a.soggetto ? senzaSoggetto(testo, a.soggetto) : testo, eNuova = () => nominaQualcosa(risposta);
        // «tutti», «sono arrivati tutti»: vale il numero del pulsante «Tutti e N», solo se la frase è tutta lì
        if (a.tutti != null && DICE_TUTTI.test(norm(risposta))) return consumata(() => a.ok(a.tutti));
        // (il verbo di un'altra operazione non è una parola di contorno: «Prendo filato» → «carico tre box» non è «tre»)
        // (l'operazione è quella della domanda, se la domanda la sa; altrimenti quella del pulsante premuto. Senza pulsante: «ho fatto
        //  le rocche di thai sublime verde» → «prendo trenta» non è «trenta».)
        const opQui = a.op ?? modo, famigliaQui = FAMIGLIA_DI[opQui];
        const altraOperazione = !!famigliaQui && opQui !== 'etichette' && !a.soggetto && operazioneDetta(risposta).famiglie.some(f => f !== famigliaQui && !(opQui === 'carico_filato' && f === 'arrivo'));   // («ne sono arrivati tre» al carico di filato è contorno; le etichette non toccano il magazzino: «carico trenta rocche» a «Quante etichette?» sono trenta etichette)
        const n = altraOperazione ? null : numeroDetto(risposta, a.unita);
        if (Number.isInteger(n)) return consumata(() => a.ok(n));
        // Non è il numero. Dalla domanda escono solo i comandi veri (indietro, aiuto, annulla, una domanda) e una frase che nomina un
        // prodotto o un filato (un'operazione nuova). Tutto il resto resta qui, col prodotto già scelto: con un pulsante grande
        // premuto ogni frase diventa una «proposta», e non per questo deve far perdere la strada fatta («trenta, forse quaranta»).
        // Parla proprio della riga della domanda, ma non è un numero («il cuoio non è arrivato», «manca il cuoio», «il cuoio»): si torna
        // alla lista senza perdere le righe; con «non» o «manca» quella riga diventa «non arrivata».
        // (se invece un numero c'è, ma detto in un modo che non vale, si resta sulla domanda: «Dimmi solo il numero»)
        // (dice che NON è arrivata solo una frase che lo dice: «non è arrivato», «manca», «niente», «nessuno»; «non lo so» no. E quella
        // vale anche senza ripetere il nome della riga: la domanda è già su di lei.)
        // …e solo se la frase è fatta TUTTA di parole così: «sono arrivati tutti, non manca niente», «nessun problema», «non sono arrivati
        // tutti» hanno una parola negativa dentro ma dicono un'altra cosa.
        // («non manca», «non ci manca niente», «manca niente», «nessuno manca» vogliono dire che c'è: non sono forme di diceNonArrivata)
        // (non alla domanda sui BOX di una riga a chili: lì i chili arrivati sono già detti, e «nessuno» non vuol dire che manca)
        const nega = !(a.soggetto?.kg && a.unita === 'box') && diceNonArrivata(risposta);
        // («non c'è», «non ci sono» detti qui senza punto di domanda sono la risposta, non una domanda sul magazzino)
        // (anche col nome della riga: «il cuoio non c'è», che da solo il programma prenderebbe per «quanto cuoio c'è?»)
        // (e qualunque domanda il programma ci legga: «non c'è, manca» da solo sarebbe «cosa sta finendo?». Una frase fatta solo delle
        // parole con cui si risponde, senza punto di domanda, parla della riga: o dice «non arrivata», o si resta sulla domanda)
        const parlaDellaRiga = !!a.soggetto && !/\?\s*$/.test(testo) && soloParoleDiRiga(risposta);
        const eDomanda = c.tipo === 'domanda' && !parlaDellaRiga;
        if (a.soggetto && a.torna && (norm(risposta) !== norm(testo) || nega) && !leggiFrase(risposta).numeri.length && !eNuova() && !['indietro', 'aiuto', 'annulla'].includes(c.tipo) && !eDomanda) {
          const r = a.soggetto;
          if (nega) { r.arrivata = false; r.box = null; r.chili = null; }
          a.torna();
          if (!nega) { attesa.nonCapita = true; return ripeti('Non ho capito quanti: le righe sono rimaste com\'erano.', 'Toccale qui sotto per sistemarle.'); }
          return corrente;
        }
        // Nomina un'ALTRA riga di questo arrivo («la nocciola non c'è», «tre box di nocciola») senza punto di domanda: parla ancora di
        // questo arrivo, non del magazzino. Si torna alla lista con le righe com'erano, e le sistema lui (il «sì» a voce lì non conferma).
        // (non un'altra operazione detta col suo verbo, «stampa le etichette di…», «prendo due box di nocciola»: quella esce, come dalla lista)
        if (a.soggetto && a.torna && a.vicine?.length && !/\?\s*$/.test(testo) && !['indietro', 'aiuto', 'annulla'].includes(c.tipo) && !altraOp()
          && menzioni(norm(testo).split(' ').filter(Boolean), a.vicine).lista.length) {
          a.torna();
          attesa.nonCapita = true;
          return ripeti('Non ho capito: le righe sono rimaste com\'erano.', 'Toccale qui sotto per sistemarle.');
        }
        // (una domanda che il programma non sa, «cosa devo dire?», non fa uscire: l'operazione aperta si perderebbe per niente)
        const esce = ['indietro', 'aiuto', 'annulla'].includes(c.tipo) || (eDomanda && c.quale !== 'altro') || (c.tipo === 'negazione' && !c.senzaVerbo);
        if (!esce && !eNuova())
          return ripeti('Dimmi solo il numero.', a.tutti != null ? `Oppure tocca «Tutti e ${a.tutti}».` : undefined);
      }
      // «quale scaffale?», «che numero ha la partita?»: una frase che nomina un prodotto o ha un verbo è una frase nuova, non la risposta
      if (a.tipo === 'scaffale' && !fraseNuova()) {
        const s = leggiScaffale(testo) || (leggiFrase(testo).scaffali.length === 1 ? leggiFrase(testo).scaffali[0] : '');
        if (s) return consumata(() => a.ok(s));
        if ((!comando(c) || (c.tipo === 'domanda' && c.quale === 'altro')) && c.tipo !== 'si' && c.tipo !== 'no') return a.ok(testo);       // non è uno scaffale: lo dirà valuta()
      }
      if (a.tipo === 'partita' && !fraseNuova()) {
        const p = partitaDettaDa(testo);
        if (p) return consumata(() => a.ok(p));
        // Non è un numero di partita. Dalla domanda escono solo i comandi veri; una parola sola scritta com'è sul cartellino
        // («5022-01») la guarda valuta(); tutto il resto resta qui («trenta rocche», «la metto in a b tre»).
        if (!['indietro', 'aiuto', 'annulla', 'si', 'no'].includes(c.tipo) && !(c.tipo === 'domanda' && c.quale !== 'altro') && !(c.tipo === 'negazione' && !c.senzaVerbo))
          return /\s/.test(testo) ? ripeti('Dimmi solo il numero della partita.', 'Per esempio «dodici». Oppure scrivilo com\'è sul cartellino, o usa i tasti.') : a.ok(testo);
      }
    }
    switch (c.tipo) {
      case 'si': case 'no': return ripeti(a ? 'Tocca una delle scelte.' : 'Adesso non c\'è niente da confermare.');
      case 'indietro':  return inizio();
      case 'annulla':   return chiediAnnulla();
      case 'aiuto':     return guida();
      // (con una domanda aperta su un numero, uno scaffale o una partita l'AI non si chiama: lì una frase strana è più facilmente una
      //  risposta detta male che una domanda sul magazzino)
      case 'domanda': {
        // Una domanda PRECISA a cui il programma darebbe la sua risposta generica («c'è abbastanza verde per fare cento rocche di
        // sublime?» → il consiglio su cosa produrre; «da quanto non arriva Giletti?» → l'elenco degli arrivi): prima sento l'AI. Se non
        // c'è o non sa, resta la risposta del programma, come prima.
        const precisa = ((c.quale === 'finendo' || c.quale === 'produrre') && (nominaQualcosa(testo) || fornitoriDetti(testo, S().prodotti ?? []).length > 0))
          || (c.quale === 'arrivare' && /\b(da quanto|quanto tempo|ultima volta|ultimo arrivo|quando e arrivat[oaie]|quando sono arrivat[oaie]|mai arrivat[oaie])\b/.test(norm(testo)));
        // (la domanda precisa non passa dall'AI con un cartello, una domanda o la lista di un arrivo aperti; e se l'AI non porta schede
        //  resta la risposta del programma: una sua frase da sola non la sostituisce)
        const precisaQui = precisa && !aiFerma && c.quale !== 'altro';
        return (c.quale === 'altro' || precisaQui) && !(a && ['numero', 'scaffale', 'partita'].includes(a.tipo)) ? conAI(testo, 'domanda', () => rispondi(c), null, c.conVerbo, precisaQui) : rispondi(c);
      }
      case 'negazione': {
        if (a && c.senzaVerbo) return ripeti('Non ho capito.', 'Riprova con altre parole, oppure tocca una delle scelte.');
        nuova(); modo = null;
        return scena({ tipo: 'scelte', dire: 'Non registro niente.', sentito: testo,
          sotto: c.dubbio ? 'Dalla frase non capisco se è una cosa già fatta, da registrare adesso. Ridimmi solo quello che hai fatto.'
            : vistaUltima() ? 'Se volevi togliere l\'ultima cosa registrata, tocca «Annulla l\'ultima». Altrimenti ridimmi cosa hai fatto.' : 'Ridimmi cosa hai fatto, senza «non».',
          pulsanti: [...(vistaUltima() ? [P('Annulla l\'ultima', () => chiediAnnulla())] : []), casaP()] });
      }
      case 'proposta':
        detti = [];
        return c.proposta.op === 'arrivo' ? flussoArrivo(null, testo, c.fornitori ?? []) : vai(c.proposta);
      case 'cosa_fare': {
        detti = [];
        // («ho ricevuto la castagna», «mi hanno portato tre box di castagna»: la prima scelta è l'arrivo)
        const voci = c.voci ?? [...(c.arrivo ? [{ op: 'arrivo', testo: '🚚 È arrivata merce', sotto: 'apro l\'ordine in arrivo' }] : []),
          ...(c.materia === 'rocche' ? ['carico_rocche', 'etichette'] : c.materia === 'filato' ? ['prelievo_filato', 'carico_filato', 'ordine_filato']
            : ['carico_rocche', 'etichette', 'prelievo_filato', 'ordine_filato']).map(op => ({ op, testo: NOME_OP[op] }))];
        const fai = v => (v.op === 'niente' ? lasciaStare() : v.op === 'arrivo' ? flussoArrivo(null, c.frase, c.fornitori ?? []) : vai(base(v.op, c.frase, c.quantita)));
        const chiedi = () => scelte(c.domanda ?? 'Cosa devo fare?', `Ho sentito: «${testo}»`, voci.map(v => ({ testo: v.testo, sotto: v.sotto, fn: () => fai(v), ...(v.op === 'carico_filato' ? CARICO_A_TOCCO : {}) })));
        // La frase nomina un prodotto o un filato ma chiede una cosa che non conosco («sposta le rocche del verde», «metti un avviso sul
        // nero», «crea un articolo…»): prima di proporre le mie operazioni sento se è una cosa che qui non si fa. Dell'AI qui vale SOLO
        // «altrove» (la frase la scrive il programma); per ogni altra risposta, o senza AI, resta la domanda di sempre.
        if (!a && !c.voci && !c.perRegola && !c.arrivo && parolaSconosciuta(testo)) return conAI(testo, 'altrove', chiedi);
        return chiedi();
      }
      default: {
        if (a) return ripeti('Non ho capito.', 'Riprova con altre parole, oppure tocca una delle scelte.');
        const nonCapito = () => inizio('Non ho capito.', `Ho sentito: «${testo}». Riprova con altre parole, oppure tocca un pulsante.`);
        return c.voluto ? nonCapito() : conAI(testo, 'frase', nonCapito);      // (voluto: una frase riconosciuta e lasciata stare apposta non si fa interpretare all'AI)
      }
    }
  }
  const protetto = (f, conta = true) => async (...arg) => { if (conta) mosse++; try { return await f(...arg); } catch (err) { return errore(err, null); } };
  return {
    inizio: () => inizio(),
    scena: () => corrente,
    frase: protetto(frase),
    tocca: protetto(async id => { if (occupato || !passi[id]) return corrente; aiFerma = false; return passi[id](); }),
    numero: protetto(async n => (attesa?.tipo === 'numero' && Number.isInteger(n) && n > 0 && !occupato ? attesa.ok(n) : corrente)),
    scaffale: protetto(async s => (attesa?.tipo === 'scaffale' && !occupato ? attesa.ok(String(s)) : corrente)),
    partita: protetto(async t => (attesa?.tipo === 'partita' && String(t).trim() && !occupato ? attesa.ok(String(t).trim()) : corrente)),
    annullaUltima: protetto(async () => (occupato ? corrente : chiediAnnulla())),
    aiuto: protetto(async () => guida()),
    apertura: protetto(apertura, false),
  };
}
