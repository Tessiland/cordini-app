// ─── Assistente · schermata ───────────────────────────────────────
// Disegna la scena che arriva dal dialogo (dialogo.js) e gli riporta
// quello che fa Alessandro: tocchi, numeri, frasi scritte o dette.
// Qui non si decide niente: nessun conto, nessuna scrittura.
// Ogni testo che viene dai dati passa da esc() prima di entrare nella pagina.

import { esc } from './testi.js';

const CHIAVE_VOCE = 'cordini-assistente-voce', CHIAVE_NOME_VOCE = 'cordini-assistente-voce-nome';
// Le voci italiane del computer, dalla più naturale alla più «robotica»: quelle «naturali» di Edge, quella di Google in
// Chrome, le versioni migliorate del sistema, poi le altre. Le voci in fondo (le vecchie voci sintetiche) restano ultime.
const GRADI_VOCE = [/natural/i, /google/i, /premium|enhanced|migliorat|siri/i, /federica|luca|paola|isabella|elsa|diego|cosimo/i, /alice/i];
const gradoVoce = v => { const i = GRADI_VOCE.findIndex(r => r.test(v.name)); return i < 0 ? GRADI_VOCE.length : i; };
export const ordinaVoci = voci => voci.filter(v => /^it([-_]|$)/i.test(v.lang ?? '')).sort((a, b) => gradoVoce(a) - gradoVoce(b) || String(a.name).localeCompare(String(b.name)));

// a voce lo scaffale si dice lettera per lettera («A B 3»), scritto resta «AB-3»
const scritto = t => String(t ?? '').replace(/\bscaffale ([A-Z]) ([A-Z]) (\d+(?: \d+)?)/g, (m, a, b, n) => `scaffale ${a}${b}-${n.replace(' ', '-')}`);

// ── Il disegno: dalla scena al codice della pagina. Solo testo: nessun accesso alla pagina (così si prova da solo).
const bottone = (b, classe = 'grande') => `<button type="button" class="${classe} ${esc(b.stile ?? '')}" data-id="${esc(b.id)}">${esc(b.testo)}${b.sotto ? `<small>${esc(b.sotto)}</small>` : ''}</button>`;
const griglia = (pulsanti, fitte) => (pulsanti.length ? `<div class="scelte${fitte ? ' fitte' : ''}">${pulsanti.map(b => bottone(b)).join('')}</div>` : '');
const tastierino = () => `<div class="tastierino">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-tasto="${n}">${n}</button>`).join('')}
    <button type="button" data-tasto="canc" aria-label="Cancella">⌫</button><button type="button" data-tasto="0">0</button><button type="button" class="ok" data-tasto="ok">OK</button></div>`;

const DISEGNI = {
  inizio: sc => `
    <div class="griglia">${sc.tasti.map(t => `<button type="button" class="tasto t-${esc(t.classe)}" data-id="${esc(t.id)}">
      <span class="ico" aria-hidden="true">${esc(t.ico)}</span><span><b>${esc(t.testo)}</b><i>${esc(t.sotto)}</i></span></button>`).join('')}</div>
    <div class="domande">Oppure chiedimi: ${sc.domande.map(q => `<button type="button" data-id="${esc(q.id)}">${esc(q.testo)}</button>`).join('')}</div>`,

  scelte: sc => {
    const sentito = sc.sentito ? `<div class="scheda"><h2>Ho sentito</h2><div class="sentito">«${esc(sc.sentito)}»</div></div>` : '';
    if (!sc.gruppi) return sentito + griglia(sc.pulsanti, sc.fitte);
    let da = 0;
    return sentito + sc.gruppi.map(g => { const suoi = sc.pulsanti.slice(da, da + g.quanti); da += g.quanti; return `<h2 class="titoletto">${esc(g.titolo)}</h2>${griglia(suoi, sc.fitte)}`; }).join('') + griglia(sc.pulsanti.slice(da), sc.fitte);
  },

  cartello: sc => {
    const c = sc.cartello, voci = [];
    voci.push(['Cosa faccio', `<span class="op ${esc(c.op)}">${esc(c.etichetta)}</span>`]);
    voci.push([esc(c.cosa), `${esc(c.nome)}${c.codice ? ` <span class="dopo">codice ${esc(c.codice)}</span>` : ''}`]);
    if (c.partita !== undefined) voci.push(['Partita', `${esc(c.partita)}${c.partitaNota ? ` <span class="dopo">${esc(c.partitaNota)}</span>` : ''}`]);
    if (c.scaffale !== undefined) voci.push(['Scaffale', `${esc(c.scaffale)}${c.scaffaleNota ? ` <span class="dopo">${esc(c.scaffaleNota)}</span>` : ''}`]);
    if (c.nota) voci.push(['Consegna', esc(c.nota.replace(/^consegna prevista: /, '')), 'piccola']);
    const quanto = c.quanti === undefined ? '' : `<div class="quanto${c.molto ? ' molto' : ''}"><b>${c.molto ? '⚠️ ' : ''}${esc(c.quanti)}</b><span>${esc(c.unita)}</span>${c.adesso === undefined ? '' : `<i>adesso ${esc(c.adesso)} → dopo ${esc(c.dopo)}</i>`}</div>`;
    const righe = !c.righe ? '' : `<ul class="righe" style="margin-top:.9rem">${c.righe.map(r => `<li class="letta">${esc(r.nome)}<span>${r.chili != null ? `${esc(r.chili)} chili in ${esc(r.box)} box${r.chili !== r.chiliOrdinati ? ` su ${esc(r.chiliOrdinati)} ordinati` : ''}`
      : `${esc(r.box)} box${r.resto > 0 ? ` su ${esc(r.ordinati)} ordinati` : ''}`}</span></li>`).join('')}</ul>
      ${c.restano?.length ? `<div class="nota-riga">Resta da arrivare: ${esc(c.restano.join(', '))}</div>` : ''}`;
    return `<div class="scheda"><h2>Ho capito così</h2>
      <div class="conferma"><dl class="capito">${voci.map(([t, d, cl]) => `<dt>${t}</dt><dd${cl ? ` class="${cl}"` : ''}>${d}</dd>`).join('')}</dl>${quanto}</div>
      ${righe}${griglia(sc.pulsanti)}</div>`;
  },

  // sotto il numero, se c'è, il pulsante della risposta più comune («Tutti e 100»)
  numero: sc => `<div class="scheda due-colonne"><div><h2>${esc(sc.titolo)}</h2><div class="numero" id="num">&nbsp;</div>${griglia(sc.pulsanti ?? [])}</div>${tastierino()}</div>`,
  partita: () => `<div class="scheda due-colonne"><div><h2>Numero della partita</h2><div class="numero" id="num">&nbsp;</div></div>${tastierino()}</div>`,

  scaffale: () => `<div class="scheda due-colonne"><div>
      <h2>Scaffale</h2><div class="numero" id="num">&nbsp;</div>
      <p class="passo">Prima lettera</p><div class="lettere" id="lettere1"></div>
      <p class="passo">Seconda lettera</p><div class="lettere" id="lettere2"></div>
    </div><div><p class="passo" style="margin-top:0">Numero</p>${tastierino()}</div></div>`,

  arrivo: sc => `<div class="scheda"><h2>${esc(sc.titolo)}</h2>
    <ul class="righe">${sc.righe.map(r => `<li class="${r.stato === 'arr' ? 'arr' : 'man'}">${esc(r.nome)}<span>${esc(r.quanto)}</span>
      ${r.meno ? `<button type="button" class="meno" data-id="${esc(r.meno.id)}">${esc(r.meno.testo)}</button>` : ''}
      <button type="button" class="stato" data-id="${esc(r.tocca.id)}">${esc(r.tocca.testo)}</button></li>`).join('')}</ul>
    ${griglia(sc.pulsanti)}</div>`,

  elenco: sc => `${sc.elenco.length ? `<ul class="elenco">${sc.elenco.map(x => `<li class="${esc(x.tono ?? 'grigio')}"><div><b>${esc(x.titolo)}</b><i>${esc(x.dettaglio)}</i></div>
      <div class="n">${esc(x.numero)}<small>${esc(x.unita)}</small></div></li>`).join('')}</ul>` : ''}${griglia(sc.pulsanti)}`,

  // gli esempi della guida si leggono soltanto: toccarli non manda nessun comando
  guida: sc => `<div class="guida">${sc.voci.map(v => `<article><h3>${esc(v.ico)} ${esc(v.titolo)}</h3><p>${esc(v.testo)}</p>
      ${v.esempi?.length ? `<div class="esempi">${v.esempi.map(e => `<span class="esempio">«${esc(e)}»</span>`).join('')}</div>` : ''}</article>`).join('')}</div>${griglia(sc.pulsanti)}`,
};
export const htmlScena = sc => (DISEGNI[sc?.tipo] ?? (() => ''))(sc);
export const htmlFumetto = sc => `<div>${esc(scritto(sc.dire))}${sc.sotto ? `<small>${esc(sc.sotto)}</small>` : ''}</div>`;
// in basso: l'ultima cosa fatta; se c'è un'operazione di cui non si sa ancora l'esito, viene detta prima
export const htmlUltima = (u, dubbio = null) => (dubbio ? `<span class="in-dubbio">⚠️ Non so ancora se è stata registrata: <b>${esc(dubbio.testo)}</b> · ore ${esc(dubbio.ora)}</span> ` : '')
  + (u ? `Ultima cosa fatta: <b>${esc(u.testo)}</b> · ore ${esc(u.ora)} <button type="button" id="annulla">Annulla</button>` : dubbio ? '' : 'Oggi non hai ancora registrato niente da qui.');

export const PAUSA_TOCCHI = 500;                   // millisecondi
export const ATTESA_VISIBILE = 900;                // dopo quanto, se non è ancora arrivata la risposta, compare «Un momento…»
export function creaSchermata({ dialogo, adesso = () => Date.now(), attesaVisibile = ATTESA_VISIBILE }) {
  const $ = id => document.getElementById(id);
  const pagina = $('pagina'), scenaEl = $('scena'), fumetto = $('fumetto'), campo = $('testo'), mic = $('mic');
  let scena = null, occupato = false;
  // Dopo un cambio di scena i pulsanti aspettano un momento: il secondo colpo di un doppio tocco non deve cadere sul pulsante
  // comparso nello stesso posto («Sì, sono sicuro» → «SÌ, CONFERMO»).
  let fermiFino = 0;
  let tasti = '';                                  // le cifre battute sul tastierino
  let posto = { l1: '', l2: '', n: '' };           // lo scaffale che si sta componendo
  let voce = true;
  try { voce = localStorage.getItem(CHIAVE_VOCE) !== '0'; } catch { /* senza memoria del browser: voce accesa */ }

  // ── Voce che legge
  function parla(testo) {
    if (!voce || !('speechSynthesis' in window) || !testo) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(testo); u.lang = 'it-IT'; u.rate = 0.95;
      if (vocePreferita) u.voice = vocePreferita;
      speechSynthesis.speak(u);
    } catch { /* il browser non parla: resta lo scritto */ }
  }
  const zitto = () => { try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch { /* niente */ } };
  // (sul telefono resta la scritta corta: se è accesa o spenta lo dice il disegno)
  function scriviVoce() { $('voce-btn').innerHTML = `${voce ? '🔊' : '🔇'}<span class="lungo"> Voce ${voce ? 'accesa' : 'spenta'}</span><span class="corto"> Voce</span>`; }
  // quale voce: la più naturale tra quelle italiane che questo computer ha; «Cambia voce» fa sentire le altre e la scelta resta
  let vociItaliane = [], vocePreferita = null;
  function caricaVoci() {
    if (!('speechSynthesis' in window)) return;
    vociItaliane = ordinaVoci(speechSynthesis.getVoices());
    let nome = null;
    try { nome = localStorage.getItem(CHIAVE_NOME_VOCE); } catch { /* senza memoria: la migliore */ }
    vocePreferita = vociItaliane.find(v => v.name === nome) ?? vociItaliane[0] ?? null;
    $('cambia-voce-btn').hidden = vociItaliane.length < 2;
  }
  function cambiaVoce() {
    if (vociItaliane.length < 2) return;
    const i = (vociItaliane.indexOf(vocePreferita) + 1) % vociItaliane.length;
    vocePreferita = vociItaliane[i];
    try { localStorage.setItem(CHIAVE_NOME_VOCE, vocePreferita.name); } catch { /* vale fino alla chiusura */ }
    if (!voce) { voce = true; try { localStorage.setItem(CHIAVE_VOCE, '1'); } catch { /* idem */ } scriviVoce(); }
    // una frase di prova che non parla di operazioni, e senza toccare quello che c'è scritto sullo schermo (può esserci un cartello aperto)
    $('cambia-voce-btn').innerHTML = `🗣️<span class="lungo"> Voce ${i + 1} di ${vociItaliane.length}</span><span class="corto"> ${i + 1}/${vociItaliane.length}</span>`;
    $('cambia-voce-btn').title = vocePreferita.name;
    parla('Buongiorno, questa è la mia voce.');
  }

  // ── Tastierino e scelta dello scaffale: stato solo della pagina, al dialogo arriva il risultato
  const LETTERE2 = { A: 'ABCDEFG', B: 'ABCDEFGHIJKL' };
  function scriviNumero() {
    const n = $('num'); if (!n) return;
    if (scena?.tipo === 'scaffale') {
      n.textContent = posto.l1 || posto.l2 || posto.n ? `${posto.l1 || '·'}${posto.l2 || '·'}-${posto.n || '··'}` : ' ';
      $('lettere1').innerHTML = ['A', 'B'].map(l => `<button type="button" data-lettera1="${l}" class="${posto.l1 === l ? 'scelta' : ''}">${l}</button>`).join('');
      $('lettere2').innerHTML = [...(LETTERE2[posto.l1] ?? LETTERE2.B)].map(l => `<button type="button" data-lettera2="${l}" class="${posto.l2 === l ? 'scelta' : ''}"${posto.l1 ? '' : ' disabled'}>${l}</button>`).join('');
    } else n.textContent = tasti || ' ';
  }
  function tasto(t) {
    const tipo = scena?.tipo;
    if (tipo === 'scaffale') {
      if (t === 'canc') posto.n = posto.n.slice(0, -1);
      else if (t === 'ok') { if (posto.l1 && posto.l2 && Number(posto.n) > 0) return fai(() => dialogo.scaffale(`${posto.l1}${posto.l2}-${Number(posto.n)}`)); }
      else if (posto.n.length < 2 && !(posto.n === '' && t === '0')) posto.n += t;
      return scriviNumero();
    }
    const massimo = tipo === 'partita' ? 10 : 4;
    if (t === 'canc') tasti = tasti.slice(0, -1);
    else if (t === 'ok') { if (tipo === 'partita' ? tasti !== '' : Number(tasti) > 0) return fai(() => (tipo === 'partita' ? dialogo.partita(tasti) : dialogo.numero(Number(tasti)))); }
    else if (tasti.length < massimo && !(tipo === 'numero' && tasti === '' && t === '0')) tasti += t;
    scriviNumero();
  }

  // ── Mostrare una scena
  function mostra(sc) {
    if (!sc) return;
    // (una RISPOSTA si dice ogni volta che è una scena nuova, anche identica a quella di prima: lui ha rifatto la domanda perché non
    //  ha sentito. La stessa scena mostrata di nuovo, invece, non si ridice.)
    const cambiata = !scena || scena.dire !== sc.dire || scena.tipo !== sc.tipo || (sc.tipo === 'elenco' && sc !== scena);
    scena = sc; tasti = ''; posto = { l1: '', l2: '', n: '' };
    if (cambiata) fermiFino = adesso() + PAUSA_TOCCHI;
    $('bot').classList.toggle('errore', sc.tono === 'errore');
    $('avatar').textContent = sc.tono === 'errore' ? '⚠️' : '🤖';
    fumetto.innerHTML = htmlFumetto(sc);
    $('home-btn').hidden = !sc.indietro;
    scenaEl.innerHTML = htmlScena(sc);
    if (pagina.dataset) pagina.dataset.tipo = sc.tipo ?? '';     // lo stile del telefono compatta il cartello: il Sì e il No devono stare nello schermo
    scriviNumero();
    $('ultima').innerHTML = htmlUltima(sc.ultima, sc.dubbio);
    window.scrollTo(0, 0);
    if (cambiata) parla(sc.dire);
  }
  // una frase detta dalla pagina (microfono che non va), senza cambiare scena
  function avvisa(dire, sotto) {
    fumetto.innerHTML = htmlFumetto({ dire, sotto });
    parla(dire);
  }
  // chiede qualcosa al dialogo e mostra la scena che torna; intanto i pulsanti non rispondono
  async function fai(chiamata) {
    if (occupato) return;
    occupato = true; pagina.classList.add('occupato');
    // se la risposta tarda (l'archivio lento, l'assistente che ci pensa) lo si vede: lo schermo fermo sembra rotto
    const lento = setTimeout(() => { fumetto.innerHTML = htmlFumetto({ dire: 'Un momento…', sotto: 'Ci sto pensando.' }); }, attesaVisibile);
    try { mostra(await chiamata()); }
    catch { avvisa('Qualcosa non ha funzionato.', 'Non ho registrato niente. Riprova, oppure torna all\'inizio.'); }
    finally { clearTimeout(lento); occupato = false; pagina.classList.remove('occupato'); }
  }
  const invia = frase => {
    const t = String(frase ?? '').trim();
    if (!t) return;
    if (occupato) { campo.value = t; return; }      // sta ancora registrando: la frase resta scritta nella riga, non si perde
    campo.value = '';
    fai(() => dialogo.frase(t));
  };

  // ── Tocchi
  pagina.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    // (la pausa non vale per i tocchi sulle righe di un arrivo: ogni tocco cambia la frase in alto ma le righe restano al loro posto,
    // e il tocco sulla riga dopo, fatto subito, non deve perdersi. Vale invece per i pulsanti sotto, che cambiano posto.)
    const suUnaRiga = b.classList?.contains?.('stato') === true;
    if (b.dataset.id !== undefined) return !suUnaRiga && adesso() < fermiFino ? undefined : fai(() => dialogo.tocca(Number(b.dataset.id)));
    if (b.dataset.tasto !== undefined) return tasto(b.dataset.tasto);
    if (b.dataset.lettera1) { posto.l1 = b.dataset.lettera1; if (!LETTERE2[posto.l1].includes(posto.l2)) posto.l2 = ''; return scriviNumero(); }
    if (b.dataset.lettera2) { posto.l2 = b.dataset.lettera2; return scriviNumero(); }
    if (b.id === 'annulla') return fai(() => dialogo.annullaUltima());
    if (b.id === 'home-btn') return fai(async () => dialogo.inizio());
    if (b.id === 'aiuto-btn') return fai(() => dialogo.aiuto());
    if (b.id === 'cambia-voce-btn') return cambiaVoce();
    if (b.id === 'voce-btn') { voce = !voce; try { localStorage.setItem(CHIAVE_VOCE, voce ? '1' : '0'); } catch { /* vale fino alla chiusura */ } scriviVoce(); if (!voce) zitto(); }
  });
  $('form').addEventListener('submit', e => { e.preventDefault(); scartaAscolto(); invia(campo.value); });

  // ── Microfono: un tocco e si parla (si ferma da solo); tenendolo premuto si ferma al rilascio
  const Riconosci = window.SpeechRecognition || window.webkitSpeechRecognition;
  let ascolto = null, premutoDa = 0;
  // Se manda la riga da sé («Invia») mentre il microfono ascolta ancora, quell'ascolto non deve rimandare la stessa frase quando si
  // ferma: un «sì» partito due volte salterebbe la seconda conferma.
  let scartaAscolto = () => {};
  function ascolta() {
    if (!Riconosci) return avvisa('In questo programma il microfono non c\'è.', 'Usa Chrome, oppure scrivi la frase qui sotto.');
    if (ascolto || occupato) return;
    try {
      zitto();
      let testo = '', scartato = false;
      const questo = ascolto = new Riconosci(); ascolto.lang = 'it-IT'; ascolto.interimResults = true; ascolto.continuous = false;
      scartaAscolto = () => { scartato = true; scartaAscolto = () => {}; try { questo.stop(); } catch { /* già fermo */ } };
      ascolto.onresult = ev => { if (scartato) return; testo = Array.from(ev.results).map(x => x[0].transcript).join(' '); campo.value = testo; };
      ascolto.onerror = ev => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') avvisa('Non ho il permesso di usare il microfono.', 'Si dà dal lucchetto accanto all\'indirizzo della pagina. Intanto puoi scrivere qui sotto.');
        else if (ev.error === 'audio-capture') avvisa('Non trovo il microfono.', 'Controlla che sia collegato. Intanto puoi scrivere qui sotto.');
        else if (ev.error !== 'no-speech' && ev.error !== 'aborted') avvisa('Non riesco a sentirti.', 'Riprova, oppure scrivi la frase qui sotto.');
      };
      ascolto.onend = () => { mic.classList.remove('ascolto'); if (ascolto === questo) ascolto = null; if (!scartato) { scartaAscolto = () => {}; invia(testo); } };
      ascolto.start(); mic.classList.add('ascolto');
    } catch { ascolto = null; mic.classList.remove('ascolto'); }
  }
  const smetti = () => { try { ascolto?.stop(); } catch { /* già fermo */ } };
  mic.addEventListener('pointerdown', e => { e.preventDefault(); if (ascolto) return smetti(); premutoDa = Date.now(); ascolta(); });
  ['pointerup', 'pointercancel'].forEach(t => mic.addEventListener(t, () => { if (ascolto && Date.now() - premutoDa > 700) smetti(); }));

  $('data').textContent = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  // sul telefono la riga è stretta: un invito corto, che ci stia tutto
  if (window.matchMedia?.('(max-width:560px)').matches) campo.placeholder = 'Scrivi, o tocca il microfono';
  scriviVoce();
  caricaVoci();
  if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', caricaVoci);     // le voci arrivano un attimo dopo l'apertura
  return { mostra, avvisa, invia };
}
