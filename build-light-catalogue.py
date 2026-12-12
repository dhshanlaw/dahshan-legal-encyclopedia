"""Regenerate metadata-only index whenever the original manifest or source records change."""
import json
from pathlib import Path
root=Path(__file__).resolve().parent
files=json.loads((root/'legislation_manifest.json').read_text())
keys='id title law_number law_year legislation_type publication_display publication source_name source_url publish_ready duplicate_of duplicate_reason official_copy_url publication_date_iso legal_status review_status'.split()
rows=[]
for f in files:
    for r in json.loads((root/f).read_text()):
        assert r['id'] and r['full_text']
        rows.append({**{k:r[k] for k in keys if k in r and r[k] not in (None,'')},'text_path':f})
assert len({r['id'] for r in rows})==len(rows)
def write(name,obj):
    (root/name).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
parts=[]
for n,i in enumerate(range(0,len(rows),80)):
    name=f'light_catalogue_{n:03}.json';write(name,rows[i:i+80]);parts.append(name)
write('light_catalogue_manifest.json',{'version':1,'files':files,'parts':parts,'total':len(rows)})
