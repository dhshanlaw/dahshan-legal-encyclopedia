// Metadata only. Existing full-text files remain authoritative.
export async function readLightCatalogue(read,files){
 const index=await read('light_catalogue_manifest.json');
 if(index.version!==1||JSON.stringify(index.files)!==JSON.stringify(files)||!Array.isArray(index.parts)||!index.parts.every(p=>/^light_catalogue_\d{3,}\.json$/.test(p)))throw Error('INDEX_OUTDATED');
 const parts=await Promise.all(index.parts.map(p=>read(p)));
 const rows=parts.flat();
 if(rows.length!==index.total||new Set(rows.map(r=>r.id)).size!==rows.length||!rows.every(r=>r.id&&files.includes(r.text_path)&&!('full_text' in r)))throw Error('INVALID_INDEX');
 return rows;
}
export async function mapLimited(items,fn,limit=6){
 const result=new Array(items.length);let cursor=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(cursor<items.length){const i=cursor++;result[i]=await fn(items[i])}}));
 return result;
}
