// Legge da Notion vision, obiettivi, risorse di crescita, peso e città e scrive personale.json
// per i widget della pagina Personale. Se un database non è leggibile, tiene i dati vecchi di quella parte.
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error('Manca NOTION_TOKEN'); process.exit(1); }
const OBIETTIVI = '42ae3aad-a8e0-81d7-b010-000b5e07fbf1';
const RISORSE = '42ae3aad-a8e0-81d6-8a53-000bd4b52bbf';
const PESO = '433e3aad-a8e0-8173-92bd-000b0f47bfa6';
const CITTA = 'f39460b2-0965-432b-9ae2-05ae4b1a27a6';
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
async function pagina(id) { const r = await fetch(`https://api.notion.com/v1/pages/${id}`, { headers: H }); return r.ok ? r.json() : null; }
const testo = (p) => (p?.title || p?.rich_text || []).map((t) => t.plain_text).join('');
const sel = (p) => p?.select?.name || p?.status?.name || '';
const multi = (p) => (p?.multi_select || []).map((o) => o.name);
const num = (p) => p?.number ?? (p?.formula?.type === 'number' ? p.formula.number : null);
const pulito = (id) => id.replace(/-/g, '');
const o = (s) => s || null;

let vecchio = {};
try { vecchio = JSON.parse(readFileSync('personale.json', 'utf8')); } catch {}
const D = { ...vecchio, link_obiettivi: 'https://www.notion.so/42ae3aada8e0812fb7fddcec6b3ae200' };

// ---------- Vision e obiettivi ----------
const COL = { 'Università': '#cf4949', 'Studio di architettura': '#3b728d', 'Business FedeVault': '#721746',
  'Salute e attività fisica': '#e9b838', 'Guadagni e finanze': '#b30d64', 'Crescita personale': '#b30d64', 'Relazioni': '#6fa3bb' };
const RISERVA = ['#6fa3bb', '#d97a8c', '#c9961a', '#8a8f9c'];
const ICONA_OB = [[/laurea|tesi/i, 'school'], [/casa|sassari|vivere/i, 'key'], [/abilitazion|esame/i, 'certificate'],
  [/lavoro/i, 'briefcase'], [/fedevault|vinted|template/i, 'diamond'], [/peso|dieta/i, 'scale'], [/sport|palestra|corsa/i, 'run'], [/risparm|soldi|euro/i, 'coins']];
const ICONA_VI = [[/professionist|imprendit|lavor/i, 'briefcase'], [/casa/i, 'home-heart'], [/mondo|viagg/i, 'world'], [/soldi|economic|indipend/i, 'coins'], [/famiglia|relazion/i, 'heart']];
// Nomi dei passi per gli obiettivi a passi (Unità «passi"): se un obiettivo non è qui, i passi si chiamano Passo 1, 2...
const PASSI = { 'Vivere da solo a Sassari': ['Budget e zona', 'Casa trovata', 'Contratto firmato', 'Trasloco fatto'],
  'Abilitazione da architetto': ['Iscrizione', 'Preparazione', 'Prove superate', "Iscrizione all'Ordine"] };
const icona = (lista, n, def) => (lista.find(([re]) => re.test(n)) || [0, def])[1];

try {
  const righe = (await query(OBIETTIVI)).map((p) => { const q = p.properties;
    return { id: pulito(p.id), cover: p.cover?.external?.url || p.cover?.file?.url || null, nome: testo(q['Obiettivo']), orizzonte: sel(q['Orizzonte']), stato: sel(q['Stato']), ambito: sel(q['Ambito']),
      priorita: sel(q['Priorità']), attuale: num(q['Attuale']), target: num(q['Target']), unita: testo(q['Unità']),
      scadenza: q['Scadenza']?.date?.start?.slice(0, 10) || null, strategia: testo(q['Strategia']),
      widget: !!q['Nel widget']?.checkbox, progetti: (q['Progetti']?.relation || []).map((r) => r.id) };
  }).filter((v) => v.nome && !['Raggiunto', 'Abbandonato'].includes(v.stato));

  D.vision = righe.filter((v) => ['3 anni', '5+ anni'].includes(v.orizzonte) && v.stato !== 'In pausa')
    .sort((a, b) => (a.priorita === 'Alta' ? 0 : 1) - (b.priorita === 'Alta' ? 0 : 1))
    .map((v) => ({ id: v.id, cover: v.cover, nome: v.nome, breve: v.nome.split(':')[0].replace(/^Comprare la /, 'Casa ').replace(/^Casa casa/i, 'Casa').replace(/^Voglio girare il mondo$/, 'Girare il mondo'), icona: icona(ICONA_VI, v.nome, 'sparkles') }));

  // Foto delle vision: non più pubblicate nel repository (dati personali)
  for (const v of D.vision) delete v.cover;
  const pesi = []; // le pesate non vengono più pubblicate nel repository (dati personali)

  const usati = new Set(); const obiettivi = [];
  for (const v of righe.filter((x) => x.widget).sort((a, b) => (a.scadenza || '9999').localeCompare(b.scadenza || '9999'))) {
    let col = COL[v.ambito] || RISERVA[0]; if (usati.has(col)) col = RISERVA.find((c) => !usati.has(c)) || col; usati.add(col);
    const base = { id: v.id, nome: v.nome.replace(/\s+\d[\d.]*\s*€.*$/, '').replace(/^Lavoro fisso da architetto$/, 'Lavoro da architetto'), col, scadenza: v.scadenza,
      icona: icona(ICONA_OB, v.nome, 'target'), strategia: v.strategia, url: v.id };
    if (v.progetti.length) {
      const pr = await pagina(v.progetti[0]);
      obiettivi.push({ ...base, tipo: 'fasi', pct: Math.max(0, Math.min(1, num(pr?.properties?.['Avanzamento fasi']) ?? 0)), sotto: v.ambito === 'Università' ? 'avanzamento delle fasi della tesi' : 'avanzamento delle fasi del progetto' });
    } else if (/passi/i.test(v.unita) && v.target) {
      const passi = PASSI[v.nome] || Array.from({ length: v.target }, (_, k) => `Passo ${k + 1}`);
      obiettivi.push({ ...base, tipo: 'passi', attuale: v.attuale || 0, target: v.target, passi, pct: (v.attuale || 0) / v.target });
    } else if (v.unita === 'kg') {
      const ini = pesi[0]?.kg, ult = pesi[pesi.length - 1]?.kg;
      const pct = ult != null && v.target ? (ini > v.target ? (ini - ult) / (ini - v.target) : 1) : 0;
      obiettivi.push({ ...base, tipo: 'peso', attuale: ult ?? null, target: v.target, unita: 'kg', pct: Math.max(0, Math.min(1, pct)) });
    } else {
      obiettivi.push({ ...base, tipo: 'valore', attuale: v.attuale || 0, target: v.target, unita: v.unita, pct: v.target ? Math.max(0, Math.min(1, (v.attuale || 0) / v.target)) : 0 });
    }
  }
  D.obiettivi = obiettivi;
  const kg = righe.find((v) => v.unita === 'kg');
  D.peso = { misure: pesi, target: kg?.target ?? null, scadenza: kg?.scadenza ?? null };
  console.log(`Vision ${D.vision.length}, obiettivi nel widget ${obiettivi.length}, pesate ${pesi.length}`);
} catch (e) { console.log('Obiettivi non leggibili:', e.message); }

// ---------- Crescita: libreria e nuovi contenuti ----------
D.crescita = { pratica: null, articoli: [], libreria: [], ...(vecchio.crescita || {}) };
try {
  D.crescita.libreria = (await query(RISORSE, { filter: { property: 'Percorso', select: { is_not_empty: true } } })).map((p) => { const q = p.properties;
    return { titolo: testo(q['Titolo']), tipo: sel(q['Tipo']), autore: testo(q['Autore o studio']), argomenti: multi(q['Argomenti']),
      percorso: sel(q['Percorso']), link: q['Link']?.url || null, note: o(testo(q['Note'])), idea: o(testo(q['Idea da applicare'])), url: pulito(p.id) };
  }).filter((x) => x.titolo);
  console.log(`Libreria: ${D.crescita.libreria.length}`);
} catch (e) { console.log('Note e risorse non leggibili:', e.message); }

const decode = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '’').replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&#039;/g, "'").trim();
async function feed(url, fonte, tipo, max = 5) {
  try {
    if (!url) return [];
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 widget-diario' } }); if (!r.ok) return [];
    const x = await r.text();
    const logo = (x.match(/<itunes:image[^>]*href="([^"]+)"/) || [])[1] || null;
    const voci = x.split(/<item>|<item |<entry>/).slice(1, max + 1);
    return voci.map((v) => ({ titolo: decode((v.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''),
      link: decode((v.match(/<link>([\s\S]*?)<\/link>/) || v.match(/<link[^>]*href="([^"]+)"/) || v.match(/<enclosure[^>]*url="([^"]+)"/) || [])[1] || ''),
      data: new Date((v.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || v.match(/<published>([\s\S]*?)<\/published>/) || [])[1] || Date.now()).toISOString().slice(0, 10),
      img: (v.match(/<itunes:image[^>]*href="([^"]+)"/) || v.match(/<media:thumbnail[^>]*url="([^"]+)"/) || [])[1] || logo,
      fonte, tipo })).filter((a) => a.titolo && a.link);
  } catch { return []; }
}
const podcastFeed = async (q) => { try { const r = await fetch(/^\d+$/.test(q) ? `https://itunes.apple.com/lookup?id=${q}` : `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=podcast&country=it&limit=1`); const j = await r.json(); return j.results?.[0]?.feedUrl || null; } catch { return null; } };
const ytFeed = async (handle) => { try { const r = await fetch(`https://www.youtube.com/@${handle}`, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'it' } }); const t = await r.text(); const id = (t.match(/"(?:channelId|externalId)":"(UC[\w-]{22})"/) || [])[1]; return id ? `https://www.youtube.com/feeds/videos.xml?channel_id=${id}` : null; } catch { return null; } };
// Canali seguiti: al massimo 2 novità per fonte, poi le più recenti
const fonti = [
  feed('https://www.youtube.com/feeds/videos.xml?channel_id=UCpwi0qXsFM5GIhDWYSkUBOw', 'EfficaceMente', 'Video', 2),
  feed('https://www.efficacemente.com/feed/', 'EfficaceMente', 'Articolo', 1),
  ytFeed('virginiagambardella').then((u) => feed(u, 'Virginia Gambardella', 'Video', 2)),
  podcastFeed('1518862081').then((u) => feed(u, 'Made IT', 'Podcast', 2)),
  podcastFeed('Dear Alice Alice Bush').then((u) => feed(u, 'Dear Alice', 'Podcast', 2)),
];
const nuovi = (await Promise.all(fonti)).flat();
if (nuovi.length) D.crescita.articoli = nuovi.sort((a, b) => b.data.localeCompare(a.data)).slice(0, 8);
console.log('Novità canali:', [...new Set(nuovi.map((a) => a.fonte))].join(', '));

// ---------- Salute e allenamenti (Attività con Tipo «Salute») ----------
try {
  const TZR = 'Europe/Rome', loc = (w) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZR, dateStyle: 'short', timeStyle: 'short' }).format(new Date(w));
  const da = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  D.salute = (await query('433e3aad-a8e0-819a-be55-000bd136f8f0', { filter: { and: [{ property: 'Tipo', select: { equals: 'Salute' } }, { property: 'Quando', date: { on_or_after: da } }] }, sorts: [{ property: 'Quando', direction: 'ascending' }] }))
    .map((p) => { const q = p.properties, w = q['Quando']?.date; if (!w?.start) return null;
      const s = w.start.length > 10 ? loc(w.start) : w.start, e = w.end && w.end.length > 10 ? loc(w.end) : '';
      return { t: testo(q['Attività']), d: s.slice(0, 10), h: s.slice(11, 16), f: e.slice(11, 16), fatta: !!q['Fatta']?.checkbox, note: o(testo(q['Note'])) };
    }).filter(Boolean).slice(0, 40);
  D.link_attivita = 'https://www.notion.so/433e3aada8e08129a1c1f9bf2c43e084';
} catch (e) { console.log('Attività non leggibili:', e.message); }
D.link_risorse = 'https://www.notion.so/42ae3aada8e08149a3b0f300d5323470';

// ---------- Viaggi ----------
try {
  D.viaggi = { casa: { nome: 'Porto Torres', lat: 40.8346, lon: 8.3995 }, ...(vecchio.viaggi || {}),
    luoghi: (await query(CITTA)).map((p) => { const q = p.properties;
      return { nome: testo(q['City']), paese: sel(q['Country']) || testo(q['Country']), stato: sel(q['Status']), lat: num(q['Lat']), lon: num(q['Lon']),
        periodo: o(testo(q['Periodo'])), desiderio: o(sel(q['Desiderio'])), note: o(testo(q['Note'])),
        periodo_migliore: o(testo(q['Periodo migliore'])), durata: o(testo(q['Durata'])), vedere: o(testo(q['Da vedere'])), fare: o(testo(q['Da fare'])),
        itinerario: o(testo(q['Itinerario'])), idee: o(testo(q['Idee'])), da: q['From']?.date?.start?.slice(0, 10) || null,
        url: 'https://www.notion.so/' + pulito(p.id) };
    }).filter((l) => l.nome && l.lat != null && l.lon != null && ['Visited', 'To Visit'].includes(l.stato)) };
  console.log(`Città: ${D.viaggi.luoghi.length}`);
} catch (e) { console.log('Città non leggibili:', e.message); }

const confronta = (x) => JSON.stringify({ ...x, aggiornato: null });
if (confronta(D) === confronta(vecchio)) { console.log('personale.json: nessuna novità'); process.exit(0); }
D.aggiornato = new Date().toISOString();
writeFileSync('personale.json', JSON.stringify(D, null, 1) + '\n');
console.log('personale.json: aggiornato');
