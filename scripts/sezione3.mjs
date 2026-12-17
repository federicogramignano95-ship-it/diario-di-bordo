// Dati per i widget della sezione 03 (Gestione progetti):
//  - ore.json: ore a settimana per progetto (questa settimana e la prossima), fatte e pianificate, con l'obiettivo "Ore settimanali" del progetto.
//  - strumenti.json: in quanti progetti attivi è usato ogni programma (campo Software di Progetti).
// Se l'integrazione non vede Progetti, le ore si calcolano lo stesso (senza obiettivi) e gli strumenti restano com'erano.
import { writeFileSync, readFileSync } from 'node:fs';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error('Manca NOTION_TOKEN'); process.exit(1); }
const ATTIVITA = '433e3aad-a8e0-819a-be55-000bd136f8f0';
const PROGETTI = '42ae3aad-a8e0-8179-8ec2-000b950a6495';
const SCADENZE = '435e3aad-a8e0-817a-b965-000bbbc12b35';
const TZ = 'Europe/Rome';
const H = { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' };

async function query(ds, body) {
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
const giorno = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const salva = (file, dati) => {
  let vecchio = ''; try { vecchio = readFileSync(file, 'utf8'); } catch {}
  const nuovo = JSON.stringify(dati, null, 2) + '\n';
  if (vecchio === nuovo) { console.log(`${file}: nessuna novità`); return; }
  writeFileSync(file, nuovo); console.log(`${file}: aggiornato`);
};

const COL_LINEA = { 'Architettura': '#3d86f7', 'Notion HQ': '#8a8f9c', 'FedeVault': '#9b6cf0' };
const RISERVA = ['#ef5a4c', '#3cc47c', '#f2b632', '#2bb5c7', '#ef7fb0', '#f29b38'];

// ---------- Progetti ----------
let progetti = [];
try {
  progetti = (await query(PROGETTI, {})).map((p) => ({
    id: p.id,
    nome: testo(p.properties['Nome']),
    stato: sel(p.properties['Stato']),
    linea: sel(p.properties['Linea']),
    tipologia: sel(p.properties['Tipologia']),
    target: p.properties['Ore settimanali']?.number ?? null,
    software: (p.properties['Software']?.multi_select || []).map((o) => o.name),
  }));
} catch (e) { console.log('Progetti non leggibili:', e.message); }
const attivi = progetti.filter((p) => !['Completato', 'Archiviato', 'Perso', 'Idea'].includes(p.stato));

// ---------- Strumenti ----------
if (progetti.length) {
  const conta = {};
  for (const p of attivi) for (const s of p.software) conta[s] = (conta[s] || 0) + 1;
  salva('strumenti.json', { progetti: conta });
}

// ---------- Ore ----------
const ora = new Date();
const oggi = new Date(giorno(ora) + 'T00:00:00Z');
const lun = new Date(oggi.getTime() - ((oggi.getUTCDay() + 6) % 7) * 864e5);
const fine = new Date(lun.getTime() + 14 * 864e5);
const att = await query(ATTIVITA, { filter: { and: [
  { property: 'Quando', date: { on_or_after: giorno(lun) } },
  { property: 'Quando', date: { before: giorno(fine) } },
] } });

const tesi = attivi.find((p) => p.tipologia === 'Ricerca e tesi');
const nomeBreve = (n) => n.length > 22 ? n.slice(0, 21) + '…' : n;
const nomeProg = (p) => p.tipologia === 'Ricerca e tesi' ? 'Tesi' : nomeBreve(p.nome.charAt(0) + p.nome.slice(1).toLowerCase());
const chiavi = {}; let ri = 0;
function chiave(p) {
  const tipo = sel(p.properties['Tipo']);
  const rel = (p.properties['Progetto']?.relation || [])[0]?.id;
  const titolo = testo(p.properties['Attività']);
  let pr = rel && progetti.find((x) => x.id === rel);
  if (!pr && tesi && /tesi/i.test(titolo)) pr = tesi;
  if (pr) return { k: pr.id, nome: nomeProg(pr), col: COL_LINEA[pr.linea], target: pr.target, pr: true };
  if (/tesi/i.test(titolo)) return { k: 'tesi', nome: 'Tesi', col: '#3d86f7', target: 20 };
  if (tipo === 'FedeVault') return { k: 'fv', nome: /vinted/i.test(titolo) ? 'Vinted' : 'FedeVault', col: '#9b6cf0' };
  if (tipo === 'Lavoro') return { k: 'arch', nome: 'Altro studio', col: '#2bb5c7' };
  return null;
}

const GG = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const fmt = (d) => d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const settimane = [0, 1].map((w) => {
  const a = new Date(lun.getTime() + w * 7 * 864e5), b = new Date(a.getTime() + 6 * 864e5);
  return { etichetta: w ? 'Prossima' : 'Questa', periodo: `${fmt(a)} – ${fmt(b)}`, giorni: GG.map((g) => ({ g, parti: {} })), righe: {} };
});
for (const p of att) {
  const q = p.properties['Quando']?.date;
  if (!q?.start || !q.end || !q.start.includes('T')) continue;
  const s = new Date(q.start), e = new Date(q.end);
  const h = Math.max(0, (e - s) / 36e5);
  const c = chiave(p); if (!c || !h) continue;
  const gs = new Date(giorno(s) + 'T00:00:00Z');
  const idx = Math.floor((gs - lun) / 864e5); if (idx < 0 || idx > 13) continue;
  const S = settimane[idx < 7 ? 0 : 1], d = idx % 7;
  if (!chiavi[c.k]) chiavi[c.k] = { nome: c.nome, col: c.col || RISERVA[ri++ % RISERVA.length], target: c.target ?? null };
  S.giorni[d].parti[c.k] = (S.giorni[d].parti[c.k] || 0) + h;
  const r = S.righe[c.k] || (S.righe[c.k] = { fatte: 0, pianificate: 0 });
  r.pianificate += h; if (e <= ora) r.fatte += h;
}
// progetti con obiettivo ma senza ore: compaiono lo stesso, a zero
for (const p of attivi.filter((x) => x.target)) {
  if (!chiavi[p.id]) chiavi[p.id] = { nome: nomeProg(p), col: COL_LINEA[p.linea] || RISERVA[ri++ % RISERVA.length], target: p.target };
}
const r1 = (x) => Math.round(x * 10) / 10;
const out = {
  chiavi,
  settimane: settimane.map((S) => ({
    etichetta: S.etichetta, periodo: S.periodo,
    giorni: S.giorni.map((g) => ({ g: g.g, parti: Object.fromEntries(Object.entries(g.parti).map(([k, v]) => [k, r1(v)])) })),
    righe: Object.keys(chiavi).map((k) => ({ k, fatte: r1(S.righe[k]?.fatte || 0), pianificate: r1(S.righe[k]?.pianificate || 0) }))
      .sort((a, b) => (chiavi[b.k].target || 0) - (chiavi[a.k].target || 0) || b.pianificate - a.pianificate),
  })),
};
salva('ore.json', out);

// ---------- Scadenze ----------
try {
  const sc = await query(SCADENZE, { filter: { property: 'Fatta', checkbox: { equals: false } }, sorts: [{ property: 'Data', direction: 'ascending' }] });
  const nomiProg = Object.fromEntries(progetti.map((p) => [p.id, p.nome]));
  const lista = sc.map((p) => {
    const q = p.properties;
    const rel = (q['Progetto']?.relation || [])[0]?.id;
    const pn = rel ? (nomiProg[rel] || '') : '';
    return { nome: testo(q['Nome']), data: q['Data']?.date?.start?.slice(0, 10) || '', area: sel(q['Area']),
      progetto: pn ? pn.charAt(0) + pn.slice(1).toLowerCase() : '' };
  }).filter((x) => x.nome && x.data);
  salva('scadenze.json', { scadenze: lista });
} catch (e) { console.log('Scadenze non leggibili:', e.message); }
