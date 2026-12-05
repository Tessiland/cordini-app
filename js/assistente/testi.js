// ─── Assistente · testi ───────────────────────────────────────────
// Pulizia delle frasi, numeri detti a parole, partite e scaffali scritti
// sempre nello stesso modo. Solo funzioni pure: nessun accesso ai dati.

import { normalizzaUbicazione } from '../ubicazione.js';

export const norm = s => String(s ?? '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── Numeri: "40", "quaranta", "centoventi", "ventimila", "ventimiladuecentosessantuno" → numero; altro → null
const UNI = { zero: 0, uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10,
  undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17, diciotto: 18, diciannove: 19 };
const DEC = { venti: 20, trenta: 30, quaranta: 40, cinquanta: 50, sessanta: 60, settanta: 70, ottanta: 80, novanta: 90 };

function sottoMille(s) {                              // "centoventi" → 120; vuoto o non capito → null
  if (!s) return null;
  let tot = 0;
  const cento = s.match(/^(due|tre|quattro|cinque|sei|sette|otto|nove)?cent/);
  if (cento) {
    tot = (cento[1] ? UNI[cento[1]] : 1) * 100;
    s = s.slice(cento[0].length);
    if (!s.startsWith('ott')) { if (!s.startsWith('o')) return null; s = s.slice(1); }   // cent-ottanta, cento-venti
    if (!s) return tot;
  }
  if (s in UNI) return tot + UNI[s];
  for (const d in DEC) {
    if (s === d) return tot + DEC[d];
    const base = d.slice(0, -1);                     // "vent", "quarant"
    if (s.startsWith(base)) {
      const r = s.slice(base.length), r2 = r.replace(/^[ai]/, '');
      if (r in UNI && UNI[r] < 10) return tot + DEC[d] + UNI[r];      // ventuno, ventotto
      if (r2 in UNI && UNI[r2] < 10) return tot + DEC[d] + UNI[r2];   // ventidue, quarantacinque
    }
  }
  return null;
}
export function numero(parola) {
  const w = norm(parola).replace(/ /g, '');
  if (!w) return null;
  if (/^\d+$/.test(w)) return Number(w);
  if (w.startsWith('mille')) { if (w === 'mille') return 1000; const r = sottoMille(w.slice(5)); return r === null ? null : 1000 + r; }
  const i = w.indexOf('mila');
  if (i > 0) {                                        // "ventimila", "duemilacinquecento"
    const migliaia = sottoMille(w.slice(0, i)), resto = w.slice(i + 4);
    if (migliaia === null || migliaia < 2) return null;
    if (!resto) return migliaia * 1000;
    const r = sottoMille(resto);
    return r === null ? null : migliaia * 1000 + r;
  }
  return sottoMille(w);
}

// ── La frase letta dal programma: numeri, partite e scaffali, ognuno col suo ruolo.
//    È la lettura che fa fede: quello che propone l'AI vale solo se torna con questa.
//    · «partita 12», «p.ta T1220007», «partita 5804 01» → partita (con le cifre come sono dette)
//    · «ac 22», «a c 22», «a b undici», «bi e 4» → scaffale AC-22, AB-11, BE-4
//    · «15 dicembre», «15/12» → data; «settimana 50» → non è una quantità
//    · gli altri numeri sono quantità: «con l'unità» se seguiti da rocche, box, etichette, chili…
//    Unisce le parole vicine («cento venti» → 120, «venti mila duecento sessantuno» → 20261) e toglie
//    il punto delle migliaia. Un numero detto con una parola che non capisce («due milioni») resta
//    segnato come non capito (valore null), non viene letto a metà.
const UNITA = /^(rocche|rocca|bobine|bobina|box|scatola|scatole|scatolone|scatoloni|cartone|cartoni|etichetta|etichette|chili|chilo|kg|kili|kilo|chilogrammi|pezzi|pezzo)$/;
// a quale famiglia appartiene l'unità detta: ogni operazione accetta solo le sue
export function classeUnita(parola) {
  const t = String(parola ?? '');
  if (/^(rocche|rocca|bobine|bobina|pezzi|pezzo)$/.test(t)) return 'rocche';
  if (/^(box|scatola|scatole|scatolone|scatoloni|cartone|cartoni)$/.test(t)) return 'box';
  if (/^(chili|chilo|kg|kili|kilo|chilogrammi)$/.test(t)) return 'chili';
  if (/^(etichetta|etichette)$/.test(t)) return 'etichette';
  return '';
}
// le parole prima di una data che la fanno essere una data di CONSEGNA (non quella dell'ordine)
const PER_CONSEGNA = /^(arriva|arrivano|arrivera|arriveranno|arrivare|consegna|consegnano|consegnera|consegneranno|spedizione|spedisce|spediscono|spedira|spediranno|partenza|parte|partono|partira|partiranno|per|entro|previsto|prevista|previsti|previste)$/;
const NON_CAPITA = /^(milione|milioni|miliardo|miliardi)$/;
const MESI = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };
const LETTERE = { a: 'a', b: 'b', bi: 'b', c: 'c', ci: 'c', d: 'd', di: 'd', e: 'e', f: 'f', effe: 'f', g: 'g', gi: 'g', h: 'h', acca: 'h', i: 'i', j: 'j', k: 'k', kappa: 'k', cappa: 'k', l: 'l', elle: 'l' };
const SIGLA = /^(a[a-g]|b[a-l])$/;
const soloCifre = t => /^\d+$/.test(t ?? '');

function parole(frase) {
  return norm(String(frase ?? '')
    .replace(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/g, ' data$1x$2x$3 ')      // 15/12, 15/12/2026
    .replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2')).split(' ').filter(Boolean);
}
// Il numero che comincia alla parola i: { valore, fine, rotto, testo } oppure null
function numeroA(w, i) {
  const t = w[i];
  if (t === undefined) return null;
  if (soloCifre(t)) {
    if (w[i + 1] === 'mila' && Number(t) < 1000) return { valore: Number(t) * 1000, fine: i + 1, rotto: false, testo: String(Number(t) * 1000) };
    if (NON_CAPITA.test(w[i + 1] ?? '')) return { valore: null, fine: i + 1, rotto: true, testo: '' };
    return { valore: Number(t), fine: i, rotto: false, testo: t };
  }
  let n = numero(t), rotto = false;
  if (n === null) { if (!NON_CAPITA.test(t)) return null; n = 0; rotto = true; }
  let fine = i, mila = n >= 1000;
  for (let j = i + 1; j < w.length; j++) {
    const u = w[j];
    if (NON_CAPITA.test(u)) { rotto = true; fine = j; continue; }
    if (u === 'mila') { if (!mila && n >= 2 && n < 1000) { n *= 1000; mila = true; fine = j; continue; } break; }
    if (soloCifre(u)) break;
    const m = numero(u);
    if (m === null) break;
    if ((n >= 1000 && n % 1000 === 0 && m < 1000) || (n >= 100 && n % 100 === 0 && m < 100)) { n += m; fine = j; } else break;
  }
  return { valore: rotto ? null : n, fine, rotto, testo: rotto ? '' : String(n) };
}
// La sigla di uno scaffale che comincia alla parola i: «ab», oppure due lettere dette una per volta («a b», «bi e»).
// «ad» da sola è quasi sempre la preposizione («ad otto», «da mettere ad undici»): vale come sigla solo
// dopo «scaffale» o «posto»; altrimenti è segnata come dubbio e la sigla va confermata.
function siglaA(w, i) {
  const t = w[i], u = w[i + 1];
  if (t === undefined) return null;
  if (t === 'ad' && !/^(scaffale|posto)$/.test(w[i - 1] ?? '')) return { sigla: 'AD', fine: i, dubbio: true };
  if (t.length === 2 && SIGLA.test(t) && !(t in LETTERE && u in LETTERE && SIGLA.test(LETTERE[t] + LETTERE[u]) && numeroA(w, i + 2))) return { sigla: t.toUpperCase(), fine: i };
  if (t in LETTERE && u in LETTERE && SIGLA.test(LETTERE[t] + LETTERE[u])) return { sigla: (LETTERE[t] + LETTERE[u]).toUpperCase(), fine: i + 1 };
  return null;
}

export function leggiFrase(frase, adesso = Date.now()) {
  const w = parole(frase), preso = new Array(w.length).fill(false);
  const numeri = [], partite = [], scaffali = [], dubbi = [], date = [];
  const unitaDopo = fine => (UNITA.test(w[fine + 1] ?? '') ? w[fine + 1] : '');
  const consegna = i => w.slice(Math.max(0, i - 3), i).some(t => PER_CONSEGNA.test(t));   // «arriva il 15», «consegna prevista per il 15»
  const prendi = (da, a) => { for (let k = da; k <= a; k++) preso[k] = true; };

  // 1) date: «15 dicembre», «il 15/12»
  for (let i = 0; i < w.length; i++) {
    const m = w[i].match(/^data(\d{1,2})x(\d{1,2})x(\d{0,4})$/);
    if (m) { date.push({ data: dataDa(+m[1], +m[2], m[3] ? +m[3] : null, adesso), consegna: consegna(i) }); preso[i] = true; continue; }
    const n = numeroA(w, i);
    if (n && !n.rotto && w[n.fine + 1] in MESI) {
      const anno = soloCifre(w[n.fine + 2]) && w[n.fine + 2].length === 4 ? +w[n.fine + 2] : null;
      date.push({ data: dataDa(n.valore, MESI[w[n.fine + 1]], anno, adesso), consegna: consegna(i) });
      prendi(i, n.fine + 1 + (anno ? 1 : 0)); i = n.fine + 1;
    } else if (w[i] === 'settimana' && numeroA(w, i + 1) && !unitaDopo(numeroA(w, i + 1).fine)) { const s = numeroA(w, i + 1); prendi(i, s.fine); i = s.fine; }   // «settimana 50»: non è una quantità (ma «questa settimana trenta rocche» sì)
  }
  // 2) partite: dopo «partita», «p.ta», «pta»
  for (let i = 0; i < w.length; i++) {
    if (preso[i]) continue;
    let j = -1;
    if (w[i] === 'partita' || w[i] === 'pta') j = i + 1; else if (w[i] === 'p' && w[i + 1] === 'ta') j = i + 2;
    if (j < 0) continue;
    if (w[j] === 'nuova') j++;                                                // «partita nuova dodici»
    if (/^(numero|nr|n)$/.test(w[j] ?? '')) j++;
    let lettera = '';
    const attaccata = (w[j] ?? '').match(/^([a-z])(\d+)$/);                 // «t1220007»
    let n;
    if (attaccata) { lettera = attaccata[1]; n = { valore: Number(attaccata[2]), fine: j, rotto: false, testo: attaccata[2] }; }
    else {
      if (/^[a-z]$/.test(w[j] ?? '') && numeroA(w, j + 1)) { lettera = w[j]; j++; }
      n = numeroA(w, j);
    }
    if (!n) continue;                                                         // «è una partita nuova»: nessun numero
    let cifre = n.testo, fine = n.fine;
    while (!n.rotto && soloCifre(w[fine + 1]) && w[fine + 1].startsWith('0')) { cifre += w[fine + 1]; fine++; }   // «5804 01»
    partite.push({ pos: i, rotta: n.rotto, cifre: n.rotto ? '' : cifre, testo: n.rotto ? '' : (lettera.toUpperCase() + cifre) });
    numeri.push({ pos: i, valore: n.valore, ruolo: 'partita', conUnita: false, unita: '' });
    prendi(i, fine); i = fine;
  }
  // 3) scaffali: sigla e numero
  for (let i = 0; i < w.length; i++) {
    if (preso[i]) continue;
    const sg = siglaA(w, i);
    if (!sg || preso[sg.fine]) continue;
    const n = numeroA(w, sg.fine + 1);
    if (!n || n.rotto || n.valore < 1 || n.valore > 99 || preso[sg.fine + 1] || unitaDopo(n.fine)) continue;   // «bè trenta rocche»: il numero con l'unità è una quantità
    (sg.dubbio ? dubbi : scaffali).push(`${sg.sigla}-${n.valore}`);
    numeri.push({ pos: i, valore: n.valore, ruolo: sg.dubbio ? 'scaffale_forse' : 'scaffale', conUnita: false, unita: '' });
    prendi(i, n.fine); i = n.fine;
  }
  // 4) gli altri numeri
  for (let i = 0; i < w.length; i++) {
    if (preso[i]) continue;
    const n = numeroA(w, i);
    if (!n) {
      if (/^(un|una)$/.test(w[i]) && UNITA.test(w[i + 1] ?? '')) numeri.push({ pos: i, valore: 1, ruolo: 'quantita', conUnita: true, unita: classeUnita(w[i + 1]), parolaUnita: w[i + 1] });
      continue;
    }
    const prima = w[i - 1] ?? '', u = unitaDopo(n.fine);
    numeri.push({ pos: i, valore: n.valore, ruolo: prima === 'scaffale' || prima === 'posto' ? 'scaffale' : 'quantita', conUnita: !!u, unita: classeUnita(u), parolaUnita: u });
    i = n.fine;
  }
  numeri.sort((a, b) => a.pos - b.pos);
  const testo = w.join(' ');
  return { numeri, partite, scaffali: [...new Set(scaffali)], scaffaliDubbi: [...new Set(dubbi)],
    date: date.filter(d => d.data && d.consegna).map(d => d.data),          // solo le date di consegna: quella dell'ordine («il 30 novembre ho ordinato») no
    altroPosto: /\b(altro|secondo|nuovo) (scaffale|posto)\b/.test(testo),
    partitaNuova: /\b(nuova partita|partita nuova|partita e nuova|partita e una nuova)\b/.test(testo) };
}
// giorno e mese detti → data (anno: quello detto, altrimenti il prossimo giorno così a partire da un mese fa)
function dataDa(giorno, mese, anno, adesso) {
  if (!(giorno >= 1 && giorno <= 31 && mese >= 1 && mese <= 12)) return null;
  const oggi = new Date(adesso);
  let a = anno ? (anno < 100 ? 2000 + anno : anno) : oggi.getFullYear();
  const iso = y => `${y}-${String(mese).padStart(2, '0')}-${String(giorno).padStart(2, '0')}`;
  if (!anno && new Date(iso(a) + 'T12:00:00').getTime() < adesso - 31 * 86400000) a++;
  const d = new Date(iso(a) + 'T12:00:00');
  return isNaN(d) || d.toISOString().slice(0, 10) !== iso(a) ? null : iso(a);
}

// ── Cosa dice di fare la frase, dai verbi: 'carico', 'prelievo', 'ordine', 'arrivo', 'etichette';
//    null se non c'è un verbo che conosco; 'piu' se ce ne sono di operazioni diverse («ho fatto trenta
//    rocche, stampami le etichette»). «ho ordinato… arrivano il 15» è un ordine, non un arrivo.
const VERBI = {
  ordine: /^(ordinato|ordinata|ordinati|ordinate|ordinare|ordino|ordine)$/,
  arrivo: /^(arrivato|arrivata|arrivati|arrivate|giunto|giunta|giunti)$/,
  etichette: /^(etichetta|etichette|stampa|stampami|stampare|stampo|stampi|stampane)$/,
  prelievo: /^(prendo|presa|preso|presi|prese|prelevo|prelevato|prelevata|prelevati|prelevate|preleva|prelievo|tolgo|tolto|tolta|tolti|tolte|levo|levato|levati|uso|usato|usata|usati|usate|consumato|consumati)$/,
  carico: /^(carico|caricato|caricata|caricati|caricate|caricare|carica|caricami|fatto|fatta|fatti|fatte|aggiungo|aggiunto|aggiunte|aggiunti|prodotte)$/,   // «metto» no: «lo metto in produzione» è un prelievo
};
// «prodotto» è un verbo di carico solo dopo «ho», «abbiamo» («ho prodotto trenta rocche»); da solo è un nome («il prodotto finito»)
const haProdotto = (w, i) => /^prodott[oai]$/.test(w[i]) && /^(ho|abbiamo|ha|hanno)$/.test(w[i - 1] ?? '');
// «CARICO / CARICA» è un VERBO solo in una posizione sicura: è la prima parola della frase, oppure viene dopo una delle parole qui sotto
// («io carico», «li carico», «poi carico», «e carico», «oggi carico», «sì carico»). In ogni altro posto è un nome o un aggettivo («il
// solito carico», «a carico dell'hub», «tre box, carico di oggi», «verde carico») e NON fa un'operazione di carico. Le forme che sono
// solo verbo («caricato», «caricare», «caricami», «aggiungo») valgono dovunque. È un elenco di forme AMMESSE, non di parole che fermano:
// quattro passate di fila il difetto grave è stato un «carico» nome letto come verbo. Vale alla fonte (operazioneDetta), così tutte le
// regole che vengono dopo leggono la stessa cosa.
const PRIMA_DEL_VERBO = new Set(['io', 'lo', 'li', 'la', 'le', 'ne', 'ci', 'poi', 'ora', 'adesso', 'allora', 'ecco', 'anche', 'quindi', 'oggi', 'stamattina', 'si', 'ok']);   // (non «e» e «che»: «è carico», «che carico è?»)
// (e non quando dopo viene un aggettivo, che ne fa un nome: «oggi carico pesante», «carico completo»)
const DOPO_UN_NOME_CARICO = /^(pesant[ei]|gross[oi]|grand[ei]|piccol[oi]|legger[oi]|complet[oi]|pien[oi]|urgent[ei]|normal[ei]|doppi[oi]?|unic[oi]|solit[oi]|parzial[ei]|mist[oi]|inter[oi]|special[ei]|straordinari[oi]?|enorm[ei]|bell[oi]|brutt[oi])$/;
const caricoInPosizione = (w, i) => /^(carico|carica)$/.test(w[i]) && (i === 0 || PRIMA_DEL_VERBO.has(w[i - 1])) && !DOPO_UN_NOME_CARICO.test(w[i + 1] ?? '');
// dove sta, nella frase, il verbo del carico (-1 se non c'è). soloOra: solo le forme che dicono «lo faccio adesso» (non «caricato»)
export function doveCaricoVerbo(w, soloOra = false) {
  return w.findIndex((x, i) => caricoInPosizione(w, i) || (soloOra ? /^(caricami|caricare|aggiungo)$/ : /^(caricato|caricata|caricati|caricate|caricare|caricami|aggiungo|aggiunto|aggiunta|aggiunte|aggiunti)$/).test(x));
}
// Il carico è detto col suo verbo? Non valgono «fatto» e «prodotto»: il filato non si fa e non si produce.
export function caricoComeVerbo(frase) { return doveCaricoVerbo(norm(frase).split(' ').filter(Boolean)) >= 0; }
export function operazioneDetta(frase) {
  const w = norm(frase).split(' ').filter(Boolean);
  const eVerbo = (k, t, i) => (VERBI[k].test(t) && !(k === 'carico' && /^(carico|carica)$/.test(t) && !caricoInPosizione(w, i))) || (k === 'carico' && haProdotto(w, i));
  const trovate = Object.keys(VERBI).filter(k => w.some((t, i) => eVerbo(k, t, i)));
  const parole = w.filter((t, i) => Object.keys(VERBI).some(k => eVerbo(k, t, i)));
  let f = trovate;
  const soloFatto = !w.some((t, i) => eVerbo('carico', t, i) && !/^(fatto|fatta|fatti|fatte)$/.test(t));
  if (f.includes('ordine')) f = f.filter(x => x !== 'arrivo' && !(x === 'carico' && soloFatto));   // «ho fatto un ordine», «arrivano il 15»
  if (f.includes('etichette') && f.length === 2 && f.includes('carico') && !w.some((t, i) => /^(fatto|fatta|fatti|fatte|caricato|caricati|caricate|prodotte)$/.test(t) || haProdotto(w, i))) f = ['etichette'];   // «stampa le etichette che metto»
  return { operazione: f.length === 1 ? f[0] : f.length ? 'piu' : null, famiglie: f, parole };
}

export const numeriDellaFrase = frase => leggiFrase(frase).numeri.map(({ valore, ruolo, conUnita }) => ({ valore, ruolo, conUnita }));
export const quantitaDette = frase => leggiFrase(frase).numeri.filter(x => x.ruolo === 'quantita').map(x => x.valore);
// La quantità di una frase: il primo numero che non è né partita né scaffale (null se non l'ho capito)
export function primoNumero(frase) { const q = quantitaDette(frase); return q.length ? q[0] : null; }

// Un codice (di un filato, di una partita) è «detto» se compare nella frase per intero: una parola,
// o due o tre parole vicine («wi 016», «a c 22»). Un pezzo di un numero più lungo non vale.
export function dettoNellaFrase(frase, codice) {
  const c = norm(codice).replace(/ /g, '');
  if (!c) return false;
  const w = parole(frase).map(t => { if (soloCifre(t)) return t; const n = numero(t); return n === null ? t : String(n); });
  for (let i = 0; i < w.length; i++) for (let k = 1; k <= 3 && i + k <= w.length; k++) if (w.slice(i, i + k).join('') === c) return true;
  return false;
}

// ── Partite: nell'archivio sono scritte in tanti modi ("P.ta 5804_01", "p.ta 3192",
//    "Pta 1015", "P,ta 03", "[P.ta 75140]", "2026"). La chiave serve a confrontarle,
//    scriviPartita le scrive nel modo unico "P.ta CODICE".
function codicePartita(p) {
  return String(p ?? '')
    .replace(/[\[\](){}]/g, ' ')                    // "[P.ta 75140]", "P.ta [75140]"
    .replace(/[^A-Za-z0-9 ._\-\/,]/g, '')            // niente caratteri che l'app di oggi scriverebbe nella pagina così come sono
    .trim()
    .replace(/^partita\s*/i, '')
    .replace(/^p\s*[.,]?\s*ta\.?\s*/i, '')           // "P.ta 12", "p.ta12", "Pta 12", "P,ta 12"
    .replace(/,/g, '')
    .trim();
}
export function chiavePartita(p) {
  return codicePartita(p).toUpperCase().replace(/\s/g, '').replace(/^0+(?=[0-9A-Z])/, '');
}
// solo le cifre: per accorgersi di una partita «quasi uguale» (5804_01 detta «5804 01»)
export const cifrePartita = p => chiavePartita(p).replace(/\D/g, '');
export function scriviPartita(p) {
  const c = codicePartita(p).replace(/\s+/g, ' ');
  return c ? `P.ta ${c}` : '';
}

// ── Scaffali: "ac 22", "AC22", "ac-22", "a b undici" → "AC-22", "AB-11". Vuoto se non ha la forma di uno scaffale.
function scaffaleScritto(u) {
  let s = String(u ?? '').trim().toUpperCase().replace(/^SCAFFALE\s+/, '');
  s = s.replace(/^([A-Z])\s+([A-Z])(?=\s|-|\d)/, '$1$2');        // "A C 22" → "AC 22"
  s = s.replace(/^([A-Z]{2})\s*(\d)/, '$1-$2');
  s = normalizzaUbicazione(s);
  return /^[A-Z]{2}-\d{1,2}(-\d{1,2})?$/.test(s) ? s : '';
}
export function scaffale(u) {
  const scritto = scaffaleScritto(u);
  if (scritto) return scritto;
  // detto a parole: lettere col loro nome («bi», «ci», «elle») e numeri in lettere («undici»)
  const w = norm(u).split(' ').filter(t => t && !/^(scaffale|posto|in|nello|nel|lo|il)$/.test(t))
    .map(t => (soloCifre(t) ? t : numero(t) !== null ? String(numero(t)) : (t.length > 1 && t in LETTERE ? LETTERE[t] : t)));
  return w.length ? scaffaleScritto(w.join(' ')) : '';
}

// ── Date dette in italiano, per le risposte
export function dataBreve(v) {
  const d = v?.toDate ? v.toDate() : (v instanceof Date ? v : (v ? new Date(String(v).length === 10 ? v + 'T00:00:00' : v) : null));
  if (!d || isNaN(d)) return '';
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
}
export function oraBreve(v) {
  const d = v?.toDate ? v.toDate() : (v instanceof Date ? v : new Date(v));
  return isNaN(d) ? '' : d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}
