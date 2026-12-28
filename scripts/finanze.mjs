// Legge da Notion conti, movimenti e spese programmate e scrive finanze.json
// per il widget della pagina Finanze (spendibile del mese e andamento cumulato).
// Se un database non è leggibile, tiene i dati vecchi.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error('Manca NOTION_TOKEN'); process.exit(1); }
const MOVIMENTI = '42ae3aad-a8e0-81f9-a56c-000b8e4c556e';
const CONTI = '42ae3aad-a8e0-81b1-bd9b-000bc7408c1d';
const SPESE = '42ee3aad-a8e0-81ca-bf3d-000b0cb59690';
const PREV = '439e3aad-a8e0-8177-aab1-000b4dd761fc';
const MESI = '42ce3aad-a8e0-81ec-a570-000b4addc07c';
const CATEGORIE = '42ce3aad-a8e0-8113-b225-000bd13700d4';
const OBIETTIVI = '444e3aad-a8e0-8155-9c02-000bc6a17c29';
// Categorie delle spese variabili mostrate nel widget (nome nel widget: categorie Notion che ci confluiscono)
const GRUPPI = [
  ['Spesa alimentare', ['Spesa alimentare']],
  ['Benzina e biglietti', ['Benzina e biglietti']],
  ['Università e studio', ['Università e studio']],
  ['Personale', ['Personale']],
  ['Svago', ['Svago']],
  ['Abbigliamento', ['Abbigliamento']],
  ['Pokemon', ['Pokemon']],
  ['Viaggi', ['Viaggi']],
  ['Varie', ['Varie']],
];
const PERSONALE = '42ce3aada8e0819cb945dcc9416777bf';
const RISERVA = 150;   // fondo minimo che deve sempre restare (deciso da Federico il 17/12)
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
const pulito = (id) => (id || '').replace(/-/g, '');
const testo = (p) => (p?.title || p?.rich_text || []).map((t) => t.plain_text).join('');
const sel = (p) => p?.select?.name || p?.status?.name || '';
const rel = (p) => (p?.relation || []).map((r) => pulito(r.id));
const num = (p) => { if (!p) return 0; if (typeof p.number === 'number') return p.number; const f = p.formula || p.rollup; if (!f) return 0; if (typeof f.number === 'number') return f.number; if (f.type === 'boolean') return f.boolean ? 1 : 0; return 0; };
const data = (p) => p?.date?.start || p?.formula?.date?.start || p?.formula?.string || null;
const bool = (p) => p?.formula?.type === 'boolean' ? p.formula.boolean : p?.checkbox ?? false;
const r2 = (x) => Math.round(x * 100) / 100;
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);

const oggi = ymd(new Date());
const [Y, M] = oggi.split('-').map(Number);
const meseK = oggi.slice(0, 7);
const fineMese = `${meseK}-${String(new Date(Y, M, 0).getDate()).padStart(2, '0')}`;
const giorniRimasti = new Date(Y, M, 0).getDate() - Number(oggi.slice(8)) + 1;

let D = {};
try { D = JSON.parse(readFileSync('finanze.json', 'utf8')); } catch {}

try {
  // Conti del portafoglio Personale (solo per informazione: saldo reale)
  const conti = (await query(CONTI)).map((p) => ({ id: pulito(p.id), nome: testo(p.properties['Conto']), saldo: num(p.properties['Saldo']), stato: sel(p.properties['Stato']), pf: rel(p.properties['Portafoglio']) }));
  const nomeConto = Object.fromEntries(conti.map((c) => [c.id, c.nome]));
  const contiP = conti.filter((c) => c.pf.includes(PERSONALE) && c.stato !== 'Non usato');
  const idsP = new Set(contiP.map((c) => c.id));
  const saldo = r2(contiP.reduce((a, c) => a + c.saldo, 0));

  // Spese fisse: spese programmate attive e mensili (abbonamenti costanti)
  const fisse = (await query(SPESE)).map((p) => { const q = p.properties; return { id: pulito(p.id), nome: testo(q['Nome']), importo: num(q['Importo']), stato: sel(q['Stato']), freq: sel(q['Frequenza']), prossimo: (data(q['Prossimo addebito']) || '').slice(0, 10) }; })
    .filter((s) => s.stato === 'Attivo' && s.freq === 'Mensile');
  const chiave = (n) => n.toLowerCase().split(/[^a-zà-ù0-9]+/).filter((w) => w.length > 3)[0] || n.toLowerCase();

  // Movimenti del mese
  const [aP, mP] = meseK.split('-').map(Number);
  const mesePK = mP === 1 ? `${aP - 1}-12` : `${aP}-${String(mP - 1).padStart(2, '0')}`;
  const meseMeno = (k, n) => { let [a, m] = k.split('-').map(Number); m -= n; while (m < 1) { m += 12; a -= 1; } return `${a}-${String(m).padStart(2, '0')}`; };
  const tutti = (await query(MOVIMENTI, { filter: { property: 'Data', date: { on_or_after: `${meseMeno(meseK, 12)}-01` } } })).map((p) => { const q = p.properties; return {
    id: pulito(p.id), note: testo(q['Note']), data: (data(q['Data']) || '').slice(0, 10), tipo: sel(q['Tipo']), stato: sel(q['Stato']), importo: num(q['Importo']),
    giro: bool(q['Giroconto']), pf: rel(q['Portafoglio']), conto: rel(q['Conto']), sp: rel(q['Spesa programmata']), desc: testo(q['Descrizione']), cat: rel(q['Categoria'])[0] || '', linea: sel(q['Linea']) }; })
    .filter((m) => m.data && m.stato === 'Effettuato');
  const mov = tutti.filter((m) => m.data.startsWith(meseK));
  const movPrec = tutti.filter((m) => m.data.startsWith(mesePK));
  const suConti = (m) => m.conto.some((c) => idsP.has(c));
  const diP = (m) => m.pf.length ? m.pf.includes(PERSONALE) : suConti(m);
  const fissaDi = (m) => fisse.find((f) => m.sp.includes(f.id) || m.desc.toLowerCase().includes(chiave(f.nome)));
  const usciteP = mov.filter((m) => m.tipo === 'Uscita' && !m.giro && (diP(m) || fissaDi(m)));
  const fisseMese = fisse.map((f) => { const pag = usciteP.find((m) => fissaDi(m) === f); return { id: f.id, nome: f.nome, importo: f.importo, pagata: !!pag, data: pag ? pag.data : f.prossimo, mov: pag ? pag.id : null, conto: pag ? (pag.conto || []).map((c) => nomeConto[c]).filter(Boolean).join(', ') : '' }; });
  const fisseTot = r2(fisse.reduce((a, f) => a + f.importo, 0));
  const variabiliL = usciteP.filter((m) => !fissaDi(m));
  let nomiCat = {};
  try { for (const p of await query(CATEGORIE)) nomiCat[pulito(p.id)] = testo(p.properties['Categoria']); } catch (e) { console.log('Categorie:', e.message); }
  const gruppoDi = (m) => { const n = nomiCat[m.cat] || ''; const g = GRUPPI.find((g) => g[1].includes(n)); return g ? g[0] : 'Altro'; };
  // Resoconto di tutte le uscite del mese, per portafoglio (Personale, Studio, FedeVault)
  const PORTAFOGLI = [[PERSONALE, 'Personale'], ['42ce3aada8e08188aa0be16cb09019a2', 'Studio'], ['42ce3aada8e08185a944eff85a93e0e3', 'FedeVault']];
  const pfDi = (m) => { const f = PORTAFOGLI.find(([id]) => m.pf.includes(id)); return f ? f[1] : (suConti(m) ? 'Personale' : 'Senza portafoglio'); };
  const usc = (l) => l.filter((m) => m.tipo === 'Uscita' && !m.giro);
  const resoconto = [...PORTAFOGLI.map((x) => x[1]), 'Senza portafoglio'].map((nome) => {
    const l = usc(mov).filter((m) => pfDi(m) === nome), lp = usc(movPrec).filter((m) => pfDi(m) === nome);
    const perCat = {}; for (const m of l) { const c = (nome === 'FedeVault' && m.linea ? m.linea + ' · ' : '') + (nomiCat[m.cat] || 'Senza categoria'); perCat[c] = r2((perCat[c] || 0) + m.importo); }
    return { nome, totale: r2(l.reduce((a, m) => a + m.importo, 0)), mesePrima: r2(lp.reduce((a, m) => a + m.importo, 0)), n: l.length,
      categorie: Object.entries(perCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({ c, v })),
      voci: l.sort((a, b) => b.data.localeCompare(a.data)).map((m) => ({ desc: m.desc, importo: m.importo, data: m.data })) };
  }).filter((x) => x.nome !== 'Senza portafoglio' || x.n);
  const voce = (m) => ({ id: m.id, desc: m.desc, importo: m.importo, data: m.data, cat: nomiCat[m.cat] || '', conto: (m.conto || []).map((c) => nomeConto[c]).filter(Boolean).join(', '), pf: pfDi(m), note: m.note || '' });
  // Patrimonio e portafogli: saldi dei conti attivi, entrate e uscite del mese per portafoglio
  const attivi = conti.filter((c) => c.stato === 'Attivo');
  const patrimonio = { totale: r2(attivi.reduce((a, c) => a + c.saldo, 0)), conti: attivi.filter((c) => c.saldo > 0.005).sort((a, b) => b.saldo - a.saldo).map((c) => ({ nome: c.nome, saldo: r2(c.saldo) })) };
  const portafogli = PORTAFOGLI.map(([id, nome]) => {
    const cc = attivi.filter((c) => c.pf.includes(id));
    const ent = mov.filter((m) => m.tipo === 'Entrata' && !m.giro && pfDi(m) === nome);
    const giroOut = mov.filter((m) => m.tipo === 'Uscita' && m.giro && pfDi(m) === nome && nome !== 'Personale');
    return { nome, saldo: cc.length ? r2(cc.reduce((a, c) => a + c.saldo, 0)) : null, conti: cc.filter((c) => c.saldo > 0.005).map((c) => ({ nome: c.nome, saldo: r2(c.saldo) })),
      entrate: r2(ent.reduce((a, m) => a + m.importo, 0)), uscite: r2(usc(mov).filter((m) => pfDi(m) === nome).reduce((a, m) => a + m.importo, 0)), versato: r2(giroOut.reduce((a, m) => a + m.importo, 0)) };
  });
  const contoRisp = conti.find((c) => /risparm/i.test(c.nome));
  const risparmi = { obiettivo: null, scadenza: null, messi: contoRisp ? r2(contoRisp.saldo) : 0, conto: contoRisp ? contoRisp.nome : 'risparmi', attivo: false };
  const categorie = [...GRUPPI.map((g) => g[0]), 'Altro'].map((nome) => { const l = variabiliL.filter((m) => gruppoDi(m) === nome).sort((a, b) => b.data.localeCompare(a.data)); return { nome, importo: r2(l.reduce((a, m) => a + m.importo, 0)), n: l.length, voci: l.map(voce) }; });
  const variabili = r2(variabiliL.reduce((a, m) => a + m.importo, 0));
  // Entrate arrivate sui conti personali: comprese le entrate da altri portafogli (es. Vinted → BBVA),
  // esclusi i giroconti tra conti personali (es. Contanti → BBVA), che spostano soldi già contati
  const giroEsterno = (m) => mov.some((u) => u.tipo === 'Uscita' && u.giro && u.data === m.data && u.importo === m.importo && !diP(u));
  const entrateL = mov.filter((m) => m.tipo === 'Entrata' && suConti(m) && (m.giro ? giroEsterno(m) : diP(m)));
  const entrate = r2(entrateL.reduce((a, m) => a + m.importo, 0));

  // Previsioni di bilancio del mese
  let mesePid = null;
  try { const ms = await query(MESI, { filter: { property: 'Chiave', rich_text: { equals: meseK } } }); mesePid = ms[0] ? pulito(ms[0].id) : null; } catch (e) { console.log('Mesi:', e.message); }
  const prevTutte = (await query(PREV)).map((p) => { const q = p.properties; return { id: pulito(p.id), voce: testo(q['Voce']), tipo: sel(q['Tipo']), importo: num(q['Importo']), stato: sel(q['Stato']) || 'Prevista', mese: rel(q['Mese']) }; });
  const prev = prevTutte.filter((x) => x.stato !== 'Annullata' && (mesePid ? x.mese.includes(mesePid) : false));
  const progr = prev.filter((x) => x.tipo === 'Spesa programmata');
  const stime = prev.filter((x) => x.tipo === 'Stima entrata');
  const progrDaFare = r2(progr.filter((x) => x.stato === 'Prevista').reduce((a, x) => a + x.importo, 0));
  const stimeTot = r2(stime.reduce((a, x) => a + x.importo, 0));
  const stimeAttese = r2(stime.filter((x) => x.stato === 'Prevista').reduce((a, x) => a + x.importo, 0));

  const spendibile = r2(entrate - fisseTot - progrDaFare - variabili - RISERVA);
  const spendibilePrev = r2(entrate + stimeAttese - fisseTot - progrDaFare - variabili - RISERVA);

  // Bilancio del mese per i widget Entrate e Uscite (tutti i portafogli, giroconti esclusi)
  const sommaG = (l, k) => { const g = Array(31).fill(0); for (const m of l) if (m.data.startsWith(k)) g[+m.data.slice(8, 10) - 1] += m.importo; return g.map(r2); };
  const entT = (k) => tutti.filter((m) => m.tipo === 'Entrata' && !m.giro && m.data.startsWith(k));
  const uscT = (k) => tutti.filter((m) => m.tipo === 'Uscita' && !m.giro && m.data.startsWith(k));
  const tot = (l) => r2(l.reduce((a, m) => a + m.importo, 0));
  const storico = [3, 2, 1, 0].map((n) => { const k = meseMeno(meseK, n); return { k, entrate: tot(entT(k)), uscite: tot(uscT(k)) }; });
  const bilancio = { entrate: tot(entT(meseK)), uscite: tot(uscT(meseK)), entrateN: entT(meseK).length, usciteN: uscT(meseK).length,
    entratePrec: tot(entT(mesePK)), uscitePrec: tot(uscT(mesePK)), giorniE: sommaG(entT(meseK), meseK), giorniU: sommaG(uscT(meseK), meseK),
    giorniEPrec: sommaG(entT(mesePK), mesePK), giorniUPrec: sommaG(uscT(mesePK), mesePK), giorniMesePrec: new Date(Y, M - 1, 0).getDate(),
    giorniMese: new Date(Y, M, 0).getDate(), oggiG: +oggi.slice(8, 10), storico,
    mediaAvanzo: r2(storico.reduce((a, x) => a + x.entrate - x.uscite, 0) / storico.length) };


  // ---- Widget v2: Entrate, Uscite, Andamento, Portafogli, Risparmi (28/12) ----
  const v2 = {};
  try {
    const PF3 = PORTAFOGLI.map((x) => x[1]);
    const pfId = Object.fromEntries(PORTAFOGLI.map(([id, n]) => [id, n]));
    const cats = (await query(CATEGORIE)).map((p) => { const q = p.properties; return { id: pulito(p.id), nome: testo(q['Categoria']), tipo: sel(q['Tipo']), ord: num(q['Ordine']), pf: pfId[rel(q['Portafoglio predefinito'])[0]] || '' }; });
    const catDi = Object.fromEntries(cats.map((c) => [c.id, c]));
    const flusso = (t) => tutti.filter((m) => m.tipo === t && !m.giro);
    const pfV = (m) => { const n = pfDi(m); return PF3.includes(n) ? n : 'Personale'; };
    // Importi giorno per giorno degli ultimi 12 mesi, per portafoglio: { E: { Personale: { '2026-12-03': 25 } } }
    const g = {};
    for (const [k, t] of [['E', 'Entrata'], ['U', 'Uscita']]) { g[k] = Object.fromEntries(PF3.map((n) => [n, {}])); for (const m of flusso(t)) { const o = g[k][pfV(m)]; o[m.data] = r2((o[m.data] || 0) + m.importo); } }
    // Categorie per portafoglio: questo mese e il precedente (anche quelle a 0)
    const cat = {};
    for (const [k, t] of [['E', 'Entrata'], ['U', 'Uscita']]) {
      cat[k] = {};
      for (const n of PF3) {
        const l = flusso(t).filter((m) => pfV(m) === n), som = {}, somP = {};
        for (const m of l) { const c = catDi[m.cat]?.nome || 'Senza categoria'; if (m.data.startsWith(meseK)) som[c] = r2((som[c] || 0) + m.importo); else if (m.data.startsWith(mesePK)) somP[c] = r2((somP[c] || 0) + m.importo); }
        const nomi = cats.filter((c) => c.tipo === t && c.pf === n).sort((a, b) => a.ord - b.ord).map((c) => c.nome);
        for (const c of [...Object.keys(som), ...Object.keys(somP)]) if (!nomi.includes(c)) nomi.push(c);
        cat[k][n] = nomi.map((c) => ({ c, v: som[c] || 0, pv: somP[c] || 0 }));
      }
    }
    // Piano del mese successivo: entrate previste e spese programmate ripartono da 0, le spese fisse restano
    const [nA, nM] = meseK.split('-').map(Number);
    const meseN = nM === 12 ? `${nA + 1}-01` : `${nA}-${String(nM + 1).padStart(2, '0')}`;
    let meseNPid = null;
    try { const ms = await query(MESI, { filter: { property: 'Chiave', rich_text: { equals: meseN } } }); meseNPid = ms[0] ? pulito(ms[0].id) : null; } catch {}
    const prevN = meseNPid ? prevTutte.filter((x) => x.stato !== 'Annullata' && x.mese.includes(meseNPid)) : [];
    const voci = (f) => prevN.filter(f).map(({ voce, importo, stato }) => ({ voce, importo, stato }));
    const completi = storico.slice(0, 3);
    const piano = { k: meseN, nome: new Date(`${meseN}-15T12:00:00Z`).toLocaleDateString('it-IT', { month: 'long', timeZone: TZ }),
      fisse: fisse.map((f) => ({ nome: f.nome, importo: f.importo, giorno: f.prossimo ? +f.prossimo.slice(8, 10) : null })).sort((a, b) => (a.giorno || 99) - (b.giorno || 99)),
      entrate: voci((x) => x.tipo === 'Stima entrata'), progr: voci((x) => x.tipo === 'Spesa programmata'), variabili: voci((x) => /variabil/i.test(x.tipo)),
      mediaVar: r2(Math.max(0, completi.reduce((a, x) => a + x.uscite, 0) / completi.length - fisseTot)) };
    // Obiettivi di risparmio
    let obiettivi = [];
    try { const movId = Object.fromEntries(tutti.map((m) => [m.id, m]));
    obiettivi = (await query(OBIETTIVI)).map((p) => { const q = p.properties; const vers = rel(q['Versamenti']).map((id) => movId[id]).filter(Boolean).map((m) => ({ data: m.data, importo: m.importo })).sort((a, b) => b.data.localeCompare(a.data)); return { nome: testo(q['Obiettivo']), importo: num(q['Importo']), messi: r2(num(q['Messo da parte'])), scadenza: (data(q['Scadenza']) || '').slice(0, 10) || null, stato: sel(q['Stato']), creato: (p.created_time || '').slice(0, 10), versamenti: vers.slice(0, 5), nVers: rel(q['Versamenti']).length }; })
      .filter((o) => o.stato === 'Attivo').sort((a, b) => (a.scadenza || '9999').localeCompare(b.scadenza || '9999')); } catch (e) { console.log('Obiettivi:', e.message); }
    Object.assign(v2, { g, cat, piano, obiettivi, mesePrecNome: new Date(`${mesePK}-15T12:00:00Z`).toLocaleDateString('it-IT', { month: 'short', timeZone: TZ }) });
  } catch (e) { console.log('Widget v2:', e.message); }

  D = { aggiornato: new Date().toISOString(), oggi, meseK, fineMese, giorniRimasti, riserva: RISERVA, saldo,
    patrimonio, portafogli, risparmi, bilancio, v2,
    entrate, entrateL: entrateL.sort((a, b) => b.data.localeCompare(a.data)).map(voce),
    usciteEff: r2(variabili + fisseMese.filter((f) => f.pagata).reduce((a, f) => a + f.importo, 0) + progr.filter((x) => x.stato === 'Fatta').reduce((a, x) => a + x.importo, 0)),
    stime: stime.map(({ id, voce, importo, stato }) => ({ id, voce, importo, stato })), stimeTot, stimeAttese,
    fisse: fisseMese, fisseTot, progr: progr.map(({ id, voce, importo, stato }) => ({ id, voce, importo, stato })), progrDaFare,
    variabili, variabiliN: variabiliL.length, categorie, resoconto, mesePK, ultime: variabiliL.sort((a, b) => b.data.localeCompare(a.data)).slice(0, 3).map((m) => ({ desc: m.desc, importo: m.importo, data: m.data })),
    spendibile, spendibilePrev, alGiorno: r2(Math.max(0, spendibile) / giorniRimasti), alGiornoPrev: r2(Math.max(0, spendibilePrev) / giorniRimasti),
    linkPrev: 'https://www.notion.so/439e3aada8e081868eb1ff849e923fea',
    // Ritmo di spesa personale: cumulato giorno per giorno (questo mese e il precedente)
    ritmo: (() => { const cum = (l, k) => { const g = Array(31).fill(0); for (const m of l) if (m.data.startsWith(k)) g[+m.data.slice(8, 10) - 1] += m.importo; let t = 0; return g.map((v) => r2(t += v)); };
      const uP = usc(movPrec).filter((m) => pfDi(m) === 'Personale');
      return { mese: cum(usciteP, meseK), prima: cum(uP, mesePK), oggi: +oggi.slice(8, 10) }; })(),
    // Ultimi movimenti personali (entrate e uscite)
    ultimiMov: [...usciteP.map((m) => ({ ...m, t: 'U' })), ...entrateL.map((m) => ({ ...m, t: 'E' }))].sort((a, b) => b.data.localeCompare(a.data)).slice(0, 8)
      .map((m) => ({ t: m.t, desc: m.desc, importo: m.importo, data: m.data, cat: nomiCat[m.cat] || '' })) };
  console.log('Bilancio', JSON.stringify({ e: bilancio.entrate, u: bilancio.uscite, ep: bilancio.entratePrec, up: bilancio.uscitePrec, media: bilancio.mediaAvanzo }));
  console.log('Finanze', meseK, 'entrate', entrate, 'stime', stimeTot, 'fisse', fisseTot, 'programmate', progrDaFare, 'variabili', variabili, 'spendibile', spendibile, 'previsto', spendibilePrev);
} catch (e) { console.log('Finanze non leggibili:', e.message); }

writeFileSync('finanze.json', JSON.stringify(D));
