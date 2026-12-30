// Legge da Notion movimenti FedeVault, Magazzino, Piano Vinted, Prodotti digitali e Contenuti
// e scrive fedevault.json per i widget della pagina FedeVault.
// Se un database non è leggibile (integrazione senza accesso), tiene i dati vecchi di quella parte.
import { writeFileSync, readFileSync } from 'node:fs';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error('Manca NOTION_TOKEN'); process.exit(1); }
const MOVIMENTI = '42ae3aad-a8e0-81f9-a56c-000b8e4c556e';
const MAGAZZINO = '42ae3aad-a8e0-810e-a3a7-000b7c0b621f';
const PIANO = '436e3aad-a8e0-81b7-9d3e-000b7ce0e191';
const PRODOTTI = '436e3aad-a8e0-8156-bc91-000b8c7e2f30';
const CONTENUTI = '436e3aad-a8e0-81af-b076-000b1c901df7';
const PIATTAFORME = '438e3aad-a8e0-8180-9be6-000b79ac3f10';
const COLLAB = '438e3aad-a8e0-8121-82f3-000b0912c424';
const PORTAFOGLIO_FV = '42ce3aada8e08185a944eff85a93e0e3';
const TZ = 'Europe/Rome';
const H = { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' };

async function query(ds, body = {}) {
  let out = [], cursor;
  do {
    const r = await fetch(`https://api.notion.com/v1/data_sources/${ds}/query`, { method: 'POST', headers: H, body: JSON.stringify({ ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }) });
    if (!r.ok) throw new Error(`${ds}: ${r.status} ${(await r.text()).slice(0, 120)}`);
    const j = await r.json(); out = out.concat(j.results); cursor = j.has_more ? j.next_cursor : null;
  } while (cursor);
  return out;
}
const testo = (p) => (p?.title || p?.rich_text || []).map((t) => t.plain_text).join('');
const sel = (p) => p?.select?.name || p?.status?.name || '';
const multi = (p) => (p?.multi_select || []).map((o) => o.name);
const num = (p) => p?.number ?? null;
const data = (p) => p?.date?.start || null;
const pulito = (id) => id.replace(/-/g, '');
const rel = (p) => (p?.relation || []).map((r) => pulito(r.id));
let MOV = [];
const giorno = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const r2 = (n) => Math.round(n * 100) / 100;

let vecchio = {};
try { vecchio = JSON.parse(readFileSync('fedevault.json', 'utf8')); } catch {}
const D = { ...vecchio };
const LINEE = { 'Reselling Vinted': '#9b6cf0', 'Template Notion': '#ef7fb0', 'Servizi digitali': '#f2b632' };
D.linee = LINEE;
D.link_entrata = D.link_uscita = 'https://www.notion.so/42ae3aada8e08117b979d8abac8f230e';

// ---------- Movimenti del portafoglio FedeVault ----------
try {
  // FedeVault = portafoglio FedeVault, oppure categoria Vinted / Costi e spedizioni / Commissioni, oppure Conto Vinted
  // (così contano anche i movimenti creati dai comandi dell'iPhone, che non compilano portafoglio e linea). Giroconti esclusi.
  const CAT_FV = ['42ce3aad-a8e0-811c-9cfc-f14afe1f1efd', '42ce3aad-a8e0-8181-88db-f7bbccd1056e', '42ce3aad-a8e0-8180-94e8-e6251b6a65de'];
  const GIRO = '42ce3aada8e081d19c47c7d4e4b2465b';
  const mov = (await query(MOVIMENTI, { filter: { or: [{ property: 'Portafoglio', relation: { contains: PORTAFOGLIO_FV } },
      ...CAT_FV.map((c) => ({ property: 'Categoria', relation: { contains: c } })), { property: 'Conto', relation: { contains: '42fe3aada8e08114b6abc5297dd0d768' } }] } }))
    .filter((p) => !rel(p.properties['Categoria']).includes(GIRO))
    .map((p) => ({ d: data(p.properties['Data']), t: sel(p.properties['Tipo']), n: testo(p.properties['Descrizione']),
      v: num(p.properties['Importo']) || 0, l: sel(p.properties['Linea']) || 'Reselling Vinted', s: sel(p.properties['Stato']),
      pr: rel(p.properties['Prodotto digitale'])[0] || null, pf: rel(p.properties['Piattaforma vendita'])[0] || null }))
    .filter((m) => m.d && ['Entrata', 'Uscita'].includes(m.t) && m.s !== 'Annullato' && m.s !== 'Previsto');
  MOV = mov;
  const oggi = giorno(new Date());
  const mesi = [];
  const [ay, am] = oggi.slice(0, 7).split('-').map(Number);
  for (let k = 5; k >= 0; k--) { const d = new Date(Date.UTC(ay, am - 1 - k, 15)); mesi.push({ m: d.toISOString().slice(0, 7), e: {}, u: {} }); }
  const tutti = {};
  for (const m of mov) {
    const key = m.d.slice(0, 7);
    const tgt = tutti[key] || (tutti[key] = { m: key, e: {}, u: {} });
    const lato = m.t === 'Entrata' ? 'e' : 'u';
    tgt[lato][m.l] = r2((tgt[lato][m.l] || 0) + m.v);
  }
  D.mesi = Object.values({ ...Object.fromEntries(mesi.map((x) => [x.m, x])), ...tutti }).sort((a, b) => a.m.localeCompare(b.m)).filter((x) => x.m <= oggi.slice(0, 7));
  const vin = mov.filter((m) => m.l === 'Reselling Vinted').sort((a, b) => b.d.localeCompare(a.d));
  D.ultimi = mov.sort((a, b) => b.d.localeCompare(a.d)).slice(0, 8).map(({ d, t, n, v, l }) => ({ d, t, n, v, l }));
  D.vinted = { ...(D.vinted || {}),
    entrate: vin.filter((m) => m.t === 'Entrata').slice(0, 8).map(({ d, n, v }) => ({ d, n, v, c: 'Vendita' })),
    uscite: vin.filter((m) => m.t === 'Uscita').slice(0, 8).map(({ d, n, v }) => ({ d, n, v, c: 'Spesa' })) };
  const vc = vin.filter((m) => m.s !== 'In arrivo');
  const CATS = [['Spedizioni e materiali', /spediz|bust|etichett|imball|top ?loader|sleeve|scatol|nastro|stamp/i], ['Promozione', /boost|vetrina|ripubbl|promo/i], ['Acquisti merce', /carte|etb|lotto|pok|acquist|libr|merce/i]];
  const spese = {};
  for (const m of vc.filter((m) => m.t === 'Uscita' && m.s !== 'Storico')) { const c = (CATS.find(([, r]) => r.test(m.n)) || ['Altro'])[0]; spese[c] = r2((spese[c] || 0) + m.v); }
  const cm = {};
  for (const m of vc) { const k = m.d.slice(0, 7); const x = cm[k] || (cm[k] = { m: k, e: 0, u: 0, n: 0 }); if (m.t === 'Entrata') { x.e = r2(x.e + m.v); if (m.s !== 'Storico') x.n++; } else x.u = r2(x.u + m.v); }
  const ultE = vc.filter((m) => m.t === 'Entrata' && m.s !== 'Storico')[0];
  D.vinted = { ...(D.vinted || {}), conti: { e: r2(vc.filter((m) => m.t === 'Entrata').reduce((s, m) => s + m.v, 0)), u: r2(vc.filter((m) => m.t === 'Uscita').reduce((s, m) => s + m.v, 0)),
    mesi: Object.values(cm).sort((a, b) => a.m.localeCompare(b.m)), spese, ultima: ultE ? { d: ultE.d, n: ultE.n, v: ultE.v } : null } };
  const tp = mov.filter((m) => m.l === 'Template Notion');
  D.template = { ...(D.template || {}),
    entrate: r2(tp.filter((m) => m.t === 'Entrata').reduce((s, m) => s + m.v, 0)),
    costi: r2(tp.filter((m) => m.t === 'Uscita').reduce((s, m) => s + m.v, 0)) };
  console.log(`Movimenti FedeVault: ${mov.length}`);
} catch (e) { console.log('Movimenti non leggibili:', e.message); }

// ---------- Saldo del conto Vinted (pagina Finanze → Conti) ----------
try {
  const r = await fetch('https://api.notion.com/v1/pages/42fe3aada8e08114b6abc5297dd0d768', { headers: H });
  if (!r.ok) throw new Error(r.status);
  const q = (await r.json()).properties, f = (x) => x?.formula?.number ?? x?.rollup?.number ?? x?.number ?? null;
  D.vinted = { ...(D.vinted || {}), conto: { saldo: f(q['Saldo']), previsto: f(q['Saldo previsto']), mese_e: f(q['Entrate del mese']), mese_u: f(q['Uscite del mese']) } };
  console.log('Conto Vinted: saldo', D.vinted.conto.saldo);
} catch (e) { console.log('Conto Vinted non leggibile:', e.message); }

// ---------- Magazzino (articoli Vinted) ----------
try {
  const art = (await query(MAGAZZINO, { filter: { property: 'Piattaforma', select: { equals: 'Vinted' } } }))
    .map((p) => { const q = p.properties; const s = sel(q['Stato']);
      return { id: pulito(p.id), n: testo(q['Nome']), c: sel(q['Categoria']) || 'Altro',
        p: num(q['Prezzo']) || 0, s: s === 'Venduta' ? 'Venduto' : s === 'In vendita' ? 'Pubblicato' : 'Da pubblicare',
        v: num(q['Venduto a']), d: data(q['Vendita']), mn: num(q['Stima min']), mx: num(q['Stima max']),
        vis: num(q['Visualizzazioni']), pref: num(q['Preferiti']),
        dup: (q['Articoli nel lotto']?.relation || []).length > 0 && sel(q['Tipo']) === 'Lotto' };
    }).filter((a) => a.n && !/^Proforma/i.test(a.n));
  D.vinted = { ...(D.vinted || {}), articoli: art };
  console.log(`Articoli Vinted: ${art.length}`);
} catch (e) { console.log('Magazzino non leggibile:', e.message); }

// ---------- Piano Vinted ----------
try {
  const piano = (await query(PIANO, { sorts: [{ property: 'Quando', direction: 'ascending' }] }))
    .map((p) => { const q = p.properties; const w = data(q['Quando']) || '';
      const loc = w.length > 10 ? new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(new Date(w)) : w;
      return { d: loc.slice(0, 10), h: w.length > 10 ? loc.slice(11, 16) : '', a: sel(q['Tipo']), x: testo(q['Azione']), n: testo(q['Dettagli']), f: !!q['Fatto']?.checkbox, id: pulito(p.id) };
    }).filter((p) => p.d);
  D.vinted = { ...(D.vinted || {}), piano };
  console.log(`Piano Vinted: ${piano.length} azioni`);
} catch (e) { console.log('Piano Vinted non leggibile:', e.message); }
D.vinted = { ...(D.vinted || {}),
  regole: ['Ripubblica solo articoli con 0 preferiti, al massimo una volta a settimana', 'Un ribasso avvisa chi ha l\'articolo nei preferiti', 'Offerte solo ai nuovi preferiti', 'Picchi: 12:30, 18:30 e 21:00'],
  link_piano: 'https://www.notion.so/436e3aada8e081fdb4ffed09c520221f',
  link_proforma: 'https://www.notion.so/436e3aada8e0812fb974c1243edcf8c8',
  link_articoli: 'https://www.notion.so/42ae3aada8e0816980f5fc274cbf54bb' };

// ---------- Prodotti digitali ----------
try {
  const pr = (await query(PRODOTTI)).map((p) => { const q = p.properties;
    return { n: testo(q['Nome']), s: sel(q['Stato']) || 'Idea', fase: testo(q['Fase']), p: num(q['Prezzo']), pf: multi(q['Piattaforme']), d: data(q['Uscita']), v: num(q['Vendite']) || 0, link: q['Link']?.url || null };
  }).filter((p) => p.n && p.s !== 'Ritirato');
  D.template = { ...(D.template || {}),
    prodotti: pr.filter((p) => p.s === 'In vendita'),
    pipeline: pr.filter((p) => p.s !== 'In vendita').sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999')) };
  console.log(`Prodotti digitali: ${pr.length}`);
} catch (e) { console.log('Prodotti digitali non leggibili:', e.message); }

// ---------- Contenuti ----------
try {
  const ct = (await query(CONTENUTI)).map((p) => { const q = p.properties;
    return { d: (data(q['Data']) || '').slice(0, 10), c: sel(q['Canale']) || 'Altro', t: testo(q['Titolo']), s: sel(q['Stato']) || 'Da fare' };
  }).filter((c) => c.d && c.t && c.d >= giorno(new Date(Date.now() - 7 * 864e5)));
  D.template = { ...(D.template || {}), contenuti: ct };
} catch (e) { console.log('Contenuti non leggibili:', e.message); }

D.template = { ...(D.template || {}),
  piattaforme: [
    { n: 'Notion Marketplace', ic: 'brand-notion', nota: 'Vetrina ufficiale di Notion: chi cerca template parte da qui' },
    { n: 'Gumroad', ic: 'shopping-bag', nota: 'Il più usato dai creator di template' },
    { n: 'Etsy', ic: 'building-store', nota: 'Pubblico ampio, forte su planner e stampabili' },
    { n: 'Lemon Squeezy', ic: 'lemon-2', nota: "Suggerita: gestisce l'IVA europea al posto tuo" },
    { n: 'Payhip', ic: 'credit-card', nota: 'Suggerita: piano gratuito, adatta ai primi prodotti' }],
  link_prodotti: 'https://www.notion.so/436e3aada8e081c49da0e4c23d983025',
  link_contenuti: 'https://www.notion.so/436e3aada8e08100883ae10d5be0af0e' };


// ---------- Notion Template HQ ----------
async function figli(id) {
  const r = await fetch(`https://api.notion.com/v1/blocks/${id}/children?page_size=100`, { headers: H });
  if (!r.ok) return [];
  return (await r.json()).results || [];
}
const FASI = ['Idea', 'Progettazione', 'Costruzione', 'Test', 'Pagina di vendita', 'Pubblicato'];
try {
  const HQ = {};
  const oggi = giorno(new Date()), mese = oggi.slice(0, 7);
  const pfRows = await query(PIATTAFORME);
  HQ.piattaforme = pfRows.map((p) => { const q = p.properties; const id = pulito(p.id);
    const v = MOV.filter((m) => m.pf === id && m.l === 'Template Notion' && m.t === 'Entrata');
    const lordo = r2(v.reduce((s, m) => s + m.v, 0)), c = num(q['Commissione']), f = num(q['Costo fisso']);
    return { id, n: testo(q['Nome']), link: q['Link']?.url || null, comm: c, fisso: f, nota: testo(q['Note']), vendite: v.length, lordo,
      netto: c == null && f == null ? null : r2(lordo - lordo * (c || 0) - v.length * (f || 0)), prodotti: rel(q['Negozi'] || q['Prodotti']).length };
  }).filter((x) => x.n);
  const nomePf = Object.fromEntries(HQ.piattaforme.map((x) => [x.id, x.n]));
  const prRows = (await query(PRODOTTI)).filter((p) => sel(p.properties['Stato']) !== 'Ritirato');
  HQ.prodotti = [];
  for (const p of prRows) { const q = p.properties; const id = pulito(p.id);
    const bl = await figli(p.id); let h = null; const passi = [];
    for (const b of bl) {
      if (/^heading_/.test(b.type)) h = (b[b.type].rich_text || []).map((t) => t.plain_text).join('').trim();
      if (b.type === 'to_do') passi.push({ f: h, t: (b.to_do.rich_text || []).map((t) => t.plain_text).join(''), ok: !!b.to_do.checked });
    }
    const fase = sel(q['Fase']) || 'Idea';
    const cov = (q['Copertina']?.files || [])[0]; const vend = MOV.filter((m) => m.pr === id && m.l === 'Template Notion' && m.t === 'Entrata');
    HQ.prodotti.push({ id, n: testo(q['Nome']), stato: sel(q['Stato']) || 'Idea', fase, fi: Math.max(0, FASI.indexOf(fase)), ob: testo(q['Obiettivo']),
      p: num(q['Prezzo']), d: data(q['Uscita']), inizio: data(q['Inizio']), cover: cov ? (cov.file?.url || cov.external?.url) : null,
      pf: [...new Set([...multi(q['Piattaforme']), ...rel(q['Negozi']).map((x) => nomePf[x]).filter(Boolean)])],
      voto: num(q['Voto medio']), rec: num(q['Recensioni']), ultima: testo(q['Ultima recensione']),
      passi: passi.length, fatti: passi.filter((x) => x.ok).length,
      prossimi: passi.filter((x) => !x.ok).slice(0, 4).map((x) => ({ f: x.f, t: x.t })),
      vendite: vend.length, ricavi: r2(vend.reduce((s, m) => s + m.v, 0)) });
  }
  const tv = MOV.filter((m) => m.l === 'Template Notion' && m.t === 'Entrata').sort((a, b) => b.d.localeCompare(a.d));
  const nomePr = Object.fromEntries(HQ.prodotti.map((x) => [x.id, x.n]));
  HQ.vendite = tv.slice(0, 10).map((m) => ({ d: m.d, v: m.v, n: nomePr[m.pr] || m.n, pf: nomePf[m.pf] || '' }));
  const delMese = MOV.filter((m) => m.d.slice(0, 7) === mese);
  const somma = (arr) => r2(arr.reduce((s, m) => s + m.v, 0));
  HQ.obiettivo = { target: 1000, mese,
    vinted: r2(somma(delMese.filter((m) => m.l === 'Reselling Vinted' && m.t === 'Entrata')) - somma(delMese.filter((m) => m.l === 'Reselling Vinted' && m.t === 'Uscita'))),
    template: r2(somma(delMese.filter((m) => m.l === 'Template Notion' && m.t === 'Entrata')) - somma(delMese.filter((m) => m.l === 'Template Notion' && m.t === 'Uscita'))),
    giorni: new Date(Date.UTC(+mese.slice(0, 4), +mese.slice(5, 7), 0)).getUTCDate() - +oggi.slice(8, 10) };
  const ct = (await query(CONTENUTI)).map((p) => { const q = p.properties;
    return { d: (data(q['Data']) || '').slice(0, 10), c: sel(q['Canale']) || 'Altro', t: testo(q['Titolo']), s: sel(q['Stato']) || 'Da fare',
      vis: num(q['Visualizzazioni']) || 0, clic: num(q['Clic']) || 0, ven: num(q['Vendite generate']) || 0, url: 'https://www.notion.so/' + pulito(p.id) };
  }).filter((c) => c.t);
  const da30 = giorno(new Date(Date.now() - 30 * 864e5));
  const ult = ct.filter((c) => c.d && c.d >= da30 && c.d <= oggi && c.s === 'Pubblicato');
  HQ.imbuto = { contenuti: ult.length, vis: ult.reduce((s, c) => s + c.vis, 0), clic: ult.reduce((s, c) => s + c.clic, 0),
    vendite: tv.filter((m) => m.d >= da30).length };
  HQ.top = ct.filter((c) => c.vis || c.clic || c.ven).sort((a, b) => b.ven - a.ven || b.clic - a.clic).slice(0, 4);
  HQ.settimana = ct.filter((c) => c.d && c.d >= oggi && c.d <= giorno(new Date(Date.now() + 6 * 864e5)));
  HQ.collab = (await query(COLLAB)).map((p) => { const q = p.properties;
    return { n: testo(q['Nome']), s: sel(q['Stato']) || 'Da contattare', tipo: sel(q['Tipo']), cod: testo(q['Codice sconto']), ven: num(q['Vendite generate']) };
  }).filter((x) => x.n);
  HQ.link = { prodotti: 'https://www.notion.so/436e3aada8e081c49da0e4c23d983025', contenuti: 'https://www.notion.so/436e3aada8e08100883ae10d5be0af0e',
    piattaforme: 'https://www.notion.so/438e3aada8e0811e9d9ad1adeb619719', collab: 'https://www.notion.so/438e3aada8e081f9b683d805c4108865',
    movimenti: 'https://www.notion.so/42ae3aada8e08117b979d8abac8f230e' };
  D.hq = HQ;
  console.log(`Template HQ: ${HQ.prodotti.length} prodotti, ${HQ.piattaforme.length} piattaforme, ${ct.length} contenuti, ${HQ.collab.length} collaborazioni`);
} catch (e) { console.log('Template HQ non leggibile:', e.message); }

const confronta = (x) => JSON.stringify({ ...x, aggiornato: null });
if (confronta(D) === confronta(vecchio)) { console.log('fedevault.json: nessuna novità'); process.exit(0); }
D.aggiornato = new Date().toISOString();
writeFileSync('fedevault.json', JSON.stringify(D, null, 1) + '\n');
console.log('fedevault.json: aggiornato');
