// ─── Ubicazioni: normalizzazione + ordinamento naturale ───────────
// Le ubicazioni sono "SCAFFALE-POSIZIONE" (es. AB-3, AC-12-14).
// Il confronto alfabetico metteva AB-10 prima di AB-2: qui i numeri
// vengono confrontati come numeri, e spazio / "+" / trattino sono
// equivalenti ("BC 3" ≡ "BC-3"), così il percorso in magazzino è
// AA-1, AA-2 … AA-12, AB-1, AB-2 … fino a BL.

export function normalizzaUbicazione(u) {
  const s = String(u ?? '').trim().toUpperCase();
  if (!/[A-Z0-9]/.test(s)) return '';            // vuota, "—", "-" → nessuna ubicazione
  return s
    .replace(/\s*[-+\s]\s*/g, '-')               // "BC 3", "BF -1", "BK-1+2" → BC-3, BF-1, BK-1-2
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

const collator = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });

// Ordina per ubicazione in modo naturale; senza ubicazione → in fondo.
export function confrontaUbicazioni(a, b) {
  const ua = normalizzaUbicazione(a);
  const ub = normalizzaUbicazione(b);
  if (!ua && !ub) return 0;
  if (!ua) return 1;
  if (!ub) return -1;
  return collator.compare(ua, ub);
}
