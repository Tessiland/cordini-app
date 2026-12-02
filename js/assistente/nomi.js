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
  const lunghe = w.filter(t => t.length > 1);                                // come le parole dei colori (senza «d» di «becco d'oca»)
  const ugualeColore = (t, c) => t === c || radice(t) === radice(c);
  return {
    colore: t => tutte.has(t) || radici.has(radice(t)),                                   // i colori sono parole comuni: uguali, o con la finale diversa
    // un colore di più parole vale solo se le sue parole sono dette una dopo l'altra: «petrolio, anzi nero» non è il Nero Petrolio
    coloreIntero: c => c.length === 1 ? (tutte.has(c[0]) || radici.has(radice(c[0])))
      : lunghe.some((_, i) => c.every((x, k) => lunghe[i + k] !== undefined && ugualeColore(lunghe[i + k], x))),
    nome: t => tutte.has(t) || (t.length >= 5 && [...tutte].some(f => f.length >= 5 && distanza(f, t) <= (t.length >= 9 ? 2 : 1))),   // i nomi propri il microfono li storpia: una lettera di scarto
  };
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

  let colorati = tutti.map(g => ({ g, c: pezzi(g.colore) })).filter(x => x.c.length && A.coloreIntero(x.c));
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
  return { prodotti: scelti, dubbio: migliorTipo > meglio, coloreDetto };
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
