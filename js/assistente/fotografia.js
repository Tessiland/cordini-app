// ─── Assistente · fotografia ──────────────────────────────────────
// Lo stato dell'app messo in forma leggibile, con i conti già fatti
// (conti.js). Serve a due cose:
//  1) le tre risposte pronte (cosa finisce, cosa produrre, cosa arriva),
//     che il codice dà da solo, senza AI;
//  2) il testo che si passa all'AI insieme alla domanda: l'AI sceglie e
//     racconta, i numeri sono questi e non li calcola lei.
// Qui si ragiona per PRODOTTO (tipo + colore), sommando le sue righe: un
// prodotto con una riga vuota e 150 rocche in un altro scaffale non è
// «finito». (La sezione Alert dell'app ragiona invece riga per riga.)
// Solo lettura.

import { quadro, producibilita, SOGLIA_URGENTE, SOGLIA_MONITOR } from './conti.js';
import { nomePF, nomeMP, partitaDetta, ordiniInArrivo } from './controlli.js';
import { dataBreve, oraBreve } from './testi.js';

const sett = n => {
  if (!isFinite(n)) return '';
  if (n < 0.5) return 'meno di una settimana';
  const r = Math.round(n);
  return r === 1 ? 'circa 1 settimana' : `circa ${r} settimane`;
};
const rocche = n => `${n} ${n === 1 ? 'rocca' : 'rocche'}`;
const perSett = r => (r >= 10 ? Math.round(r) : Math.round(r * 10) / 10);
const perSettDetto = r => String(perSett(r)).replace('.', ',');           // nelle frasi per lui: «3,5», con la virgola
const maiuscola = s => s.charAt(0).toUpperCase() + s.slice(1);
const maiuscolaParole = s => String(s ?? '').toLowerCase().replace(/(^|[\s(\-'])([a-zà-ù])/g, (m, a, b) => a + b.toUpperCase());
function elencoBreve(nomi, max = 3) {
  const u = [...new Set(nomi)];
  if (u.length <= max) return u.length > 1 ? u.slice(0, -1).join(', ') + ' e ' + u[u.length - 1] : (u[0] ?? '');
  const resto = u.length - max;
  return `${u.slice(0, max).join(', ')} e ${resto === 1 ? 'un altro' : `altri ${resto}`}`;
}

// Un gruppo per prodotto: scorta totale, uscite totali, rocche producibili, stato
function perProdotto(stato, q) {
  const gruppi = new Map();
  for (const pf of stato.prodottiFiniti) {
    if (pf.eliminato) continue;
    const k = `${pf.nome}||${pf.colore}`;
    if (!gruppi.has(k)) gruppi.set(k, { chiave: k, nome: nomePF(pf), righe: [], stock: 0, rotazione: 0 });
    const g = gruppi.get(k);
    g.righe.push(pf);
    g.stock += pf.quantitaRocche ?? 0;
    g.rotazione += q.rot[pf.id] ?? 0;
  }
  // Le uscite di una partita archiviata restano uscite di quel prodotto, se il prodotto ha ancora righe vive: senza, finita e archiviata
  // la partita vecchia il prodotto sembrava vendersi meno (o per niente) e spariva dal consiglio.
  for (const pf of stato.prodottiFiniti) {
    if (!pf.eliminato) continue;
    const g = gruppi.get(`${pf.nome}||${pf.colore}`);
    if (g) g.rotazione += q.rot[pf.id] ?? 0;
  }
  for (const g of gruppi.values()) {
    g.rotazione = Math.round(g.rotazione * 1e6) / 1e6;                 // (somme con la virgola: 17,500000000000004 non deve diventare una decina in più)
    const conRicetta = g.righe.find(r => (r.coloriComponenti ?? []).length);
    g.senzaRicetta = !conRicetta;
    g.ricetta = conRicetta?.coloriComponenti ?? [];
    g.producibilita = conRicetta ? producibilita(conRicetta, q.mpPerId) : null;
    g.settimaneStock = g.rotazione > 0 ? g.stock / g.rotazione : Infinity;
    g.stato = g.stock === 0 ? (g.rotazione > 0 ? 'finito' : 'vuoto')
      : g.settimaneStock < SOGLIA_URGENTE ? 'sta_finendo' : g.settimaneStock < SOGLIA_MONITOR ? 'occhio' : 'ok';
  }
  return gruppi;
}
// Cosa si può dire del filato di un prodotto: c'è, manca (ordinato o da ordinare), non si sa
function notaFilato(g, q) {
  if (g.senzaRicetta) return 'non so se il filato basta: manca la ricetta';
  if (g.producibilita === null) {                            // la ricetta c'è, ma il conto non si può fare: dico perché
    const filati = g.ricetta.map(c => ({ c, m: q.mpTutti.get(c.idProdotto) }));
    const spariti = filati.filter(x => !x.m), congelati = filati.filter(x => x.m?.congelato), senzaChili = filati.filter(x => x.m && !x.m.congelato && !x.m.kgPerCartone);
    if (spariti.length) return `il filato della ricetta (${spariti.map(x => x.c.nomeColore || 'senza nome').join(', ')}) non è più in magazzino: va sistemata la ricetta`;
    if (congelati.length) return `il suo filato ${congelati.map(x => nomeMP(x.m)).join(', ')} è congelato: non si riordina`;
    if (senzaChili.length) return `non so se il filato basta: mancano i chili per cartone di ${senzaChili.map(x => nomeMP(x.m)).join(', ')}`;
    return 'non so se il filato basta';
  }
  if (g.producibilita > 0) return `il filato c'è, per ${rocche(g.producibilita)}`;
  const mancanti = g.ricetta.map(c => q.mpPerId.get(c.idProdotto)).filter(m => m && (m.quantitaDisponibile ?? 0) === 0);
  if (!mancanti.length) return 'manca il filato';
  const ordinati = mancanti.filter(m => (m.quantitaOrdinata ?? 0) > 0), daOrdinare = mancanti.filter(m => !((m.quantitaOrdinata ?? 0) > 0));
  const pezzi = [];
  if (daOrdinare.length) pezzi.push(`${daOrdinare.map(nomeMP).join(', ')}: va ordinato`);
  if (ordinati.length) pezzi.push(`${ordinati.map(nomeMP).join(', ')}: è già ordinato`);
  return `manca il filato ${pezzi.join('; ')}`;
}
const dove = g => g.righe.filter(r => (r.quantitaRocche ?? 0) > 0).map(r => r.ubicazione).filter(Boolean).join(', ');
const sottoAnomalie = q => q.anomalie.length ? `Ho lasciato fuori dal conto ${q.anomalie.length === 1 ? 'un prelievo registrato' : `${q.anomalie.length} prelievi registrati`} con un numero impossibile.` : '';

// ── Risposta pronta 1: cosa sta per finire
export function cosaStaFinendo(stato, adesso = Date.now()) {
  const q = quadro(stato, adesso), gruppi = [...perProdotto(stato, q).values()];
  const finiti = gruppi.filter(g => g.stato === 'finito').sort((a, b) => b.rotazione - a.rotazione);
  const quasi = gruppi.filter(g => g.stato === 'sta_finendo').sort((a, b) => a.settimaneStock - b.settimaneStock);
  const elenco = [
    ...finiti.map(g => ({ titolo: g.nome, numero: '0', unita: 'rocche', tono: 'rosso', dettaglio: `finito · ne escono ${perSettDetto(g.rotazione)} a settimana · ${notaFilato(g, q)}` })),
    ...quasi.map(g => ({ titolo: g.nome, numero: String(g.stock), unita: 'rocche', tono: 'ambra', dettaglio: `bastano per ${sett(g.settimaneStock)} · ne escono ${perSettDetto(g.rotazione)} a settimana · scaffale ${dove(g) || '—'}` })),
    ...q.filatoCorto.map(a => ({ titolo: `Filato ${nomeMP(a.mp)}`, numero: String(a.cartoniDisponibili), unita: 'box', tono: 'ambra',
      dettaglio: `basta per ${sett(a.settCopertura)}${(a.mp.quantitaOrdinata ?? 0) > 0 ? ' · già ordinato' : ' · da ordinare'}` })),
  ];
  let dire;
  if (!elenco.length) dire = 'Adesso non c\'è niente che sta per finire.';
  else {
    const pezzi = [];
    if (finiti.length) pezzi.push(`${finiti.length === 1 ? 'È finito' : 'Sono finiti'} ${elencoBreve(finiti.map(g => g.nome))}`);
    if (quasi.length) pezzi.push(`${quasi.length === 1 ? 'sta finendo' : 'stanno finendo'} ${elencoBreve(quasi.map(g => g.nome))}`);
    if (q.filatoCorto.length) pezzi.push(`${q.filatoCorto.length === 1 ? 'è poco il filato' : 'sono pochi i filati'} ${elencoBreve(q.filatoCorto.map(a => nomeMP(a.mp)))}`);
    dire = maiuscola(pezzi.join('; ')) + '.';
  }
  return { dire, sotto: sottoAnomalie(q), elenco };
}

// ── Risposta pronta 2: cosa mettere in produzione (il consiglio del giorno: «cosa devo fare oggi?»)
// Guarda UN MESE avanti (dal 05/12/2026, Giovanni: «un elenco parlato di cordini che in funzione del consumo stanno per finire e che si
// devono produrre»): i prodotti che si vendono e hanno scorta per meno di SETTIMANE_PRODUZIONE settimane, dal più urgente. Per ognuno
// dice quante rocche servono per arrivare a un mese di scorta (arrotondate alla decina: è un minimo, non un ordine) e se il filato c'è.
// Prima c'erano solo i finiti e quelli sotto le due settimane: sul magazzino vero era un nome solo.
export const SETTIMANE_PRODUZIONE = 4;
const decina = n => Math.ceil(n / 10) * 10;
export function cosaProdurre(stato, adesso = Date.now()) {
  const q = quadro(stato, adesso), gruppi = [...perProdotto(stato, q).values()];
  const daFare = gruppi.filter(g => g.rotazione > 0 && g.settimaneStock < SETTIMANE_PRODUZIONE)
    .sort((a, b) => (a.settimaneStock - b.settimaneStock) || (b.rotazione - a.rotazione));
  const bisogno = g => Math.max(1, Math.round((g.rotazione * SETTIMANE_PRODUZIONE - g.stock) * 1e6) / 1e6);     // il conto vero
  const servono = g => decina(bisogno(g));                                                                     // quello che si dice: la decina sopra
  const siPuo = daFare.filter(g => g.producibilita > 0);
  const nonSo = daFare.filter(g => g.producibilita === null);
  const fermi = daFare.filter(g => g.producibilita === 0);
  const riga = (g, tono) => ({ titolo: g.nome, numero: String(g.stock), unita: 'rocche', tono,
    dettaglio: `${g.stock === 0 ? 'finito' : `bastano per ${sett(g.settimaneStock)}`} · ne escono ${perSettDetto(g.rotazione)} a settimana · per un mese ne servono ${g.stock === 0 ? '' : 'altre '}${servono(g)} · ${notaFilato(g, q)}` });
  const elenco = [...siPuo.map(g => riga(g, 'verde')), ...nonSo.map(g => riga(g, 'ambra')), ...fermi.map(g => riga(g, 'rosso'))];
  const nomi = l => elencoBreve(l.map(g => g.nome));
  const come = g => (g.stock === 0 ? 'è finito' : g.settimaneStock < SOGLIA_URGENTE ? 'sta finendo' : `basta per ${sett(g.settimaneStock)}`);
  const frasi = [];
  if (!daFare.length) frasi.push('Adesso non c\'è niente da produrre: quello che si vende basta per almeno un mese.');
  else if (siPuo.length) {
    // (se il filato basta per meno rocche di quelle che servono, a voce si dice: sulla scheda c'è, ma lui ascolta)
    const primo = siPuo[0], poco = primo.producibilita < bisogno(primo);
    frasi.push(`Per primo ${primo.nome}: ${come(primo)} e il filato c'è${poco ? `, ma solo per ${rocche(primo.producibilita)}` : primo.producibilita < servono(primo) ? `, per ${rocche(primo.producibilita)}` : ''}. Ne servono almeno ${servono(primo)}.` + (siPuo.length > 1 ? ` Poi ${nomi(siPuo.slice(1))}.` : ''));
    if (fermi.length) frasi.push(`Manca il filato per ${nomi(fermi)}.`);
    if (nonSo.length) frasi.push(`Per ${nomi(nonSo)} non so dirti se il filato basta.`);
  } else if (nonSo.length) {
    frasi.push(`${nonSo.length > 1 ? 'Servirebbero' : 'Servirebbe'} ${nomi(nonSo)}, ma non so dirti se il filato basta.`);
    if (fermi.length) frasi.push(`Manca il filato per ${nomi(fermi)}.`);
  } else frasi.push(`${fermi.length > 1 ? 'Servirebbero' : 'Servirebbe'} ${nomi(fermi)}, ma manca il filato.`);
  const base = daFare.length ? 'Guardo un mese avanti, sulle uscite degli ultimi due mesi. Le rocche che servono sono il minimo per arrivare a un mese di scorta.' : '';
  return { dire: frasi.join(' '), sotto: [base, sottoAnomalie(q)].filter(Boolean).join(' '), elenco };
}

// Quando è prevista la consegna di una riga d'ordine: la data, se c'è; altrimenti la nota scritta sul filato
// («Spedizione settimana 50…», quella del bollino nella scheda) o sull'ordine
const minuscola = s => s.charAt(0).toLowerCase() + s.slice(1);
// La nota del filato vale solo se quel filato ha UNA riga aperta: con due ordini non so a quale si riferisce.
function consegna(r, o, stato) {
  if (r.dataSpedizione) return `spedizione prevista il ${dataBreve(r.dataSpedizione)}`;
  const aperte = ordiniInArrivo(stato).reduce((t, x) => t + (x.prodotti ?? []).filter(y => !y.ricevuto && y.idProdotto === r.idProdotto).length, 0);
  const notaFilato = aperte === 1 ? (stato.prodotti ?? []).find(m => m.id === r.idProdotto)?.notaConsegna : '';
  const nota = String(notaFilato || o.infoConsegna || '').replace(/\s+/g, ' ').trim();
  return nota ? minuscola(nota).slice(0, 160) : '';
}

// ── Risposta pronta 3: cosa deve arrivare
export function cosaDeveArrivare(stato) {
  const elenco = [];
  for (const o of ordiniInArrivo(stato)) for (const r of o.prodotti ?? []) {
    if (r.ricevuto) continue;
    elenco.push({ titolo: `${maiuscolaParole(r.nome)} (${o.idFornitore})`, numero: String(r.quantitaOrdinata), unita: String(r.unita).toUpperCase() === 'KG' ? 'chili' : 'box', tono: 'blu',
      dettaglio: `ordinato il ${dataBreve(o.dataOrdine) || '—'} · ${consegna(r, o, stato) || 'senza data di spedizione'}` });
  }
  const dire = !elenco.length ? 'Non c\'è nessun ordine in arrivo.'
    : `${elenco.length === 1 ? 'Deve arrivare' : 'Devono arrivare'} ${elencoBreve(elenco.map(e => e.titolo))}.`;
  return { dire, sotto: '', elenco };
}

// ── Il testo per l'AI. Gli id veri sono lunghi: qui si usano sigle corte (p1, f1, o1)
//    e la tabella per ritradurle resta nel programma.
export function fotografia(stato, adesso = Date.now()) {
  const q = quadro(stato, adesso), gruppi = perProdotto(stato, q);
  const sigle = { pf: new Map(), mp: new Map(), ord: new Map() }, daSigla = new Map();
  const sigla = (tipo, pre, id) => { if (!sigle[tipo].has(id)) { const s = pre + (sigle[tipo].size + 1); sigle[tipo].set(id, s); daSigla.set(s, { tipo, id }); } return sigle[tipo].get(id); };
  const pulisci = s => String(s ?? '').replace(/[|\n\r]/g, ' ').trim();
  const L = [];
  const d = new Date(adesso);
  L.push(`OGGI: ${d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ore ${oraBreve(d)}`);

  L.push('', 'ROCCHE (prodotto finito). Un prodotto è un tipo più un colore; può stare su più righe (partite o scaffali diversi).',
    'Per ogni prodotto: «= colore | totale rocche | uscite a settimana | stato», poi le sue righe: «sigla | partita | scaffale | rocche».');
  const attivi = stato.prodottiFiniti.filter(p => !p.eliminato)
    .sort((a, b) => (a.nome ?? '').localeCompare(b.nome ?? '', 'it') || (a.colore ?? '').localeCompare(b.colore ?? '', 'it') || String(a.id).localeCompare(String(b.id)));
  let tipo = null, prodotto = null;
  for (const p of attivi) {
    if (p.nome !== tipo) { tipo = p.nome; prodotto = null; L.push(`# ${pulisci(tipo)}`); }
    const g = gruppi.get(`${p.nome}||${p.colore}`);
    if (g.chiave !== prodotto) {
      prodotto = g.chiave;
      const st = g.stato === 'finito' ? `FINITO, ${notaFilato(g, q)}`
        : g.stato === 'vuoto' ? 'a zero, nessuna uscita nelle ultime 8 settimane'
        : g.stato === 'sta_finendo' ? `STA FINENDO, basta per ${g.settimaneStock.toFixed(1)} settimane, ${notaFilato(g, q)}`
        : g.stato === 'occhio' ? `da tenere d'occhio, basta per ${g.settimaneStock.toFixed(1)} settimane` : 'ok';
      L.push(`= ${pulisci(p.colore)} | ${g.stock} | ${g.rotazione ? perSett(g.rotazione) : 0} | ${st}`);
    }
    L.push(`  ${[sigla('pf', 'p', p.id), partitaDetta(p.partita), pulisci(p.ubicazione) || '-', p.quantitaRocche ?? 0].join(' | ')}`);
  }

  L.push('', 'FILATI (materia prima, in box):', 'sigla | fornitore | colore | codice | box | soglia | ordinati | spedizione prevista | note');
  const filati = [...stato.prodotti].sort((a, b) => (a.idFornitore ?? '').localeCompare(b.idFornitore ?? '', 'it') || (a.nome ?? '').localeCompare(b.nome ?? '', 'it') || String(a.id).localeCompare(String(b.id)));
  const corti = new Map(q.filatoCorto.map(a => [a.mp.id, a]));
  const daOrd = new Set(q.filatoDaOrdinare.map(m => m.id));
  for (const m of filati) {
    const note = [m.congelato ? 'congelato (non si riordina)' : '', corti.has(m.id) ? `finisce in ${corti.get(m.id).settCopertura.toFixed(1)} settimane` : '', daOrd.has(m.id) ? 'sotto soglia, da ordinare' : '',
      m.notaConsegna && (m.quantitaOrdinata ?? 0) > 0 ? `nota di consegna: ${pulisci(m.notaConsegna)}` : ''].filter(Boolean).join('; ');
    L.push([sigla('mp', 'f', m.id), pulisci(m.idFornitore), pulisci(m.nome), pulisci(m.codice) || '-', m.quantitaDisponibile ?? 0, m.sogliaAvviso ?? '-',
      (m.quantitaOrdinata ?? 0) > 0 ? `${m.quantitaOrdinata} ${m.unitaDiAcquisto ?? ''}`.trim() : 0, m.dataSpedizione || '-', note || '-'].join(' | '));
  }

  const inArrivo = ordiniInArrivo(stato);
  L.push('', 'ORDINI AI FORNITORI IN ARRIVO:');
  if (!inArrivo.length) L.push('nessuno');
  for (const o of inArrivo) {
    L.push(`${sigla('ord', 'o', o.id)} | ${pulisci(o.idFornitore)} | ordinato il ${dataBreve(o.dataOrdine) || '-'}`);
    (o.prodotti ?? []).forEach((r, i) => { if (!r.ricevuto) L.push(`  riga ${i} | ${pulisci(r.nome)} | ${r.quantitaOrdinata} ${r.unita} | spedizione prevista: ${r.dataSpedizione || pulisci(consegna(r, o, stato)) || 'non indicata'}`); });
  }

  const prod = (stato.ordiniProduzione ?? []).filter(o => o.stato !== 'chiuso');
  L.push('', 'ORDINI DI PRODUZIONE APERTI (richieste dell\'hub, si prelevano col palmare):');
  if (!prod.length) L.push('nessuno');
  for (const o of prod) {
    const items = o.items ?? [], fatti = items.filter(i => i.spuntato).length;
    L.push(`ordine ${pulisci(o.numero)} | hub ${pulisci(o.hub) || '-'} | ${fatti} righe fatte su ${items.length}`);
    for (const i of items.filter(i => !i.spuntato).slice(0, 40)) L.push(`  da fare | ${pulisci(i.descrizione ?? i.nome ?? i.sku ?? '')} | ${i.qtyRichiesta ?? ''} rocche`);
  }

  const oggi = new Date(adesso); oggi.setHours(0, 0, 0, 0);
  const millis = t => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : new Date(t).getTime());
  const recenti = [...(stato.movimentiPF ?? []).map(m => ({ ...m, _u: 'rocche' })), ...(stato.movimentiMP ?? []).map(m => ({ ...m, _u: 'box' }))]
    .filter(m => millis(m.timestamp) >= oggi.getTime() - 2 * 86400000).sort((a, b) => millis(b.timestamp) - millis(a.timestamp)).slice(0, 60);
  L.push('', 'MOVIMENTI DEGLI ULTIMI TRE GIORNI (dal più recente):');
  if (!recenti.length) L.push('nessuno');
  for (const m of recenti) {
    const t = new Date(millis(m.timestamp));
    L.push(`${t.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' })} ${oraBreve(t)} | ${pulisci(m.tipo)}${m.annullato ? ' (annullato)' : ''} | ${m.quantita} ${m._u} | ${pulisci(m.nomeProdotto)} | resta ${m.quantitaDopo} | ${pulisci(String(m.operatore ?? '').split('@')[0])}`);
  }

  if (q.anomalie.length) L.push('', `ATTENZIONE: ${q.anomalie.length} prelievo/i con un numero impossibile sono stati lasciati fuori dal conto delle uscite.`);
  return { testo: L.join('\n'), daSigla, sigle };
}

// Scheda di un prodotto o di un filato con i numeri veri, per mostrare le risposte dell'AI
export function scheda(tipo, id, stato, adesso = Date.now()) {
  const q = quadro(stato, adesso);
  if (tipo === 'pf') {
    const p = stato.prodottiFiniti.find(x => x.id === id && !x.eliminato); if (!p) return null;
    const g = perProdotto(stato, q).get(`${p.nome}||${p.colore}`);
    const altre = g.stock - (p.quantitaRocche ?? 0);
    return { titolo: nomePF(p), numero: String(p.quantitaRocche ?? 0), unita: 'rocche',
      tono: g.stato === 'finito' ? 'rosso' : g.stato === 'sta_finendo' ? 'ambra' : 'grigio',
      dettaglio: [`partita ${partitaDetta(p.partita)}`, `scaffale ${p.ubicazione || '—'}`, altre > 0 ? `altre ${altre} in altri scaffali` : '',
        g.rotazione ? `ne escono ${perSettDetto(g.rotazione)} a settimana` : 'nessuna uscita nelle ultime 8 settimane'].filter(Boolean).join(' · ') };
  }
  if (tipo === 'mp') {
    const m = stato.prodotti.find(x => x.id === id); if (!m) return null;
    return { titolo: `Filato ${nomeMP(m)}`, numero: String(m.quantitaDisponibile ?? 0), unita: 'box', tono: (m.quantitaDisponibile ?? 0) === 0 ? 'rosso' : 'grigio',
      dettaglio: [`codice ${m.codice ?? '—'}`, m.kgPerCartone > 0 && (m.quantitaDisponibile ?? 0) > 0 ? `circa ${Math.round((m.quantitaDisponibile ?? 0) * m.kgPerCartone)} chili` : '', (m.quantitaOrdinata ?? 0) > 0 ? `in arrivo ${m.quantitaOrdinata} ${String(m.unitaDiAcquisto ?? '').toLowerCase()}${m.dataSpedizione ? `, spedizione il ${dataBreve(m.dataSpedizione)}` : ''}` : 'nessun ordine in arrivo', m.congelato ? 'congelato' : ''].filter(Boolean).join(' · ') };
  }
  if (tipo === 'ord') {
    const o = (stato.ordini ?? []).find(x => x.id === id); if (!o) return null;
    const aperte = (o.prodotti ?? []).filter(r => !r.ricevuto);
    return { titolo: `Ordine ${o.idFornitore}`, numero: String(aperte.length), unita: aperte.length === 1 ? 'riga' : 'righe', tono: 'blu',
      dettaglio: `del ${dataBreve(o.dataOrdine) || '—'} · ${aperte.map(r => `${maiuscolaParole(r.nome)} ${r.quantitaOrdinata} ${String(r.unita).toLowerCase()}`).join(', ')}` };
  }
  return null;
}
