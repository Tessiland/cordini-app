// ─── Assistente · capisci ─────────────────────────────────────────
// Dalla frase (detta o scritta) a quello che Alessandro vuole, SENZA AI:
// un sì o un no, «annulla», una domanda, oppure una proposta di operazione
// da far passare dai controlli (controlli.js → valuta). Qui non si decide
// niente sui dati: prodotto, partita, scaffale e numero li rilegge e li
// controlla valuta() sulla frase. Quando ci sarà l'AI, questa resta la
// strada di riserva (AI ferma, frase semplice). Solo funzioni pure.
//
// Regola di prudenza: quando una frase si può leggere in due modi (un «non»
// davanti al verbo, «devo ordinare», «ho caricato la macchina», etichette
// e carico insieme) qui non si sceglie: si restituisce una domanda.

import { norm, leggiFrase, operazioneDetta, cifrePartita, caricoComeVerbo, doveCaricoVerbo } from './testi.js';
import { prodottiDetti, filatiDetti, tipiDetti, fornitoriDetti } from './nomi.js';
import { daFuori, conScelta } from './controlli.js';

// ── Sì e no: valgono solo se la frase è tutta lì («sì», «va bene», «no, sbagliato»)
const SI = new Set(['si', 'confermo', 'conferma', 'confermato', 'ok', 'okay', 'va', 'bene', 'giusto', 'giusta', 'esatto', 'esatta', 'certo', 'procedi', 'corretto', 'perfetto']);
const NO = new Set(['no', 'sbagliato', 'sbagliata', 'ferma', 'fermo', 'aspetta', 'non', 'niente']);
// («così» NON è un riempitivo: «va bene così», «ok così» davanti a «Vuoi registrare anche questa?» o a un annullo vogliono dire
//  «lascia com'è», cioè no. Ventunesima passata: lì registravano un doppione, o annullavano. Non si capisce → si tocca, o si dice «sì».)
const RIEMPITIVI = new Set(['grazie', 'e', 'allora', 'dai', 'ecco', 'prego', 'pure']);
export function siONo(frase) {
  if (/\?/.test(String(frase ?? ''))) return null;                           // «va bene?», «giusto?», «va bene?!», «sì? grazie»: sta chiedendo, non confermando
  const tutte = norm(frase).split(' ').filter(t => t && !RIEMPITIVI.has(t)), w = tutte.filter(t => t !== 'cosi'), conCosi = w.length < tutte.length;
  if (!w.length || w.length > 4) return null;
  if (w.every(t => NO.has(t))) return 'no';                                  // («così no»: «così» non toglie un no)
  if (w[0] === 'non' && w.slice(1).every(t => SI.has(t))) return 'no';       // «non va bene», «non va bene così»
  if (conCosi) return null;                                                  // «va bene così»: non è un sì (vedi sopra)
  if (w.every(t => SI.has(t))) return 'si';
  return null;                                                               // «no, va bene così»: non si capisce, si tocca
}

// ── «Annulla»: detto da solo è un «no, lascia stare» a quello che c'è sullo schermo (lo decide il dialogo);
//    per togliere l'ultima operazione registrata bisogna dirlo: «annulla l'ultima», «annulla quello di prima».
const ANNULLA_ULTIMA = /\b(annulla|annullare|annullo|annullami|cancella|togli)\b.*\b(ultim[ao]|di prima|precedente)\b/;
const ANNULLA = /\b(annulla|annullare|annullalo|annullala|annullo|ho sbagliato|mi sono sbagliato|abbiamo sbagliato)\b/;
const INDIETRO = /^(torna indietro|indietro|torna all inizio|torna a casa|ricomincia|ricominciamo|da capo)$/;
// Parole che, dentro un comando, dicono che la cosa non è fatta adesso o è stata disfatta («prendo due box domani», «…e li ho rimessi»,
// «…ma le ho buttate»): con una di queste non si va al cartello.
// (È un elenco di parole che fermano, non di parole ammesse: non può essere completo. Chi ne trova un'altra la aggiunge qui, con la sua prova.)
// Due famiglie. DOPO: la cosa non è fatta adesso («domani», «più tardi», «lunedì»). DISFATTA: è stata fatta e poi tolta («rimessi», «resi»,
// «buttate»). Per un ORDINE a un fornitore il tempo è normale («arrivano venerdì», «la settimana prossima»): lì vale solo la seconda.
const DOPO = /\b(domani|domattina|dopodomani|piu tardi|piu avanti|stasera|stanotte|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|prossim[oaie]|(tra|fra) (poco|un po|un attimo|un ora|un paio|qualche|[a-z0-9]+ (minuti|ore|giorni|settimane))|dopo (pranzo|cena|colazione))\b|\bdopo$/;
const DISFATTA = /\b(rimess[oaie]|rimett[a-z]*|ridat[oaie]|riportat[oaie]|restituit[oaie]|res[oaie]|rimandat[oaie]|indietro|buttat[oaie]|scartat[oaie]|difettos[oaie]|rott[oaie])\b/;
// Per un ordine il tempo che non ferma è quello della consegna («ho ordinato tre box, arrivano venerdì»): l'ordine dev'essere già fatto
// («ordinato», senza «ordino / ordinare») e la parola di tempo deve venire dopo. «Domani ordino tre box», «li ordino lunedì» si fermano.
// («ho fatto / mandato / spedito l'ordine» vale come «ho ordinato». Per «fatto» serve l'articolo: «ho fatto ordine sullo scaffale» è
// riordinare. Con «anzi» la frase si corregge da sola («ho ordinato tre box, anzi no, domani»): si ferma. E si ferma se l'ordine non è
// ancora partito: «…ma lo mando venerdì», «lo confermo domani», «lo devo ancora mandare».)
const ORDINE_FATTO = /\b(fatt[oa] (un |l |il )|(mandat|spedit)[oa] (un |l |il )?)ordine\b/;
const HA_ORDINATO = /\bordinat[oaie]\b|\b(fatt[oa] (un |l |il )|(mandat|spedit)[oa] (un |l |il )?)ordine\b/;
// (l'ordine non ancora partito: «lo mando / spedisco / invio / confermo…», «lo faccio partire», «lo devo ancora mandare», «dobbiamo
//  confermarlo». «Devo ritirarli venerdì», «dobbiamo aspettare», «confermo: ho ordinato…» invece parlano di un ordine fatto.)
const NON_PARTITO = /\b(ordino|ordinare|ordiniamo|ordinero)\b/;                 // (dentro tempoDellaConsegna: «domani ordino…»)
// L'ordine fatto ma NON ANCORA MANDATO («lo mando venerdì», «glielo mando», «mando la mail lunedì», «confermo venerdì», «lo devo ancora
// mandare», «è ancora da mandare», «non l'ho ancora mandato», «anzi no»): non è un ordine in arrivo. Vale sempre, non solo con una parola
// di tempo. «Me li mandano venerdì», «devo ritirarli», «confermo: ho ordinato…» parlano invece di un ordine fatto.
const NON_MANDATO = new RegExp([
  '\\banzi\\b',
  '\\b(mando|mandiamo|mandero|manderemo|spedisco|spediamo|spediro|spediremo|inviamo|inviero|invieremo|inoltriamo|inoltrero)\\b',
  // «invio» e «inoltro» sono verbi («lo invio», «invio dopo», «invio io»), tranne quando dopo viene «previsto / fatto / effettuato / del / di» («invio previsto venerdì»)
  '\\b(invio|inoltro)\\b(?! (previst[oa]|fatt[oa]|effettuat[oa]|del|della|dell|di)\\b)',
  // «lo confermo», «glielo confermo», «poi / dopo / domani confermo»: l'ordine è ancora da confermare, anche in fondo alla frase
  '\\b(lo|la|li|le|glielo|gliela|glieli|gliele|ne|poi|dopo|domani|oggi|stasera) conferm(o|iamo|ero|eremo)\\b',
  // «confermo» ferma se parla dell'ordine da confermare; non «sì, confermo», non in fondo alla frase, non «confermo (che) ho ordinato / di aver…»
  '(?<!\\bsi )\\bconferm(o|iamo|ero|eremo)\\b(?! (ho|abbiamo|che|di aver)\\b)(?!$)',
  '\\b(faccio|facciamo) partire\\b',
  '\\b(devo|dobbiamo) (ancora |solo |poi |prima )?(mandar|spedir|inviar|inoltrar|confermar|far)[a-z]*\\b',
  '\\b(da|va|vanno) (ancora )?(mandat[oaie]|mandare|spedit[oaie]|spedire|inviat[oaie]|inviare|inoltrare)\\b',
  '(?<!\\b(data|consegna|arrivo) )\\b(da|va|vanno) (ancora )?(confermat[oaie]|confermare)\\b',
  // «ordine e consegna da confermare»: da confermare c'è anche l'ordine
  '\\bordine (e|ed|o) (la |il |l )?(data|consegna|arrivo) (da|va|vanno) (ancora )?(confermat[oaie]|confermare)\\b',
  '\\bnon (l |lo |li |la |le |glielo |gliel |ancora )*(ho|abbiamo) (ancora )?(mandat|spedit|inviat|inoltrat|confermat)',
].join('|'));
const tempoDellaConsegna = t => HA_ORDINATO.test(t) && !NON_PARTITO.test(t) && t.search(DOPO) > t.search(HA_ORDINATO);
const CAMBIA_SENSO = { test: (t, famiglia = null) => DISFATTA.test(t) || (DOPO.test(t) && !(famiglia === 'ordine' && tempoDellaConsegna(t))) || (famiglia === 'ordine' && NON_MANDATO.test(t)) };
// Una domanda che ha dentro una cosa fatta anche senza un verbo che conosco («ho messo trenta rocche in a b sette, va bene?», «ne ho
// preparate trenta», «sono pronte, dove le metto»): conta come una domanda con un'operazione dentro.
const OPERAZIONE_SENZA_VERBO = /\b(ho|abbiamo|hai) (gia |appena |anche |poi )?[a-z]+(at|ut|it|ess|ost|att|ort)[oaie]\b|\b(pront|sistemat|preparat)[oaie]\b/;
const NOME_BREVE = { carico_rocche: 'Caricare rocche', etichette: 'Etichette', prelievo_filato: 'Prendo filato', carico_filato: 'Carico filato', ordine_filato: 'Ho fatto un ordine', prelievo_rocche: 'Prendo rocche (col palmare)' };
const DAL_CORRIERE = /\b(dal|dalla|dai|dallo) (corriere|camion|furgone|fornitore|spedizioniere|trasportatore)\b|\bin (consegna|carico)\b/;
const AIUTO = /\b(aiuto|aiutami|come funziona|come si usa|come si fa|cosa sai fare|cosa puoi fare|che cosa sai fare|istruzioni|guida|spiegami)\b/;

// ── Domande. Le parole «forti» fanno una domanda anche se c'è un verbo («quanti box ho ordinato?»);
//    le altre («c'è», «ci sono», «abbiamo») solo se nella frase non c'è un'operazione.
const DOMANDA_FORTE = /\b(cosa|chi|quale|quali|quanto|quanta|quanti|quante|quando|dove|dov|perche|come mai|dimmi|mi dici|mi sai dire|sai dirmi|fammi vedere|mostrami)\b/;
const DOMANDA_DEBOLE = /\b(c e|ci sono|ce n e|ce ne sono|abbiamo|ho ancora|e rimasto|sono rimaste|sono rimasti|rimane|rimangono)\b/;
function qualeDomanda(frase) {
  // «prodotto finito» / «prodotti finiti» è il nome delle rocche nell'app, non una cosa che è finita (25ª passata del supervisore:
  // «quale prodotto finito ha più rocche?» rispondeva «Sono finiti…»)
  const t = frase.replace(/\b(prodott[oi]) finit[oi]\b/g, '$1');
  if (/\b(finendo|finisce|finiscono|finire|finit[oaie]|manca|mancano|scarseggia\w*|esaurit\w*|sotto scorta|ordinare|riordinare)\b/.test(t)) return 'finendo';
  if (/\b(produrre|produzione|produco|produciamo|fare|faccio|facciamo|lavorare)\b/.test(t)) return 'produrre';
  if (/\b(arriva|arrivano|arrivare|arrivera|arriveranno|arrivo|consegna|consegne|consegnano|spedizione|spedizioni|ordinat[oaie]|ordini|ordine)\b/.test(t)) return 'arrivare';
  // altri modi di chiedere il consiglio del giorno («da dove comincio oggi?», «che lavoro c'è oggi?», «cosa c'è di urgente?», «cosa mi
  // consigli?»): forme intere, e valgono solo se la domanda non nomina un prodotto o un filato (lì si mostra la sua scheda)
  // (non «da dove comincio A sistemare lo scaffale?», «da dove parto COL palmare?»: quelle sono altre domande)
  if (/\bda (dove|cosa|che cosa|che) (comincio|cominciamo|cominciare|inizio|iniziamo|iniziare|parto|partiamo|partire)\b(?! (a|ad) [a-z]+(are|ere|ire|rre)\b| (col|con|coi|dal|dalla|dallo|dai|sul|sulla|sullo|sui|nel|nella|nello|nei) (?!(il |l |la )?(lavoro|giornata|magazzino)\b))|\bche lavoro c e\b|\b(di|piu) urgent[ei]\b|\burgenz[ae]\b|\bpriorita\b|\b(mi|ci) consigli\b|\bconsigliami\b/.test(t)) return 'giornata';
  return null;
}

// ── Rocche o filato? Lo dicono le parole («box», «rocche»), poi i nomi (un tipo di cordino, un fornitore),
//    poi quello che la frase nomina; se resta il dubbio, l'operazione più comune per quel verbo.
//    «chili» vale solo come unità dopo un numero («cento chili»): da solo può essere un colore (il «Chili» del Vanity Sfumato).
const PAROLE_FILATO = /\b(filato|filati|box|scatola|scatole|scatolone|scatoloni|cartone|cartoni)\b/;
const PAROLE_ROCCHE = /\b(rocche|rocca|bobine|bobina|etichetta|etichette|cordino|cordini)\b/;
function materia(testo, t, famiglia, attivi, filati, pf, mp, L) {
  const unita = L.numeri.map(n => n.unita);
  const f = PAROLE_FILATO.test(t) || unita.includes('box') || unita.includes('chili'), r = PAROLE_ROCCHE.test(t) || unita.includes('rocche') || unita.includes('etichette');
  if (f !== r) return f ? 'filato' : 'rocche';
  if (!f) {
    const tipo = tipiDetti(testo, attivi).length > 0, fornitore = fornitoriDetti(testo, filati).length > 0;
    if (tipo !== fornitore) return tipo ? 'rocche' : 'filato';
    if ((pf.prodotti.length > 0) !== (mp.length > 0)) return pf.prodotti.length ? 'rocche' : 'filato';
  }
  return { prelievo: 'filato', ordine: 'filato', etichette: 'rocche', carico: 'rocche' }[famiglia] ?? null;
}

// ── Il numero della frase, se è uno solo ed è una quantità. Detto senza unità non vale quando potrebbe
//    essere la partita di uno dei prodotti nominati o il codice di un filato: in quel caso lo chiederà valuta().
const senzaZeri = c => String(c ?? '').replace(/^0+(?=\d)/, '');
function quantitaDetta(L, pf, mp) {
  const q = L.numeri.filter(n => n.ruolo === 'quantita');
  if (q.length !== 1 || q[0].valore === null) return null;
  if (!q[0].conUnita) {
    const v = String(q[0].valore);
    if (pf.prodotti.some(g => g.righe.some(r => senzaZeri(cifrePartita(r.partita)) === v))) return null;
    if (mp.some(m => senzaZeri(String(m.codice ?? '').replace(/\D/g, '')) === v)) return null;
  }
  return q[0].valore;
}

const OP = {
  carico: m => (m === 'filato' ? 'carico_filato' : 'carico_rocche'),
  prelievo: m => (m === 'rocche' ? 'prelievo_rocche' : 'prelievo_filato'),
  ordine: () => 'ordine_filato',
  etichette: () => 'etichette',
};

/**
 * Cosa vuole dire la frase. modo = l'operazione scelta con un pulsante grande, se c'è.
 * Ritorna uno di:
 *  { tipo:'vuota' } | { tipo:'si' } | { tipo:'no' } | { tipo:'aiuto' } | { tipo:'indietro' }
 *  { tipo:'annulla', esplicito }   → esplicito: ha detto «l'ultima», «quello di prima»
 *  { tipo:'negazione', dubbio?, senzaVerbo? }   → «non ho preso…»: non è un comando (dubbio: «…domani», «…e li ho rimessi»;
 *     senzaVerbo: la frase non ha un verbo che conosco, quindi davanti a una domanda aperta non è un comando che fa uscire)
 *  { tipo:'domanda', quale:'finendo'|'produrre'|'arrivare'|'scheda'|'altro', pf:[prodotti], mp:[filati], conVerbo }
 *  { tipo:'proposta', proposta, fornitori? }      → va passata a valuta()
 *  { tipo:'cosa_fare', materia, frase, quantita, domanda?, voci?, fornitori?, arrivo? }  → non è chiaro cosa farne: si chiede
 *     (arrivo: la frase ha un verbo d'arrivo, «ho ricevuto…», «mi hanno portato…»: tra le scelte ci va «È arrivata merce»)
 *     (voci: [{ op, testo, sotto }] quando le risposte possibili sono già note)
 *  { tipo:'non_capito', voluto? }  → voluto: la frase è stata riconosciuta e lasciata stare apposta (non va fatta interpretare ad altri)
 */
export function capisci(frase, stato, { modo = null } = {}) {
  const testo = String(frase ?? '').trim(), t = norm(testo);
  if (!t) return { tipo: 'vuota' };
  const sn = siONo(testo);
  if (sn) return { tipo: sn };
  const L = leggiFrase(testo), w = t.split(' ');
  if (INDIETRO.test(t)) return { tipo: 'indietro' };
  if (!L.numeri.length && w.length <= 8 && ANNULLA_ULTIMA.test(t)) return { tipo: 'annulla', esplicito: true };
  if (!L.numeri.length && w.length <= 6 && ANNULLA.test(t)) return { tipo: 'annulla', esplicito: false };
  if (AIUTO.test(t)) return { tipo: 'aiuto' };

  const attivi = (stato.prodottiFiniti ?? []).filter(p => !p.eliminato), filati = stato.prodotti ?? [];
  const d = operazioneDetta(testo);
  const pf = prodottiDetti(testo, attivi), mp = filatiDetti(testo, filati);
  const quantita = quantitaDetta(L, pf, mp);
  const verbi = new Set(d.parole), primoVerbo = w.findIndex(x => verbi.has(x));

  // una domanda… a meno che prima della domanda ci sia un comando intero («ho preso due box di nero, quanti ne restano?»)
  // («tutto quanto», «tutti quanti» non sono una domanda: «è arrivato tutto quanto»)
  const tD = t.replace(/\btutt([oaie]) quant[oaie]\b/g, 'tutt$1');
  const forte = tD.match(DOMANDA_FORTE), doveDomanda = forte ? tD.slice(0, forte.index).split(' ').filter(Boolean).length : Infinity;
  const comandoIntero = !!d.operazione && d.operazione !== 'arrivo' && (pf.prodotti.length > 0 || mp.length > 0) && quantita != null && primoVerbo >= 0 && primoVerbo < doveDomanda
    && !/\?\s*$/.test(testo) && L.numeri.some(n => n.ruolo === 'quantita' && n.conUnita);   // scritta col «?» resta una domanda; «ho fatto due conti» non è una quantità
  if (!comandoIntero && (/\?\s*$/.test(testo) || forte || (DOMANDA_DEBOLE.test(t) && !d.operazione))) {
    const quale = qualeDomanda(t), conVerbo = !!d.operazione || OPERAZIONE_SENZA_VERBO.test(t) || L.numeri.some(n => n.ruolo === 'quantita');   // anche senza unità: «ne ho trenta nuove…, va bene?»
    const m = materia(testo, t, null, attivi, filati, pf, mp, L);
    const suPF = m !== 'filato' && pf.prodotti.length >= 1 && pf.prodotti.length <= 3 ? pf.prodotti : [];
    const suMP = m !== 'rocche' && mp.length >= 1 && mp.length <= 3 ? mp : [];
    if (quale === 'arrivare') return { tipo: 'domanda', quale, pf: [], mp: mp.length <= 3 ? mp : [], conVerbo };
    if (quale === 'produrre') return { tipo: 'domanda', quale, pf: [], mp: [], conVerbo };
    if (suPF.length || suMP.length) return { tipo: 'domanda', quale: 'scheda', pf: suPF, mp: suMP, conVerbo };
    return { tipo: 'domanda', quale: quale === 'giornata' ? 'produrre' : (quale ?? 'altro'), pf: [], mp: [], conVerbo, ...(quale === 'giornata' ? { giornata: true } : {}) };
  }

  let famiglia = d.operazione, scelta = false;
  // «è arrivato l'ordine di Indorama», «sono arrivati i box che avevo ordinato»: è merce arrivata, non un ordine nuovo.
  // Se invece l'ordine è detto prima dell'arrivo («ho ordinato tre box, arrivati…») non si capisce: si chiede.
  // «consegnato» e «portato» sono un arrivo quando la merce la portano a lui («hanno consegnato…», «mi hanno portato…», «il corriere ha
  // portato…», «è stato consegnato…»). Detti di sé («ho consegnato l'ordine all'hub») no: e allora la sola parola «ordine» non fa un ordine nuovo.
  // Lo stesso se la merce va fuori di qui («hanno consegnato l'ordine all'hub», «è stato consegnato al cliente»): è una consegna NOSTRA.
  const portatoDaMe = /\b(ho|abbiamo) (gia |appena )?(consegnat|portat)/.test(t) || (/\b(hub|cliente|clienti)\b/.test(t) && /\b(consegnat|portat)[oaie]\b/.test(t));
  const doveArrivo = w.findIndex(x => /^(arrivat[oaie]|giunt[oai]|ricevut[oaie]|venut[oaie])$/.test(x) || (!portatoDaMe && /^(consegnat[oaie]|portat[oaie])$/.test(x))), doveOrdine = w.findIndex(x => /^(ordinat[oaie]|ordinare|ordino|ordine)$/.test(x));
  if (portatoDaMe && doveArrivo < 0 && d.operazione === 'ordine' && !/\b(ordinat[oaie]|ordino|ordinare)\b/.test(t)) return { tipo: 'non_capito', voluto: true };
  // «ho spedito / mandato / preparato l'ordine dell'hub», «il corriere ha ritirato l'ordine», «l'ordine è partito»: è l'ordine di un cliente
  // che esce, non un ordine fatto a un fornitore. La sola parola «ordine» non fa un ordine nuovo.
  // («partito», non «partita»: la partita è un'altra cosa)
  // (se però nomina un fornitore e non l'hub o un cliente, «ho mandato l'ordine a Indorama» è un ordine fatto: non è lui che esce)
  const versoFuori = /\b(hub|cliente|clienti)\b/.test(t);
  // («Indorama ha spedito l'ordine», «è pronto l'ordine di Giletti» sono invece un ordine che c'è già: non uno nuovo)
  const mandatoDaLui = /\b(ho|abbiamo) (gia |appena )?(mandat|spedit)[oaie]\b/.test(t) && fornitoriDetti(testo, filati).length > 0;
  const esce = /\b((spedit|mandat|ritirat|preparat|pront)[oaie]|partit[oi])\b/.test(t);
  // Con un pulsante grande premuto (non quello dell'ordine) «…per l'ordine dell'hub», senza un verbo che dica che l'ordine esce, dice
  // solo a cosa serve la merce: vale il pulsante («Prendo filato» → «tre box di nero per l'ordine dell'hub» è un prelievo).
  // («consegnati / portati» all'hub o al cliente li ha già fermati la regola di portatoDaMe, qui sopra)
  // (non se la frase dice un ordine FATTO, «ho fatto l'ordine dell'hub, tre box…»: lì la famiglia resterebbe «ordine» e uscirebbe il
  //  cartello di un ordine a un fornitore col pulsante del prelievo premuto. Resta «Non ho capito».)
  const soloPerDire = versoFuori && !!modo && modo !== 'ordine_filato' && !esce && !ORDINE_FATTO.test(t);
  const ordineCheEsce = (versoFuori && !soloPerDire) || (esce && !mandatoDaLui);
  if (ordineCheEsce && doveArrivo < 0 && d.operazione === 'ordine' && !/\b(ordinat[oaie]|ordino|ordinare)\b/.test(t)) return { tipo: 'non_capito', voluto: true };
  if (doveArrivo >= 0 && doveOrdine >= 0) {
    if (doveArrivo > doveOrdine) return { tipo: 'cosa_fare', materia: 'filato', frase: testo, quantita, domanda: 'È merce arrivata, o un ordine che hai fatto?', fornitori: fornitoriDetti(testo, filati),
      voci: [{ op: 'arrivo', testo: 'È arrivata merce', sotto: 'apro l\'ordine in arrivo' }, { op: 'ordine_filato', testo: 'Ho fatto un ordine', sotto: 'lo segno in arrivo' }] };
    famiglia = 'arrivo';
  }
  // La sola parola «ordine» non fa un ordine nuovo («due box di limone per l'ordine»): serve «ordinato / ordino / ordinare», oppure
  // «ho fatto / mandato / spedito un ordine». Senza, vale il pulsante grande se è premuto; altrimenti si chiede cosa fare.
  if (famiglia === 'ordine' && !/\b(ordinat[oaie]|ordino|ordinare)\b/.test(t) && !ORDINE_FATTO.test(t)) famiglia = null;
  // «non ho preso…», «non ho caricato…», «ho sbagliato a caricare…»: non si registra niente
  // (gli arrivi al negativo li legge il dialogo, riga per riga)
  // («mi hanno portato l'ordine sbagliato», «ho caricato le rocche sbagliate»: racconta un errore, non c'è niente da registrare)
  const sbaglio = /\b(ho sbagliato|mi sono sbagliato|abbiamo sbagliato|per sbaglio|per errore|sbagliat[oaie])\b/.test(t);
  if (famiglia === 'arrivo' && /\bsbagliat[oaie]\b/.test(t)) return { tipo: 'negazione' };
  if (famiglia && famiglia !== 'arrivo' && (sbaglio || w.some((x, i) => verbi.has(x) && w.slice(Math.max(0, i - 3), i).some(y => y === 'non' || y === 'mai')))) return { tipo: 'negazione' };
  if (famiglia && famiglia !== 'arrivo' && CAMBIA_SENSO.test(t, famiglia)) return { tipo: 'negazione', dubbio: true };
  if (famiglia === 'piu') {
    // «ho fatto trenta rocche, stampami le etichette»: prima il carico, le etichette si propongono dopo. Ma solo se il carico
    // è detto PRIMA: «stampa le etichette delle rocche che ho fatto» chiede solo le etichette, e allora si domanda.
    const soloCaricoEtichette = d.famiglie.length === 2 && d.famiglie.includes('carico') && d.famiglie.includes('etichette');
    const caricoPrima = d.parole.length > 0 && !/^(etichett|stamp)/.test(d.parole[0]) && !/\bche (ho|abbiamo|ha|hanno) (fatt[oaie]|caricat[oaie]|prodott[oaie])\b/.test(t);
    if (soloCaricoEtichette && caricoPrima) { famiglia = 'carico'; scelta = true; }
    else famiglia = d.famiglie[0];                                            // gli altri casi li chiede valuta(): «Cosa vuoi fare?»
  }
  // «carico trenta rocche… e stampa le etichette»: il carico è detto prima, quindi prima il carico (le etichette si propongono dopo).
  // «stampa le etichette del carico» resta una richiesta di sole etichette.
  // Dopo un articolo o una preposizione «carico» è un nome («per il carico di stamattina stampami le etichette», «del carico di ieri»):
  // parla di un carico già fatto, e chiede solo le etichette.
  // (dove sta il verbo del carico lo dice testi.js, la stessa fonte di tutte le altre regole: «per l'altro carico venti etichette» è un nome)
  const doveCarico = doveCaricoVerbo(w, true), doveEtichette = w.findIndex(x => /^(etichett[ae]|stamp[a-z]*)$/.test(x));
  if (famiglia === 'etichette' && doveCarico >= 0 && doveEtichette > doveCarico) { famiglia = 'carico'; scelta = true; }
  // Senza un verbo riconosciuto le regole di prima non sono scattate: valgono lo stesso. «trenta rocche tornado limone domani» dopo un
  // pulsante grande, «non due box di limone», una frase non capita con «domani» o «rimesse» (che altrimenti andrebbe all'AI): niente.
  if (!famiglia && (CAMBIA_SENSO.test(t, modo === 'ordine_filato' ? 'ordine' : null) || sbaglio || w.includes('non') || w.includes('mai'))) return { tipo: 'negazione', dubbio: true, senzaVerbo: true };
  if (!famiglia) {
    // («Prendo filato» premuto → «due box di nocciola dal corriere»: è merce arrivata anche senza il verbo)
    if (modo === 'prelievo_filato' && (DAL_CORRIERE.test(t) || doveArrivo >= 0)) return { tipo: 'cosa_fare', materia: 'filato', frase: testo, quantita, arrivo: true, fornitori: fornitoriDetti(testo, filati) };
    if (modo) return { tipo: 'proposta', proposta: conScelta(daFuori({ op: modo, quantita }, testo), { op: modo, opOk: true }) };
    if (!pf.prodotti.length && !mp.length) return { tipo: 'non_capito' };
    // «ho ricevuto la castagna», «mi hanno portato tre box di castagna»: non dice «arrivato», ma tra le scelte ci va l'arrivo
    return { tipo: 'cosa_fare', materia: materia(testo, t, null, attivi, filati, pf, mp, L), frase: testo, quantita, ...(doveArrivo >= 0 ? { arrivo: true, fornitori: fornitoriDetti(testo, filati) } : {}) };
  }
  if (famiglia === 'arrivo') return { tipo: 'proposta', proposta: daFuori({ op: 'arrivo' }, testo), fornitori: fornitoriDetti(testo, filati) };
  const m = materia(testo, t, famiglia, attivi, filati, pf, mp, L);
  // «devo ordinare…», «bisogna ordinare…»: non è detto che l'abbia già fatto
  if (famiglia === 'ordine' && /\bordinare\b/.test(t) && !/\b(ordinat[oaie])\b/.test(t))
    return { tipo: 'cosa_fare', materia: 'filato', frase: testo, quantita, domanda: 'Lo hai già ordinato?',
      voci: [{ op: 'ordine_filato', testo: 'Sì, l\'ho già ordinato', sotto: 'lo segno in arrivo' }, { op: 'niente', testo: 'No, non ancora', sotto: 'non registro niente' }] };
  // «ho caricato la macchina con due box»: è filato preso per produrre, o merce messa in magazzino?
  if (famiglia === 'carico' && m === 'filato' && /\b(macchina|macchine|telaio|telai|produzione|lavorazione)\b/.test(t))
    return { tipo: 'cosa_fare', materia: 'filato', frase: testo, quantita, domanda: 'Li prendi per la macchina o li carichi in magazzino?',
      voci: [{ op: 'prelievo_filato', testo: 'Li prendo per la macchina', sotto: 'escono dal magazzino' }, { op: 'carico_filato', testo: 'Li carico in magazzino', sotto: 'entrano in magazzino' }] };
  // «ho fatto tre box di nero»: il filato non si «fa» (si compra, si prende, si carica). Può voler dire che li ha lavorati, caricati o
  // ordinati: si chiede, anche col pulsante grande premuto («Prendo filato» → «ho fatto gli ordini dell'hub, tre box di nero» usciva col
  // cartello di un CARICO). Con l'hub o un cliente nominati non si capisce proprio. «Ho fatto trenta ROCCHE» resta un carico.
  const caricoDetto = caricoComeVerbo(testo);                              // (testi.js: non «il carico dell'hub», non «ho prodotto»)
  if (famiglia === 'carico' && m === 'filato' && !caricoDetto)
    return versoFuori ? { tipo: 'non_capito', voluto: true } : { tipo: 'cosa_fare', materia: 'filato', frase: testo, quantita, perRegola: true };
  // «ho preso due box di nocciola dal corriere»: preso DAL corriere è merce arrivata, non un prelievo dal magazzino. Si chiede.
  // (anche «ho preso in consegna due box»; non «dal bancale», che sta in magazzino)
  if (famiglia === 'prelievo' && DAL_CORRIERE.test(t))
    return { tipo: 'cosa_fare', materia: 'filato', frase: testo, quantita, arrivo: true, fornitori: fornitoriDetti(testo, filati) };
  // «ho caricato il carrello con tre box», «tre box caricati sul camion per l'hub»: non è detto che entrino in magazzino. Si chiede.
  // Lo stesso se il filato caricato è «per l'hub» o per un cliente: lì il filato esce, non entra («ho caricato tre box di nero per l'hub»).
  if (famiglia === 'carico' && m === 'filato' && (/\b(carrello|carrelli|camion|furgone|furgoncino|muletto|pedana)\b/.test(t) || versoFuori))
    return { tipo: 'cosa_fare', materia: 'filato', frase: testo, quantita, perRegola: true };
  const op = OP[famiglia](m);
  // UN PULSANTE GRANDE È PREMUTO E LA FRASE DICE UN CARICO, CHE È UN'ALTRA OPERAZIONE: non scelgo io quale delle due. Chiedo. (Dalla
  // quattordicesima alla diciassettesima passata il difetto grave è stato ogni volta questo: il cartello di un CARICO col pulsante di
  // un'altra cosa premuto, nato da una parola della frase letta per un verbo. Così, qualunque parola sfugga, a quel cartello non ci si
  // arriva senza un tocco in più. Le altre operazioni dette col loro verbo, «prendo due box…», restano com'erano.)
  if (modo && op !== modo && (op === 'carico_filato' || op === 'carico_rocche'))
    return { tipo: 'cosa_fare', materia: m, frase: testo, quantita, domanda: 'Cosa vuoi fare?', voci: [modo, op].map(o => ({ op: o, testo: NOME_BREVE[o] ?? o })) };
  const p = daFuori({ op, quantita }, testo);
  return { tipo: 'proposta', proposta: scelta ? conScelta(p, { op, opOk: true }) : p };
}
