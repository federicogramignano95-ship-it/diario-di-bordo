// Legge da Notion le attività di oggi e la giornata del diario e scrive data.json.
// Pubblica solo: umore, energia, sonno, voto di ieri, attività di oggi (orari, titolo, tipo).
import { writeFileSync, readFileSync } from 'node:fs';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error('Manca NOTION_TOKEN'); process.exit(1); }
const ATTIVITA = '433e3aad-a8e0-819a-be55-000bd136f8f0';
const GIORNATE = '42de3aad-a8e0-81f2-a6d4-000bccdf7e6c';
const TZ = 'Europe/Rome';

const giorno = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); // AAAA-MM-GG
const ora = (d) => new Intl.DateTimeFormat('it-IT', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const oggi = giorno(new Date());
const ieri = giorno(new Date(Date.now() - 864e5));

async function query(ds, body) {
  const r = await fetch(`https://api.notion.com/v1/data_sources/${ds}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${ds}: ${r.status} ${await r.text()}`);
  return (await r.json()).results;
}
const testo = (p) => (p?.title || p?.rich_text || []).map((t) => t.plain_text).join('');

// Attività: tutte quelle con inizio tra ieri e domani, poi filtro sul giorno di Roma.
const att = await query(ATTIVITA, {
  filter: { and: [
    { property: 'Quando', date: { on_or_after: ieri } },
    { property: 'Quando', date: { before: giorno(new Date(Date.now() + 2 * 864e5)) } },
  ] },
  sorts: [{ property: 'Quando', direction: 'ascending' }],
  page_size: 100,
});
const attivita = att
  .map((p) => {
    const q = p.properties['Quando']?.date;
    if (!q?.start) return null;
    const s = new Date(q.start);
    if (giorno(s) !== oggi) return null;
    const conOra = q.start.includes('T');
    return {
      inizio: conOra ? ora(s) : '',
      fine: q.end && q.end.includes('T') ? ora(new Date(q.end)) : '',
      nome: testo(p.properties['Attività']) || 'Senza titolo',
      tipo: p.properties['Tipo']?.select?.name || '',
    };
  })
  .filter(Boolean)
  .sort((a, b) => a.inizio.localeCompare(b.inizio));

// Giornate di oggi e di ieri.
const gg = await query(GIORNATE, {
  filter: { or: [
    { property: 'Data', date: { equals: oggi } },
    { property: 'Data', date: { equals: ieri } },
  ] },
  page_size: 10,
});
const di = (d) => gg.find((p) => p.properties['Data']?.date?.start?.slice(0, 10) === d)?.properties;
const g = di(oggi), gi = di(ieri);
const giornata = {
  umore: g?.['Umore']?.select?.name ?? null,
  energia: g?.['Energia']?.number ?? null,
  sonno: g?.['Sonno (ore)']?.number ?? null,
  voto_ieri: gi?.['Voto']?.number ?? null,
};

const nuovo = { data: oggi, giornata, attivita };
let vecchio = {};
try { vecchio = JSON.parse(readFileSync('data.json', 'utf8')); } catch {}
const uguale = JSON.stringify({ data: vecchio.data, giornata: vecchio.giornata, attivita: vecchio.attivita }) === JSON.stringify(nuovo);
if (uguale) { console.log('Nessuna novità'); process.exit(0); }
writeFileSync('data.json', JSON.stringify({ ...nuovo, aggiornato: ora(new Date()) }, null, 2) + '\n');
console.log(`Aggiornato: ${attivita.length} attività`);
