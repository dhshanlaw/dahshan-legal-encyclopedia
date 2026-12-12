import fs from 'node:fs';
import {createHash} from 'node:crypto';
const {normalizeArabic}=await import('data:text/javascript;base64,'+fs.readFileSync(new URL('./txt_import.js',import.meta.url)).toString('base64'));
const files=JSON.parse(fs.readFileSync('legislation_manifest.json'));
const verification=JSON.parse(fs.readFileSync('gazette_verification.json')).records;
const hashes={};
for(const path of files)for(const r of JSON.parse(fs.readFileSync(path))){const text=verification[r.id]?.full_text||r.full_text;hashes[r.id]=createHash('sha256').update(normalizeArabic(text)).digest('hex')}
fs.writeFileSync('text_fingerprints.json',JSON.stringify({files,hashes}));
