// ─── Assistente · azioni ──────────────────────────────────────────
// Le sole scritture dell'assistente. Si arriva qui dopo il Sì sul cartello.
// Ogni operazione:
//  · è una transazione: quantità e riga nello storico cambiano insieme;
//  · ha una CHIAVE, nata col cartello: la riga nello storico prende quel
//    nome, quindi due «Sì» sullo stesso cartello registrano una volta sola;
//  · lascia la nota «Assistente — … — «frase detta»» (ripulita);
//  · restituisce la ricetta per annullarla, e la lascia scritta nel suo movimento
//    (campo «esito»): recupera() la ritrova se la risposta si perde per strada.
//    L'annulla rimette i valori di
//    prima e funziona una volta sola. Se nel frattempo il numero è cambiato
//    per movimenti registrati (di solito un prelievo col palmare), propone
//    l'annullo «per differenza» e lo fa solo dopo un altro Sì; se è cambiato
//    senza lasciare traccia, si ferma e lo dice invece di fare un conto sbagliato.
// Le funzioni dell'archivio arrivano da fuori (fs): le prove usano un
// archivio finto e l'app quello vero, con lo stesso codice.

const BOX_MASSIMI = 200, CHILI_MASSIMI = 5000;

export function creaAzioni(fs, db, { operatore }) {
  const { doc, collection, runTransaction, serverTimestamp, getDoc, getDocs, query, where } = fs;
  // la nota finisce nello storico dell'app di oggi, che la scrive nella pagina così com'è: niente segni che diventino codice
  const pulisci = s => String(s ?? '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const nota = (cosa, frase) => `Assistente — ${cosa}${pulisci(frase) ? ` — «${pulisci(frase)}»` : ''}`;
  const nomeMovPF = d => `${d.fornitore ?? ''} — ${d.nome ?? ''} — ${d.colore ?? ''}`;
  const base = () => ({ operatore, timestamp: serverTimestamp(), origine: 'assistente' });
  const rifMov = (coll, chiave, coda = '') => doc(db, coll, `ass_${chiave}${coda}`);
  const nuovoMov = coll => doc(collection(db, coll));
  const chiaveBuona = c => { if (typeof c !== 'string' || !/^[0-9a-f]{24}$/.test(c)) throw new Error('Operazione senza chiave: riprova dall\'inizio.'); };   // solo la forma di nuovaChiave()
  const GIA_FATTA = 'Questa operazione è già stata registrata.';

  // ── Rocche prodotte, su una riga che esiste già
  async function caricoRocche({ idPF, quantita, frase }, chiave) {
    const ref = doc(db, 'prodotti_finiti', idPF), mov = rifMov('movimenti_pf', chiave);
    let e;
    await runTransaction(db, async t => {
      if ((await t.get(mov)).exists()) throw new Error(GIA_FATTA);
      const s = await t.get(ref);
      if (!s.exists()) throw new Error('Non trovo più questo prodotto.');
      const d = s.data();
      if (d.eliminato) throw new Error('Questo prodotto è stato archiviato.');
      const prima = d.quantitaRocche ?? 0, dopo = prima + quantita;
      e = { prima, dopo, idPF, annulla: { tipo: 'rocche', idPF, quantita, prima, dopo, movimento: mov.id } };
      t.update(ref, { quantitaRocche: dopo });
      t.set(mov, { ...base(), idProdotto: idPF, nomeProdotto: nomeMovPF(d), tipo: 'carico', quantita, quantitaDopo: dopo, nota: nota('carico', frase), esito: JSON.stringify(e) });
    });
    return e;
  }

  // ── Rocche prodotte, su una riga nuova (partita nuova, o stessa partita in un altro scaffale)
  async function caricoRoccheNuovaRiga({ idModello, partita, ubicazione, quantita, frase }, chiave) {
    const modello = doc(db, 'prodotti_finiti', idModello), mov = rifMov('movimenti_pf', chiave);
    const nuova = doc(db, 'prodotti_finiti', `ass_${chiave}`);
    const e = { prima: 0, dopo: quantita, idPF: nuova.id, annulla: { tipo: 'riga_nuova', idPF: nuova.id, quantita, prima: 0, dopo: quantita, movimento: mov.id } };
    await runTransaction(db, async t => {
      if ((await t.get(mov)).exists()) throw new Error(GIA_FATTA);
      const s = await t.get(modello);
      if (!s.exists()) throw new Error('Non trovo più questo prodotto.');
      const m = s.data();
      t.set(nuova, {
        fornitore: m.fornitore ?? '', nome: m.nome ?? '', colore: m.colore ?? '',
        coloriComponenti: m.coloriComponenti ?? [], tipoLavorazione: m.tipoLavorazione ?? 'cordini',
        sogliaAvviso: m.sogliaAvviso ?? 0, sku: m.sku ?? '',
        partita: partita ?? '', ubicazione: ubicazione ?? '', quantitaRocche: quantita,
        eliminato: false, maiConsegnata: true, createdAt: serverTimestamp(), origine: 'assistente',
      });
      t.set(mov, { ...base(), idProdotto: nuova.id, nomeProdotto: nomeMovPF(m), tipo: 'carico', quantita, quantitaDopo: quantita, nota: nota('carico su riga nuova', frase), esito: JSON.stringify(e) });
    });
    return e;
  }

  // ── Filato: box presi per produrre, o caricati a mano
  async function movimentoFilato({ idMP, quantita, verso, frase }, chiave) {
    const ref = doc(db, 'prodotti', idMP), mov = rifMov('movimenti', chiave);
    let e;
    await runTransaction(db, async t => {
      if ((await t.get(mov)).exists()) throw new Error(GIA_FATTA);
      const s = await t.get(ref);
      if (!s.exists()) throw new Error('Non trovo più questo filato.');
      const d = s.data();
      const prima = d.quantitaDisponibile ?? 0, dopo = prima + verso * quantita;
      if (dopo < 0) throw new Error(`Di questo filato ${prima === 1 ? 'c\'è solo 1 box' : `ci sono solo ${prima} box`}.`);
      e = { prima, dopo, idMP, annulla: { tipo: 'filato', idMP, quantita, verso, prima, dopo, movimento: mov.id } };
      t.update(ref, { quantitaDisponibile: dopo });
      t.set(mov, { ...base(), idProdotto: idMP, nomeProdotto: d.nome ?? '', tipo: verso > 0 ? 'carico' : 'prelievo', quantita, quantitaDopo: dopo, nota: nota(verso > 0 ? 'carico' : 'prelievo', frase), esito: JSON.stringify(e) });
    });
    return e;
  }

  // ── Arrivo di un ordine: righe = [{ indice, box, chili?, resto? }] (già passate da controlli.arrivo; qui si ricontrolla).
  //    Per una riga a chili: «chili» sono quelli arrivati e «resto» quelli che il cartello ha detto che restano da arrivare.
  async function arrivo({ idOrdine, righe, frase }, chiave) {
    const visti = new Set();
    for (const r of righe ?? []) {
      if (!Number.isInteger(r?.indice) || r.indice < 0 || visti.has(r.indice)) throw new Error('Le righe dell\'arrivo non tornano: riapri «È arrivata merce».');
      if (!Number.isInteger(r.box) || r.box < 1 || r.box >= BOX_MASSIMI) throw new Error('Il numero dei box non è valido.');
      if (typeof r.idProdotto !== 'string' || !r.idProdotto) throw new Error('Le righe dell\'arrivo non tornano: riapri «È arrivata merce».');
      if (r.chili != null && (!Number.isInteger(r.chili) || r.chili < 1 || r.chili >= CHILI_MASSIMI)) throw new Error('Il numero dei chili non è valido.');
      if (r.resto != null && (r.chili == null || !(r.resto >= 0))) throw new Error('Le righe dell\'arrivo non tornano: riapri «È arrivata merce».');
      visti.add(r.indice);
    }
    if (!visti.size) throw new Error('Nessuna riga da registrare.');
    const ordRef = doc(db, 'ordini', idOrdine), segno = rifMov('movimenti', chiave, '_0');
    let fatte, primaFilati, e;
    await runTransaction(db, async t => {
      if ((await t.get(segno)).exists()) throw new Error(GIA_FATTA);
      const os = await t.get(ordRef);
      if (!os.exists()) throw new Error('Non trovo più questo ordine.');
      const ordine = os.data(), linee = [...(ordine.prodotti ?? [])];
      for (const r of righe) {
        if (!linee[r.indice]) throw new Error('Una riga dell\'ordine non c\'è più.');
        if (linee[r.indice].ricevuto) throw new Error('Queste righe risultano già arrivate.');
        if (linee[r.indice].idProdotto !== r.idProdotto || (r.ordinati != null && (linee[r.indice].quantitaOrdinata ?? 0) !== r.ordinati))   // le righe si sono spostate (un annulla) o cambiate
          throw new Error('Nel frattempo l\'ordine è cambiato: riapri «È arrivata merce».');
      }
      const letti = new Map();
      for (const id of new Set(righe.map(r => linee[r.indice].idProdotto))) letti.set(id, await t.get(doc(db, 'prodotti', id)));   // prima tutte le letture
      const cambi = new Map(), resti = [], movimenti = []; fatte = []; primaFilati = {};
      righe.forEach((r, n) => {
        const linea = linee[r.indice], s = letti.get(linea.idProdotto);
        if (!s.exists()) throw new Error(`Il filato «${linea.nome}» non è più in magazzino.`);
        const d = s.data();
        if (!cambi.has(linea.idProdotto)) {
          primaFilati[linea.idProdotto] = { disp: d.quantitaDisponibile ?? 0, ord: d.quantitaOrdinata ?? 0, data: d.dataSpedizione ?? null, nota: d.notaConsegna ?? '' };
          cambi.set(linea.idProdotto, { ...primaFilati[linea.idProdotto], nome: d.nome ?? '' });
        }
        const c = cambi.get(linea.idProdotto);
        const ordinati = linea.quantitaOrdinata ?? 0;
        const aChili = String(linea.unita).toUpperCase() === 'KG';
        if (!aChili && r.chili != null) throw new Error('Nel frattempo l\'ordine è cambiato: riapri «È arrivata merce».');
        const chili = aChili && r.chili != null ? r.chili : null;                // i chili arrivati (riga a chili); senza, come prima: arrivati tutti
        // il resto che rimane da arrivare: per i box è la differenza; per i chili è quello scritto sul cartello, e deve tornare coi conti
        if (chili != null && (r.resto ?? 0) > 0 && r.resto !== ordinati - chili) throw new Error('Nel frattempo l\'ordine è cambiato: riapri «È arrivata merce».');
        const resto = aChili ? (chili != null ? (r.resto ?? 0) : 0) : Math.max(0, ordinati - r.box);
        const arrivati = aChili ? chili : r.box;                                 // nella stessa unità della riga
        c.disp += r.box;
        c.ord = Math.max(0, c.ord - (resto > 0 ? arrivati : ordinati));
        // «arrivoDi»: il segno di questo arrivo sulla riga. L'annullo la ritrova da qui, non dalla posizione (che un altro annullo può spostare)
        linee[r.indice] = { ...linea, ...(resto > 0 ? { quantitaOrdinata: arrivati } : {}), ricevuto: true, boxCaricati: r.box, ...(chili != null ? { kgArrivati: chili } : {}), arrivoDi: chiave };
        if (resto > 0) resti.push({ ...linea, quantitaOrdinata: resto, ricevuto: false, restoDi: chiave });
        movimenti.push([rifMov('movimenti', chiave, `_${n}`), { ...base(), idProdotto: linea.idProdotto, nomeProdotto: c.nome, tipo: 'carico', quantita: r.box, ...(chili != null ? { kg: chili } : {}), quantitaDopo: c.disp,
          nota: nota(`arrivo ordine ${pulisci(ordine.idFornitore)}${chili != null ? `, ${chili} kg in ${r.box} box` : ''}`, frase) }]);
        fatte.push({ indice: r.indice, box: r.box, ordinati, resto, idProdotto: linea.idProdotto, nome: linea.nome ?? '', ...(chili != null ? { chili } : {}) });
      });
      for (const [id, c] of cambi) {
        const finito = c.ord === 0, nota = primaFilati[id].nota;
        // arrivato tutto: via la data e la nota di consegna («Spedizione settimana 50…»), come fa «Arrivata» nell'app
        t.update(doc(db, 'prodotti', id), { quantitaDisponibile: c.disp, quantitaOrdinata: c.ord, dataSpedizione: finito ? null : c.data, ...(finito && nota ? { notaConsegna: '' } : {}) });
        primaFilati[id].dopo = { disp: c.disp, ord: c.ord, nota: finito ? '' : nota };
      }
      e = { righe: fatte, annulla: { tipo: 'arrivo', idOrdine, chiave, righe: fatte, filati: primaFilati, movimenti: fatte.map((_, n) => `ass_${chiave}_${n}`) } };
      movimenti.forEach(([rif, dati], n) => t.set(rif, n === 0 ? { ...dati, esito: JSON.stringify(e) } : dati));   // l'esito sta sul primo movimento, che fa da segno
      t.update(ordRef, { prodotti: [...linee, ...resti] });                    // le righe del resto vanno in fondo: l'app di oggi le mostra con il loro «Arrivata»
    });
    return e;
  }

  // ── Ordine fatto da Alessandro a un fornitore: entra in «È arrivata merce»
  async function ordineFilato({ idMP, quantita, unita, data, frase }, chiave) {
    const mpRef = doc(db, 'prodotti', idMP), ordRef = doc(db, 'ordini', `ass_${chiave}`);
    let e;
    await runTransaction(db, async t => {
      if ((await t.get(ordRef)).exists()) throw new Error(GIA_FATTA);
      const s = await t.get(mpRef);
      if (!s.exists()) throw new Error('Non trovo più questo filato.');
      const m = s.data();
      const prima = { ord: m.quantitaOrdinata ?? 0, data: m.dataSpedizione ?? null };
      const dopo = { ord: prima.ord + quantita, data: data || prima.data };      // senza una data nuova resta quella che c'era
      e = { idOrdine: ordRef.id, annulla: { tipo: 'ordine', idOrdine: ordRef.id, idMP, quantita, prima, dopo } };
      t.set(ordRef, { idFornitore: m.idFornitore ?? '', dataOrdine: serverTimestamp(), stato: 'Attivo', origine: 'assistente', nota: nota('ordine dettato', frase), esito: JSON.stringify(e),
        prodotti: [{ idProdotto: idMP, codice: m.codice ?? '—', nome: m.nome ?? '', articolo: m.articolo || null, quantitaOrdinata: quantita, unita, dataSpedizione: data || null, ricevuto: false }] });
      t.update(mpRef, { quantitaOrdinata: dopo.ord, dataSpedizione: dopo.data });
    });
    return e;
  }

  // ── Annulla l'ultima operazione, con la ricetta che l'operazione ha lasciato.
  //    Ritorna { fatto: true }, oppure { daConfermare: true, dire, perDifferenza } quando dopo
  //    l'operazione ci sono stati altri movimenti registrati: in quel caso si richiama con
  //    annulla(ricetta, { perDifferenza }) dopo il Sì.
  const CAMBIATO = cosa => `Non annullo da solo: dopo la tua operazione ${cosa}. Va guardato dal Menu completo.`;
  const GIA_ANNULLATA = 'Questa operazione è già stata annullata.';
  const millis = t => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : (t ? new Date(t).getTime() : NaN));
  // «prima» nel tempo: coi secondi e i nanosecondi dell'archivio quando ci sono, altrimenti coi millisecondi
  const prima = (a, b) => {
    if (Number.isFinite(a?.seconds) && Number.isFinite(b?.seconds)) {
      if (a.seconds !== b.seconds) return a.seconds < b.seconds;
      if ((a.nanoseconds ?? 0) !== (b.nanoseconds ?? 0)) return (a.nanoseconds ?? 0) < (b.nanoseconds ?? 0);
    }
    return millis(a) < millis(b);
  };

  // Di quanto è cambiato un prodotto per i movimenti registrati DOPO il mio (esclusi i miei): null se non lo so dire
  async function cambiatoDopo(coll, idProdotto, idMovimento, miei) {
    const mio = await getDoc(doc(db, coll, idMovimento));
    if (!mio.exists()) return null;
    const da = mio.data().timestamp;
    if (isNaN(millis(da))) return null;
    let delta = 0, quanti = 0;
    for (const d of (await getDocs(query(collection(db, coll), where('idProdotto', '==', idProdotto)))).docs) {
      if (miei.includes(d.id)) continue;
      const m = d.data();
      if (isNaN(millis(m.timestamp)) || prima(m.timestamp, da)) continue;
      delta += m.tipo === 'prelievo' ? -(m.quantita ?? 0) : (m.quantita ?? 0);     // carichi e rettifiche sommano (le rettifiche hanno il loro segno)
      quanti++;
    }
    return { delta, quanti };
  }
  // «sono uscite 30 rocche», «è entrato 1 box»
  const mosse = (n, unita, verbo) => (unita === 'rocche'
    ? (n === 1 ? `è ${verbo}a 1 rocca` : `sono ${verbo}e ${n} rocche`)
    : (n === 1 ? `è ${verbo}o 1 box` : `sono ${verbo}i ${n} box`));
  // Guarda, prima di annullare, se il numero è ancora quello lasciato dalla mia operazione.
  // Ritorna null (è quello), oppure { ora, resta, dire } se la differenza è tutta in movimenti registrati; altrimenti si ferma.
  async function seCambiato({ ref, campo, coll, idProdotto, movimento, miei, dopo, mio, unita, nome }) {
    const s = await getDoc(ref);
    if (!s.exists()) return null;                                              // lo dirà la transazione
    const ora = s.data()[campo] ?? 0, di = nome ? ` di ${nome}` : '';
    if (ora === dopo) return null;
    const c = await cambiatoDopo(coll, idProdotto, movimento, miei);
    if (!c || !c.quanti || dopo + c.delta !== ora) throw new Error(CAMBIATO(unita === 'rocche' ? `le rocche${di} sono diventate ${ora}` : `i box${di} sono diventati ${ora}`));
    const resta = ora - mio;
    if (resta < 0) throw new Error(`Non posso annullare: nel frattempo ${mosse(-c.delta, unita, 'uscit')}${di}, e togliendo anche ${unita === 'rocche' ? 'le tue' : 'i tuoi'} si andrebbe sotto zero. Va guardato dal Menu completo.`);
    return { ora, resta, dire: `${mosse(Math.abs(c.delta), unita, c.delta < 0 ? 'uscit' : 'entrat')}${di}` };
  }
  const daConfermare = (cambi, cosa) => ({ daConfermare: true, perDifferenza: JSON.stringify(cambi.map(c => c.ora)),
    dire: `Dopo la tua operazione ${cambi.map(c => c.dire).join(' e ')}. ${cosa} Confermi?` });

  async function annulla(r, { perDifferenza = null } = {}) {
    const segno = async (coll, id) => { const m = await getDoc(doc(db, coll, id)); if (!m.exists() || m.data().annullato) throw new Error(GIA_ANNULLATA); };
    if (r.tipo === 'rocche' || r.tipo === 'riga_nuova') {
      const ref = doc(db, 'prodotti_finiti', r.idPF), mov = doc(db, 'movimenti_pf', r.movimento), rett = nuovoMov('movimenti_pf');
      await segno('movimenti_pf', r.movimento);
      const c = await seCambiato({ ref, campo: 'quantitaRocche', coll: 'movimenti_pf', idProdotto: r.idPF, movimento: r.movimento, miei: [r.movimento], dopo: r.dopo, mio: r.quantita, unita: 'rocche' });
      if (c && perDifferenza !== JSON.stringify([c.ora])) return daConfermare([c], `Tolgo le tue ${r.quantita} rocche: ne restano ${c.resta}.`);
      await runTransaction(db, async t => {
        const ms = await t.get(mov), s = await t.get(ref);
        if (!ms.exists() || ms.data().annullato) throw new Error(GIA_ANNULLATA);
        if (!s.exists()) throw new Error('Non trovo più questo prodotto.');
        const d = s.data(), ora = d.quantitaRocche ?? 0;
        if (ora !== (c ? c.ora : r.dopo)) throw new Error(CAMBIATO(`le rocche sono diventate ${ora}`));
        const torna = c ? c.resta : r.prima;
        if (r.tipo === 'riga_nuova' && !c) t.delete(ref); else t.update(ref, { quantitaRocche: torna });
        t.update(mov, { annullato: true });
        t.set(rett, { ...base(), idProdotto: r.idPF, nomeProdotto: nomeMovPF(d), tipo: 'rettifica', quantita: -r.quantita, quantitaDopo: torna, nota: nota('annullato il carico') });
      });
      return { fatto: true };
    }
    if (r.tipo === 'filato') {
      const ref = doc(db, 'prodotti', r.idMP), mov = doc(db, 'movimenti', r.movimento), rett = nuovoMov('movimenti');
      await segno('movimenti', r.movimento);
      const c = await seCambiato({ ref, campo: 'quantitaDisponibile', coll: 'movimenti', idProdotto: r.idMP, movimento: r.movimento, miei: [r.movimento], dopo: r.dopo, mio: r.verso * r.quantita, unita: 'box' });
      if (c && perDifferenza !== JSON.stringify([c.ora])) return daConfermare([c], `${r.verso > 0 ? `Tolgo i tuoi ${r.quantita}` : `Rimetto i tuoi ${r.quantita}`} box: ne restano ${c.resta}.`);
      await runTransaction(db, async t => {
        const ms = await t.get(mov), s = await t.get(ref);
        if (!ms.exists() || ms.data().annullato) throw new Error(GIA_ANNULLATA);
        if (!s.exists()) throw new Error('Non trovo più questo filato.');
        const d = s.data(), ora = d.quantitaDisponibile ?? 0;
        if (ora !== (c ? c.ora : r.dopo)) throw new Error(CAMBIATO(`i box sono diventati ${ora}`));
        const torna = c ? c.resta : r.prima;
        t.update(ref, { quantitaDisponibile: torna });
        t.update(mov, { annullato: true });
        t.set(rett, { ...base(), idProdotto: r.idMP, nomeProdotto: d.nome ?? '', tipo: 'rettifica', quantita: -r.verso * r.quantita, quantitaDopo: torna, nota: nota(r.verso > 0 ? 'annullato il carico' : 'annullato il prelievo') });
      });
      return { fatto: true };
    }
    if (r.tipo === 'arrivo') {
      const ordRef = doc(db, 'ordini', r.idOrdine), movs = r.movimenti.map(id => doc(db, 'movimenti', id));
      await segno('movimenti', r.movimenti[0]);
      const RESTO_ARRIVATO = 'Non annullo da solo: il resto di questo arrivo è già stato caricato. Va guardato dal Menu completo.';
      const adesso = await getDoc(ordRef);
      if (adesso.exists() && r.chiave && (adesso.data().prodotti ?? []).some(l => l.restoDi === r.chiave && l.ricevuto)) throw new Error(RESTO_ARRIVATO);
      const cambi = new Map();                                                 // filati toccati da altri movimenti dopo l'arrivo
      for (const [id, f] of Object.entries(r.filati)) {
        const c = await seCambiato({ ref: doc(db, 'prodotti', id), campo: 'quantitaDisponibile', coll: 'movimenti', idProdotto: id, movimento: r.movimenti[0], miei: r.movimenti,
          dopo: f.dopo.disp, mio: f.dopo.disp - f.disp, unita: 'box', nome: (r.righe.find(x => x.idProdotto === id) ?? {}).nome });
        if (c) cambi.set(id, c);
      }
      if (cambi.size && perDifferenza !== JSON.stringify([...cambi.values()].map(c => c.ora))) return daConfermare([...cambi.values()], 'Tolgo solo i box di questo arrivo.');
      await runTransaction(db, async t => {
        const ms = await t.get(movs[0]), os = await t.get(ordRef);
        if (!ms.exists() || ms.data().annullato) throw new Error(GIA_ANNULLATA);
        if (!os.exists()) throw new Error('Non trovo più questo ordine.');
        const letti = new Map();
        for (const id of Object.keys(r.filati)) letti.set(id, await t.get(doc(db, 'prodotti', id)));
        let linee = [...(os.data().prodotti ?? [])];
        for (const [id, f] of Object.entries(r.filati)) {
          const s = letti.get(id);
          if (!s.exists()) throw new Error('Un filato dell\'ordine non è più in magazzino.');
          const ora = s.data().quantitaDisponibile ?? 0;
          if (ora !== (cambi.has(id) ? cambi.get(id).ora : f.dopo.disp)) throw new Error(CAMBIATO(`i box di ${s.data().nome ?? 'un filato'} sono diventati ${ora}`));
        }
        if (r.chiave && linee.some(l => l.restoDi === r.chiave && l.ricevuto)) throw new Error(RESTO_ARRIVATO);
        // Ogni riga si ritrova dal segno che il suo arrivo le ha lasciato e dal filato: prima dov'era, poi cercandola (un altro
        // annullo può aver tolto una riga del resto e spostato le altre). Se non c'è più com'era, ci si ferma.
        const prese = new Set();
        const mia = (l, i, x) => !!l && !prese.has(i) && l.arrivoDi === r.chiave && l.idProdotto === x.idProdotto;
        for (const x of r.righe) {
          const i = mia(linee[x.indice], x.indice, x) ? x.indice : linee.findIndex((l, k) => mia(l, k, x));
          const { boxCaricati, kgArrivati, arrivoDi, ...linea } = linee[i] ?? {};
          if (i < 0 || !linea.ricevuto || boxCaricati !== x.box || (x.chili != null && kgArrivati !== x.chili)) throw new Error(CAMBIATO('l\'ordine è stato modificato'));
          prese.add(i);
          linee[i] = { ...linea, quantitaOrdinata: x.ordinati ?? linea.quantitaOrdinata, ricevuto: false };
        }
        linee = linee.filter(l => !(r.chiave && l.restoDi === r.chiave));       // via le righe del resto nate da questo arrivo
        for (const [id, f] of Object.entries(r.filati)) {
          const c = cambi.get(id), torna = c ? c.resta : f.disp, ordOra = letti.get(id).data().quantitaOrdinata ?? 0;
          const intatto = ordOra === f.dopo.ord;                              // i box ordinati: com'erano, o la differenza se nel frattempo è stato segnato un altro ordine
          const notaOra = letti.get(id).data().notaConsegna ?? '';
          t.update(doc(db, 'prodotti', id), { quantitaDisponibile: torna, quantitaOrdinata: intatto ? f.ord : ordOra + (f.ord - f.dopo.ord),
            dataSpedizione: intatto ? f.data : (letti.get(id).data().dataSpedizione ?? f.data),
            ...(f.nota && notaOra === (f.dopo.nota ?? notaOra) && notaOra !== f.nota ? { notaConsegna: f.nota } : {}) });   // la nota torna, se nessuno l'ha cambiata
          t.set(nuovoMov('movimenti'), { ...base(), idProdotto: id, nomeProdotto: letti.get(id).data().nome ?? '', tipo: 'rettifica', quantita: f.disp - f.dopo.disp, quantitaDopo: torna, nota: nota('annullato l\'arrivo') });
        }
        for (const m of movs) t.update(m, { annullato: true });
        t.update(ordRef, { prodotti: linee });
      });
      return { fatto: true };
    }
    if (r.tipo === 'ordine') {
      const ordRef = doc(db, 'ordini', r.idOrdine), mpRef = doc(db, 'prodotti', r.idMP);
      await runTransaction(db, async t => {
        const os = await t.get(ordRef), ms = await t.get(mpRef);
        if (!os.exists() || os.data().annullato) throw new Error(GIA_ANNULLATA);
        if ((os.data().prodotti ?? []).some(l => l.ricevuto)) throw new Error('Non posso annullare: l\'ordine è già arrivato.');
        if (ms.exists()) {
          const m = ms.data(), ordOra = m.quantitaOrdinata ?? 0, dataOra = m.dataSpedizione ?? null;
          const ordDopo = ordOra === r.dopo.ord ? r.prima.ord : Math.max(0, ordOra - r.quantita);
          t.update(mpRef, { quantitaOrdinata: ordDopo,
                            dataSpedizione: ordDopo === 0 ? null : (dataOra === r.dopo.data ? r.prima.data : dataOra) });   // senza ordini in arrivo, niente data di spedizione
        }
        // Dell'ordine resta solo un segno con la stessa chiave: così lo stesso «Sì» non lo registra una seconda volta.
        // È senza data dell'ordine e senza righe: l'app di oggi elenca gli ordini per data, quindi non lo mostra.
        t.set(ordRef, { origine: 'assistente', annullato: true, annullatoIl: serverTimestamp(), stato: 'Annullato', idFornitore: os.data().idFornitore ?? '', prodotti: [], nota: os.data().nota ?? '' });
      });
      return { fatto: true };
    }
    throw new Error('Questa operazione non si può annullare.');
  }

  // Esegue l'azione uscita dai controlli. La chiave nasce col cartello ed è obbligatoria.
  async function esegui(azione, frase, chiave) {
    chiaveBuona(chiave);
    if (!Number.isInteger(azione?.quantita ?? 1) || (azione?.quantita ?? 1) < 1) throw new Error('La quantità non è valida.');
    switch (azione.tipo) {
      case 'carico_rocche':            return caricoRocche({ ...azione, frase }, chiave);
      case 'carico_rocche_nuova_riga': return caricoRoccheNuovaRiga({ ...azione, frase }, chiave);
      case 'prelievo_filato':          return movimentoFilato({ ...azione, verso: -1, frase }, chiave);
      case 'carico_filato':            return movimentoFilato({ ...azione, verso: +1, frase }, chiave);
      case 'arrivo':                   return arrivo({ ...azione, frase }, chiave);
      case 'ordine_filato':            return ordineFilato({ ...azione, frase }, chiave);
      default: throw new Error('Operazione sconosciuta.');     // le etichette non scrivono niente: le stampa la schermata
    }
  }

  // Ritrova l'esito di un'operazione già registrata con questa chiave (lo stesso che aveva restituito esegui), oppure
  // null se non c'è o se è stata annullata. Serve quando la scrittura è andata a buon fine ma la risposta si è persa:
  // così «Annulla» resta quello dell'operazione giusta.
  async function recupera(azione, chiave) {
    chiaveBuona(chiave);
    const dove = azione?.tipo === 'ordine_filato' ? ['ordini', `ass_${chiave}`]
      : azione?.tipo === 'arrivo' ? ['movimenti', `ass_${chiave}_0`]
      : azione?.tipo === 'carico_rocche' || azione?.tipo === 'carico_rocche_nuova_riga' ? ['movimenti_pf', `ass_${chiave}`] : ['movimenti', `ass_${chiave}`];
    const s = await getDoc(doc(db, dove[0], dove[1]));
    if (!s.exists() || s.data().annullato || typeof s.data().esito !== 'string') return null;
    try { const e = JSON.parse(s.data().esito); return e && e.annulla ? e : null; } catch { return null; }
  }

  return { esegui, annulla, recupera };
}

// Una chiave nuova per ogni cartello
export function nuovaChiave() {
  const a = new Uint8Array(12);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}
