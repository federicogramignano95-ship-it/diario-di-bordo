// Legge da Notion vision e obiettivi e scrive obiettivi.json per il widget "Obiettivi e vision".
// Vision = Orizzonte "3 anni" o "5+ anni". Anelli = Orizzonte "12 mesi", Priorità Alta, non chiusi (max 5).
// Se l'integrazione non vede il database, non fa fallire il resto: scrive un avviso ed esce.
import { writeFileSync, readFileSync } from 'node:fs';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error('Manca NOTION_TOKEN'); process.exit(1); }
const OBIETTIVI = '42ae3aad-a8e0-81d7-b010-000b5e07fbf1';
const PESO = '433e3aad-a8e0-8173-92bd-000b0f47bfa6';
const ATTIVITA = '433e3aad-a8e0-819a-be55-000bd136f8f0';
const TZ = 'Europe/Rome';
const H = { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' };

async function query(ds, body) {
  const r = await fetch(`https://api.notion.com/v1/data_sources/${ds}/query`, { method: 'POST', headers: H, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${ds}: ${r.status} ${await r.text()}`);
  return (await r.json()).results;
}
async function pagina(id) {
  const r = await fetch(`https://api.notion.com/v1/pages/${id}`, { headers: H });
  return r.ok ? r.json() : null;
}
const testo = (p) => (p?.title || p?.rich_text || []).map((t) => t.plain_text).join('');
const sel = (p) => p?.select?.name || p?.status?.name || '';
const num = (p) => p?.number ?? (p?.formula?.type === 'number' ? p.formula.number : null);
const giorno = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const it = (n) => Number(n).toLocaleString('it-IT');
const breve = (s) => new Date(s + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });

let righe;
try {
  righe = await query(OBIETTIVI, { page_size: 100 });
} catch (e) {
  console.log('Obiettivi non leggibili (integrazione senza accesso?):', e.message.slice(0, 120));
  process.exit(0);
}

const COL = { 'Università': '#ef5a4c', 'Studio di architettura': '#3d86f7', 'Business FedeVault': '#9b6cf0',
  'Salute e attività fisica': '#3cc47c', 'Guadagni e finanze': '#f2b632', 'Crescita personale': '#ef7fb0', 'Relazioni': '#f29b38' };
const RISERVA = ['#f2b632', '#2bb5c7', '#ef7fb0', '#f29b38', '#8a8f9c'];

const voci = righe.map((p) => {
  const q = p.properties;
  return {
    id: p.id,
    nome: testo(q['Obiettivo']),
    orizzonte: sel(q['Orizzonte']),
    stato: sel(q['Stato']),
    ambito: sel(q['Ambito']),
    priorita: sel(q['Priorità']),
    attuale: num(q['Attuale']),
    target: num(q['Target']),
    unita: testo(q['Unità']),
    scadenza: q['Scadenza']?.date?.start?.slice(0, 10) || '',
    progetti: (q['Progetti']?.relation || []).map((r) => r.id),
  };
}).filter((v) => v.nome && !['Raggiunto', 'Abbandonato'].includes(v.stato));

const vision = voci.filter((v) => ['3 anni', '5+ anni'].includes(v.orizzonte))
  .sort((a, b) => (a.priorita === 'Alta' ? 0 : 1) - (b.priorita === 'Alta' ? 0 : 1))
  .map((v) => v.nome);

// Sport: volte fatte da lunedì a oggi (attività con "sport", "palestra", "allenamento", "corsa", "nuoto" nel titolo, già finite).
async function sportSettimana() {
  const ora = new Date();
  const g = new Date(giorno(ora) + 'T00:00:00');
  const lun = new Date(g.getTime() - ((g.getDay() + 6) % 7) * 864e5);
  try {
    const att = await query(ATTIVITA, { filter: { property: 'Quando', date: { on_or_after: giorno(lun) } }, page_size: 100 });
    return att.filter((p) => /sport|fisica|palestra|allenament|corsa|nuoto|calcio|padel/i.test(testo(p.properties['Attività'])))
      .filter((p) => { const d = p.properties['Quando']?.date; return d && new Date(d.end || d.start) <= ora; }).length;
  } catch { return null; }
}

const scelti = voci.filter((v) => v.orizzonte === '12 mesi' && v.priorita === 'Alta')
  .sort((a, b) => (a.scadenza || '9999').localeCompare(b.scadenza || '9999')).slice(0, 6);
const usati = new Set();
const obiettivi = [];
for (const v of scelti) {
  let pct = 0, sotto = '';
  if (v.progetti.length) {
    const pr = await pagina(v.progetti[0]);
    const av = num(pr?.properties?.['Avanzamento fasi']);
    pct = av ?? 0;
    sotto = `${v.ambito === 'Università' ? 'avanzamento tesi' : 'fasi del progetto'}${v.scadenza ? ' · ' + breve(v.scadenza) : ''}`;
  } else if (v.unita === 'kg') {
    // Peso: dalla prima all'ultima misurazione del database Peso, verso il Target
    let pesi = [];
    // le pesate non vengono più pubblicate nel repository (dati personali)
    const ini = pesi[0], ult = pesi[pesi.length - 1];
    if (ult != null && v.target) { pct = ini > v.target ? (ini - ult) / (ini - v.target) : 1; sotto = `${it(ult)} → ${it(v.target)} kg`; }
    else if (ult != null) sotto = `${it(ult)} kg · target da definire`;
    else sotto = v.target ? `target ${it(v.target)} kg` : 'target da definire';
  } else if (/sport/i.test(v.nome)) {
    const n = await sportSettimana();
    const fatte = n ?? v.attuale ?? 0;
    pct = v.target ? fatte / v.target : 0;
    sotto = `${fatte} / ${v.target ?? '?'} questa settimana`;
  } else if (v.target) {
    pct = (v.attuale ?? 0) / v.target;
    sotto = `${it(v.attuale ?? 0)} / ${it(v.target)} ${v.unita}${v.scadenza ? ' · ' + breve(v.scadenza) : ''}`;
  } else {
    sotto = 'target da definire';
  }
  let col = COL[v.ambito] || RISERVA[0];
  if (usati.has(col)) col = RISERVA.find((c) => !usati.has(c)) || col;
  usati.add(col);
  obiettivi.push({ nome: v.nome.replace(/\s+\d[\d.]*\s*€.*$/, '').replace(/^Lavoro fisso da architetto$/, 'Lavoro da architetto'), sotto, pct: Math.max(0, Math.min(1, Math.round(pct * 100) / 100)), col });
}

const nuovo = { vision, obiettivi };
let vecchio = {};
try { vecchio = JSON.parse(readFileSync('obiettivi.json', 'utf8')); } catch {}
if (JSON.stringify({ vision: vecchio.vision, obiettivi: vecchio.obiettivi }) === JSON.stringify(nuovo)) { console.log('Obiettivi: nessuna novità'); process.exit(0); }
writeFileSync('obiettivi.json', JSON.stringify(nuovo, null, 2) + '\n');
console.log(`Obiettivi aggiornati: ${vision.length} vision, ${obiettivi.length} anelli`);
