// ─── Assistente · nomi ────────────────────────────────────────────
// Riconosce nella frase i prodotti (tipo + colore) e i filati, senza AI.
// È la lettura che fa fede: un prodotto proposto dall'AI vale solo se il
// suo colore (e il tipo, quando è detto) sta davvero nella frase. Se la
// frase lascia aperte più possibilità, qui tornano tutte: a chiedere
// «quale?» pensa controlli.js. Solo funzioni pure.

import { norm, dettoNellaFrase } from './testi.js';

// Come «suona» una parola: così «thai» e «tai», «skinny» e «schinni», «fuxia» e «fucsia» sono la stessa
const suono = t => norm(t).replace(/ /g, '').replace(/h/g, '').replace(/y/g, 'i').replace(/k/g, 'c').replace(/w/g, 'v').replace(/x/g, 'cs').replace(/(.)\1+/g, '$1');
const ALIAS = { arg: 'argento', nera: 'nero', neri: 'nero', nere: 'nero' };
const radice = t => (t.length >= 5 ? t.replace(/[aeio]$/, '') : t);          // «verde» e «verdi», «bianco» e «bianca»
const pezzi = testo => [...new Set(norm(testo).split(' ').filter(t => t.length > 1).map(t => suono(ALIAS[t] ?? t)).filter(Boolean))];
const GENERICHE = new Set(['colore', 'colori'].map(suono));                     // parole comuni dentro qualche nome di tipo: da sole non dicono il tipo
const pezziTipo = nome => pezzi(nome).filter(t => !GENERICHE.has(t));
// le parole di un COLORE: come pezzi(), ma «e» e «o» restano («Bianco e Nero», «Sale e Pepe»), perché nella frase contano
const pezziColore = testo => [...new Set(norm(testo).split(' ').filter(t => t.length > 1 || t === 'e' || t === 'o').map(t => suono(ALIAS[t] ?? t)).filter(Boolean))];

function distanza(a, b) {                                   // quante lettere cambiano tra due parole
  if (Math.abs(a.length - b.length) > 2) return 9;
  let riga = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nuova = [i];
    for (let j = 1; j <= b.length; j++) nuova[j] = Math.min(riga[j] + 1, nuova[j - 1] + 1, riga[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    riga = nuova;
  }
  return riga[b.length];
}

// Le parole della frase come le cerca questo modulo: una per una, e due vicine attaccate («super tai», «sublime lux»)
function ascolto(frase) {
  const w = norm(frase).split(' ').filter(Boolean).map(t => suono(ALIAS[t] ?? t)).filter(Boolean);
  const coppie = w.slice(0, -1).map((t, i) => t + w[i + 1]);
  const tutte = new Set([...w, ...coppie]), radici = new Set([...tutte].map(radice));
  const lunghe = w.filter(t => t.length > 1 || t === 'e' || t === 'o');      // come le parole dei colori (senza «d» di «becco d'oca»); «e» e «o» restano: separano due colori («petrolio e nero»)
  const ugualeColore = (t, c) => t === c || radice(t) === radice(c);
  return {
    colore: t => tutte.has(t) || radici.has(radice(t)),                                   // i colori sono parole comuni: uguali, o con la finale diversa
    // un colore di più parole vale solo se le sue parole sono dette una accanto all'altra: «petrolio, anzi nero» non è il Nero Petrolio.
    // L'ordine non conta («fucsia fluo» è sia il «Fuxia Fluo» del Pandoro sia il «Fluo Fuxia» del Thai Sublime: poi decide il tipo detto).
    coloreIntero: c => c.length === 1 ? (tutte.has(c[0]) || radici.has(radice(c[0])))
      : lunghe.some((_, i) => { const f = lunghe.slice(i, i + c.length); return f.length === c.length && c.every(x => f.some(y => ugualeColore(y, x))) && f.every(y => c.some(x => ugualeColore(y, x))); }),
    // …ma se le parole sono dette all'incontrario («oro beige» per il Beige Oro) il prodotto va chiesto, non dato per buono
    coloreInOrdine: c => c.length === 1 || lunghe.some((_, i) => c.every((x, k) => lunghe[i + k] !== undefined && ugualeColore(lunghe[i + k], x))),
    nome: t => tutte.has(t) || (t.length >= 5 && [...tutte].some(f => f.length >= 5 && distanza(f, t) <= (t.length >= 9 ? 2 : 1))),   // i nomi propri il microfono li storpia: una lettera di scarto
  };
}

// due parole dette di fila, attaccate come le attacca ascolto() («super» + «tai» → «superthai»)
const attaccate = (a, b) => suono(ALIAS[a] ?? a) + suono(ALIAS[b] ?? b);

/**
 * Le parole della frase (di almeno quattro lettere) che il programma NON SENTE: non stanno, nemmeno storpiate come le riconosce lui,
 * nel nome o nel colore di un prodotto, né nel nome di un filato o di un fornitore. Sono il segno di un nome storpiato dal microfono
 * («sublaim», «verdone») o di un colore che non esiste («antico»). I numeri e le parole di tutti i giorni li toglie chi chiama.
 */
export function paroleNonSentite(frase, righe, filati) {
  const note = new Set();
  for (const r of righe) for (const x of pezzi(`${r.nome ?? ''} ${r.colore ?? ''}`)) note.add(x);
  for (const m of filati) for (const x of pezzi(`${m.nome ?? ''} ${m.idFornitore ?? ''}`)) note.add(x);
  const tutte = [...note];
  // (una parola può essere sentita anche insieme a quella accanto: «super tai» è SuperThai)
  const w = norm(frase).split(' ').filter(Boolean);
  const sente = x => { const A = ascolto(x); return tutte.some(t => A.nome(t) || A.colore(t)); };
  return w.filter((x, i) => x.length >= 4 && !sente(x) && !(i > 0 && sente(attaccate(w[i - 1], x))) && !(i + 1 < w.length && sente(attaccate(x, w[i + 1]))));
}

/**
 * Il prodotto trovato può non essere quello detto? Sì, se DENTRO il nome detto, o subito dopo, c'è una parola che il programma non sente:
 * «tai SUBLAIM rosa ANTICO» → Thai Slim Unito Rosa (il tipo in mezzo e l'aggettivo dopo il colore non li conosco). Le parole che di
 * solito seguono un nome («partita», «scaffale», «stamattina», un numero…) non contano. Chi sbaglia per eccesso fa una domanda in più.
 */
const DOPO_UN_NOME = new Set(('partita partite scaffale scaffali nuova nuovo nuove oggi ieri adesso stamattina stamani stasera domani grazie favore piacere anche ancora dopo prima '
  + 'stampa stampami stampare etichetta etichette arriva arrivano arrivato arrivata arrivati arrivate consegna quante quanti quanto dove come quando sono erano fatto fatta fatti fatte finito finita finiti finite '
  + 'pronto pronta pronti pronte tutto tutta tutti tutte rocca rocche filato cordino colore tipo indorama ordine ordinato hub cliente macchina macchine magazzino '
  + 'nello nella nell negli nelle sullo sulla sugli sulle dello della dell degli delle dallo dalla dagli dalle allo alla agli alle quello quella quelle quelli questo questa questi queste '
  + 'ecco allora appena subito bene sempre solito solita posto altro altra altre altri dietro davanti sopra sotto vicino primo prima secondo seconda terzo ultimo ultima nuovi vecchio vecchia vecchi vecchie '
  + 'perche cosa confermo perfetto urgente urgenti mettile mettila mettilo mettili metti messo messa messe messi presto tardi circa quasi forse molto poco tanto troppo senza verso dentro fuori').split(' '));
const NUMERO_DETTO = /^(\d+|zero|un[oa]?|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|tredici|quattordici|quindici|sedici|diciassette|diciotto|diciannove|(venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta|cento|duecento|trecento|mille)[a-z]*)$/;
export function nomeIncerto(frase, g, righe, filati) {
  const w = norm(frase).split(' ').filter(Boolean);
  const suoi = pezzi(`${g.nome ?? ''} ${g.colore ?? ''}`);
  // (una parola del nome può essere detta in due pezzi: «super tai» per SuperThai. Allora valgono tutti e due i posti.)
  const sente = x => { if (x.length < 2) return false; const A = ascolto(x); return suoi.some(t => A.nome(t) || A.colore(t)); };
  const dove = [...new Set(w.flatMap((x, i) => [...(sente(x) ? [i] : []), ...(i + 1 < w.length && sente(attaccate(x, w[i + 1])) ? [i, i + 1] : [])]))];
  if (!dove.length) return false;
  const strane = new Set(paroleNonSentite(frase, righe, filati));
  return w.slice(Math.min(...dove), Math.max(...dove) + 2).some(x => strane.has(x) && !DOPO_UN_NOME.has(x) && !NUMERO_DETTO.test(x));   // dal primo pezzo del nome alla parola subito dopo l'ultimo
}

/**
 * I prodotti finiti di cui parla la frase. righe = le righe attive del magazzino.
 * Ritorna { prodotti: [{ nome, colore, righe }], dubbio, coloreDetto }:
 *  · prodotti: quelli che tornano con la frase (colore detto per intero, e tra questi il tipo detto meglio);
 *    se il colore non è detto, i prodotti del tipo detto; vuoto se la frase non nomina niente che conosco;
 *  · dubbio: la frase nomina un tipo che quel colore non ce l'ha («sublime limone», e il limone c'è solo nel Tornado);
 *  · coloreDetto: nella frase c'è il colore di almeno un prodotto. Se non c'è, anche un prodotto solo
 *    (un tipo con un colore) non è sicuro: «super tai rosa» non è il SuperThai Giada.
 */
export function prodottiDetti(frase, righe) {
  const A = ascolto(frase);
  const gruppi = new Map();
  for (const r of righe) {
    const k = `${r.nome}||${r.colore}`;
    if (!gruppi.has(k)) gruppi.set(k, { nome: r.nome ?? '', colore: r.colore ?? '', righe: [] });
    gruppi.get(k).righe.push(r);
  }
  const punti = new Map();                                   // quanto bene è detto ogni tipo: somma delle lettere delle sue parole trovate
  const tipo = nome => {
    if (!punti.has(nome)) { const t = pezziTipo(nome), trovate = t.filter(A.nome); punti.set(nome, { punti: trovate.reduce((s, x) => s + x.length, 0), intero: t.length > 0 && trovate.length === t.length }); }
    return punti.get(nome);
  };
  const tutti = [...gruppi.values()];
  const migliorTipo = Math.max(0, ...tutti.map(g => tipo(g.nome).punti));

  let colorati = tutti.map(g => ({ g, c: pezziColore(g.colore) })).filter(x => x.c.length && A.coloreIntero(x.c));
  const coloreDetto = colorati.length > 0;
  if (coloreDetto) {
    const piuPreciso = Math.max(...colorati.map(x => x.c.length));          // «beige oro» è il Beige Oro, non il Beige
    colorati = colorati.filter(x => x.c.length === piuPreciso).map(x => x.g);
  } else {
    if (!migliorTipo) return { prodotti: [], dubbio: false, coloreDetto };
    colorati = tutti;                                                         // colore non detto (o che non conosco): restano i prodotti del tipo detto
  }
  const meglio = Math.max(...colorati.map(g => tipo(g.nome).punti));
  let scelti = colorati.filter(g => tipo(g.nome).punti === meglio);
  if (meglio > 0 && scelti.some(g => tipo(g.nome).intero)) scelti = scelti.filter(g => tipo(g.nome).intero);   // «tai vanity» è il Vanity, non il Vanity Sfumato
  // (un colore di più parole riconosciuto solo all'incontrario è un dubbio: «Ho capito X. È giusto?»)
  const alContrario = coloreDetto && scelti.some(g => { const c = pezziColore(g.colore); return c.length > 1 && !A.coloreInOrdine(c); });
  return { prodotti: scelti, dubbio: migliorTipo > meglio || alContrario, coloreDetto };
}

// Un filato si chiama col nome o con quello tra parentesi: «CASTAGNA (CAFFE')» è sia castagna sia caffè
function nomiFilato(nome) {
  const s = String(nome ?? ''), dentro = [...s.matchAll(/\(([^)]*)\)/g)].map(m => pezzi(m[1]));
  return [pezzi(s.replace(/\([^)]*\)/g, ' ')), ...dentro].filter(p => p.length);
}

/**
 * I filati di cui parla la frase: quelli col nome (o il nome tra parentesi) detto per intero,
 * tenendo il più preciso («verde acqua» non è il verde); se è detto anche il fornitore o il
 * codice restano solo quelli. Più di uno = omonimi: si chiede.
 */
export function filatiDetti(frase, filati) {
  const A = ascolto(frase);
  const conCodice = filati.filter(m => String(m.codice ?? '').replace(/\s/g, '').length >= 3 && dettoNellaFrase(frase, m.codice));
  // quanto del nome è detto: «beige sabbia» è il BEIGE (SABBIA), non gli altri beige
  const trovati = filati.map(m => ({ m, n: nomiFilato(m.nome).filter(p => p.every(A.colore)).reduce((s, p) => s + p.length, 0) })).filter(x => x.n > 0);
  if (!trovati.length) return conCodice;                                      // solo il codice («wi 016»)
  const piuPreciso = Math.max(...trovati.map(x => x.n));
  let lista = trovati.filter(x => x.n === piuPreciso).map(x => x.m);
  const colCodice = lista.filter(m => conCodice.includes(m));
  const colFornitore = lista.filter(m => { const f = suono(norm(m.idFornitore).split(' ')[0] ?? ''); return f.length >= 4 && A.nome(f); });
  if (colCodice.length) lista = colCodice; else if (colFornitore.length) lista = colFornitore;
  return lista;
}

// I tipi di prodotto nominati nella frase: basta una parola del tipo che non sia generica («sublime», «tornado»)
export function tipiDetti(frase, righe) {
  const A = ascolto(frase);
  return [...new Set(righe.map(r => r.nome ?? ''))].filter(n => pezziTipo(n).some(A.nome));
}
// I fornitori di filato nominati nella frase («indorama», «giletti»)
export function fornitoriDetti(frase, filati) {
  const A = ascolto(frase);
  return [...new Set(filati.map(m => m.idFornitore ?? ''))].filter(f => { const s = suono(norm(f).split(' ')[0] ?? ''); return s.length >= 4 && A.nome(s); });
}
