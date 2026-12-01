// ─── Assistente · conti ───────────────────────────────────────────
// Gli stessi conti della sezione Alert (js/alert.js): vendite delle ultime
// settimane, rocche producibili col filato che c'è, settimane di copertura.
// Sono ricopiati qui per non toccare l'app di oggi: la prova
// «stessi-conti» controlla che diano gli stessi risultati di alert.js.
// Una sola differenza voluta: un prelievo impossibile (più rocche di quante
// ne stanno in magazzino) non entra nelle vendite e viene segnalato.

export const GIORNI = 60;
export const SOGLIA_URGENTE = 2;      // settimane
export const SOGLIA_MONITOR = 8;      // settimane
export const PESO_ROCCA_KG = 0.200;
export const MOVIMENTO_IMPOSSIBILE = 2000;   // rocche in un solo prelievo: la riga più piena ne ha meno di 400

const millis = t => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : (t ? new Date(t).getTime() : NaN));

// rocche vendute a settimana per prodotto (solo i prelievi, come alert.js)
export function rotazioni(movimentiPF, { adesso = Date.now(), scartaImpossibili = true } = {}) {
  const dal = adesso - GIORNI * 86400000;
  const totali = {}, anomalie = [];
  for (const m of movimentiPF) {
    if (m.tipo !== 'prelievo' || !m.idProdotto) continue;
    const quando = millis(m.timestamp);
    if (isNaN(quando) || quando < dal) continue;       // senza data non conta: la richiesta di alert.js li lascia fuori
    const q = m.quantita ?? 0;
    if (scartaImpossibili && q >= MOVIMENTO_IMPOSSIBILE) { anomalie.push(m); continue; }
    totali[m.idProdotto] = (totali[m.idProdotto] ?? 0) + q;
  }
  const rot = {};
  for (const id in totali) rot[id] = totali[id] / (GIORNI / 7);
  return { rot, anomalie };
}

// rocche che si possono produrre col filato in magazzino; null se manca la ricetta
export function producibilita(pf, mpPerId) {
  const componenti = pf.coloriComponenti ?? [];
  if (componenti.length === 0) return null;
  let minKg = Infinity;
  for (const comp of componenti) {
    const mp = mpPerId.get(comp.idProdotto);
    if (!mp?.kgPerCartone) return null;
    const kg = (mp.quantitaDisponibile ?? 0) * mp.kgPerCartone;
    const pct = (comp.percentuale ?? 0) / 100;
    if (pct <= 0) return null;
    minKg = Math.min(minKg, kg / pct);
  }
  return isFinite(minKg) ? Math.floor(minKg / PESO_ROCCA_KG) : 0;
}

// le tre corsie dei prodotti finiti, come nella sezione Alert
export function corsiePF(prodottiFiniti, mpPerId, rot) {
  const fermi = [], esaurimento = [], osservazione = [];
  for (const pf of prodottiFiniti) {
    if (pf.eliminato) continue;
    const stock = pf.quantitaRocche ?? 0;
    const rotazione = rot[pf.id] ?? 0;
    const prod = producibilita(pf, mpPerId);
    const puoProdurre = prod !== null && prod > 0;
    if (stock === 0) {
      fermi.push({ corsia: 'fermi', pf, stock, rotazione, producibilita: prod, puoProdurre, settimaneStock: 0,
        settimaneTotali: puoProdurre ? prod / Math.max(rotazione, 0.01) : 0 });
      continue;
    }
    if (rotazione === 0) continue;
    const settimaneStock = stock / rotazione;
    const settimaneProd = prod !== null ? prod / rotazione : null;
    const settimaneTotali = settimaneStock + (settimaneProd ?? 0);
    const riga = { pf, stock, rotazione, producibilita: prod, puoProdurre, settimaneStock, settimaneProd, settimaneTotali };
    if (settimaneTotali < SOGLIA_URGENTE) esaurimento.push({ corsia: 'esaurimento', ...riga });
    else if (settimaneTotali < SOGLIA_MONITOR) osservazione.push({ corsia: 'osservazione', ...riga });
  }
  fermi.sort((a, b) => (a.puoProdurre !== b.puoProdurre) ? (a.puoProdurre ? 1 : -1)
    : (a.pf.nome ?? '').localeCompare(b.pf.nome ?? '', 'it'));
  esaurimento.sort((a, b) => a.settimaneTotali - b.settimaneTotali);
  osservazione.sort((a, b) => a.settimaneTotali - b.settimaneTotali);
  return { fermi, esaurimento, osservazione };
}

// filati che finiscono entro due settimane, col consumo stimato dalle vendite
export function filatoCorto(prodottiFiniti, mpPerId, rot) {
  const consumi = new Map();
  for (const pf of prodottiFiniti) {
    if (pf.eliminato) continue;
    const r = rot[pf.id] ?? 0;
    if (r === 0) continue;
    for (const comp of pf.coloriComponenti ?? []) {
      const mp = mpPerId.get(comp.idProdotto);
      if (!mp?.kgPerCartone) continue;
      const pct = (comp.percentuale ?? 0) / 100;
      if (pct <= 0) continue;
      const kgSett = r * PESO_ROCCA_KG * pct;
      if (!consumi.has(mp.id)) consumi.set(mp.id, { mp, consumoKgSett: 0, pfCoinvolti: [] });
      const c = consumi.get(mp.id);
      c.consumoKgSett += kgSett;
      c.pfCoinvolti.push({ nome: `${pf.nome ?? ''} — ${pf.colore ?? ''}`.trim(), consumoKgSett: kgSett });
    }
  }
  const esito = [];
  for (const { mp, consumoKgSett, pfCoinvolti } of consumi.values()) {
    if (consumoKgSett <= 0) continue;
    const kgDisponibili = (mp.quantitaDisponibile ?? 0) * (mp.kgPerCartone ?? 0);
    const settCopertura = kgDisponibili / consumoKgSett;
    if (settCopertura < SOGLIA_URGENTE) esito.push({ corsia: 'mp', mp, kgDisponibili, consumoKgSett, settCopertura,
      cartoniDisponibili: mp.quantitaDisponibile ?? 0, pfCoinvolti: pfCoinvolti.sort((a, b) => b.consumoKgSett - a.consumoKgSett) });
  }
  return esito.sort((a, b) => a.settCopertura - b.settCopertura);
}

// filati sotto la soglia e senza ordine in corso: la stessa regola delle «Proposte» d'ordine
export function filatoDaOrdinare(prodottiMP) {
  return prodottiMP.filter(p => p.quantitaDisponibile <= p.sogliaAvviso && !(p.quantitaOrdinata > 0) && !p.congelato);
}

// Tutti i conti in un colpo solo, a partire dai dati caricati dall'app
export function quadro({ prodottiFiniti = [], prodotti = [], movimentiPF = [] }, adesso = Date.now()) {
  // come renderDashboard di alert.js: i filati congelati restano fuori dai conti
  const mpPerId = new Map(prodotti.filter(p => !p.congelato).map(p => [p.id, p]));
  const mpTutti = new Map(prodotti.map(p => [p.id, p]));
  const { rot, anomalie } = rotazioni(movimentiPF, { adesso });
  const corsie = corsiePF(prodottiFiniti, mpPerId, rot);
  const statoPF = new Map();
  for (const lista of [corsie.fermi, corsie.esaurimento, corsie.osservazione]) for (const a of lista) statoPF.set(a.pf.id, a);
  return {
    rot, anomalie, mpPerId, mpTutti, statoPF, ...corsie,
    filatoCorto: filatoCorto(prodottiFiniti, mpPerId, rot),
    filatoDaOrdinare: filatoDaOrdinare(prodotti),
  };
}
