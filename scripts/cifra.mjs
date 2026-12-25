// Cifra e decifra i dati privati dei widget (finanze, FedeVault).
// Su GitHub restano solo i file *.enc.json, leggibili solo con la password dei widget.
// Uso: node scripts/cifra.mjs apri finanze fedevault   (enc -> json in chiaro, solo nel runner)
//      node scripts/cifra.mjs chiudi finanze fedevault (json in chiaro -> enc, poi cancella il chiaro)
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { pbkdf2Sync, randomBytes, createCipheriv, createDecipheriv, createHmac } from 'node:crypto';

const PW = process.env.WIDGET_PASSWORD;
const [modo, ...nomi] = process.argv.slice(2);
if (!PW) { console.log('WIDGET_PASSWORD non impostata: dati privati saltati'); process.exit(0); }
const K = pbkdf2Sync(PW, 'diario-di-bordo/widget/v1', 210000, 32, 'sha256');
const hmac = (s) => createHmac('sha256', K).update(s).digest('base64');

for (const n of nomi) {
  const chiaro = `${n}.json`, enc = `${n}.enc.json`;
  if (modo === 'apri') {
    if (!existsSync(enc)) { console.log(`${enc}: non c'è ancora`); continue; }
    try {
      const e = JSON.parse(readFileSync(enc, 'utf8'));
      const d = createDecipheriv('aes-256-gcm', K, Buffer.from(e.iv, 'base64'));
      const ct = Buffer.from(e.ct, 'base64');
      d.setAuthTag(ct.subarray(ct.length - 16));
      writeFileSync(chiaro, Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]));
      console.log(`${enc}: aperto`);
    } catch { console.log(`${enc}: non si apre (password cambiata?), si riparte da zero`); }
  } else if (modo === 'chiudi') {
    if (!existsSync(chiaro)) { console.log(`${chiaro}: assente`); continue; }
    const testo = readFileSync(chiaro, 'utf8');
    rmSync(chiaro);
    let vecchio = null;
    try { vecchio = JSON.parse(readFileSync(enc, 'utf8')); } catch {}
    const h = hmac(testo);
    if (vecchio && vecchio.h === h) { console.log(`${enc}: nessuna novità`); continue; }
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', K, iv);
    const ct = Buffer.concat([c.update(testo), c.final(), c.getAuthTag()]);
    writeFileSync(enc, JSON.stringify({ v: 1, iv: iv.toString('base64'), ct: ct.toString('base64'), h }) + '\n');
    console.log(`${enc}: aggiornato`);
  }
}
