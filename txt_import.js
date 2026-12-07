// TXT decoding and metadata helpers. No upload is performed until the manager confirms.
export function normalizeArabic(value) {
 return String(value ?? '').normalize('NFC').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/\s+/g,' ').trim().toLowerCase();
}
export function decodeTxt(buffer){
 const bytes=new Uint8Array(buffer);
 let text;
 if(bytes[0]===255&&bytes[1]===254)text=new TextDecoder('utf-16le',{fatal:true}).decode(bytes);
 else if(bytes[0]===254&&bytes[1]===255)text=new TextDecoder('utf-16be',{fatal:true}).decode(bytes);
 else{try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{text=new TextDecoder('windows-1256',{fatal:true}).decode(bytes)}}
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 if(!text.trim()||text.includes('\0')||text.includes('\uFFFD')||!/[\u0600-\u06ff]/.test(text))throw Error('ملف فارغ أو غير مقروء كنص عربي');
 if(new TextEncoder().encode(text).length>2097152)throw Error('حجم النص يتجاوز 2 ميجابايت');
 return text;
}
export function extractMetadata(text,filename){
 const cleanName=filename.replace(/\.txt$/i,'').replace(/_/g,' ').trim();
 const lines=text.split('\n').map(x=>x.trim()).filter(Boolean).slice(0,40);
 const startType=value=>normalizeArabic(value).replace(/^ال(?=قانون|قرار|مرسوم|لايحة|امر)/,'');
 const pattern=/(?:رقم\s*)?\(?\s*(\d{1,12})\s*\)?\s*(?:لسنة|لسنه|لعام|سنة)\s*\(?\s*(\d{4})\s*\)?/;
 const matchLine=lines.find(x=>/^(?:قانون|قرار|مرسوم|لايحة|امر)/.test(startType(x))&&pattern.test(normalizeArabic(x)));
 const heading=matchLine||cleanName;
 const match=normalizeArabic(heading).match(pattern)||normalizeArabic(cleanName).match(pattern);
 const n=startType(heading);
 const type=n.startsWith('قرار رئيس الجمهورية')?'قرار رئيس الجمهورية':n.startsWith('قرار رئيس مجلس الوزراء')?'قرار رئيس مجلس الوزراء':n.startsWith('قرار بقانون')?'قرار بقانون':n.startsWith('مرسوم بقانون')?'مرسوم بقانون':n.startsWith('قانون')?'قانون':n.startsWith('قرار')?'قرار':n.startsWith('مرسوم')?'مرسوم':n.startsWith('لايحة')?'لائحة':'تشريع';
 let title=heading;
 if(matchLine&&normalizeArabic(matchLine).endsWith(match?.[2]||'____')){
  const next=lines[lines.indexOf(matchLine)+1];if(next&&next.length<220&&!/^(مادة|المادة|رئيس|باسم|بعد الاطلاع)/.test(normalizeArabic(next)))title+=' '+next;
 }
 return {title:title.slice(0,500),legislation_type:type,law_number:match?.[1]||'',law_year:match?.[2]||''};
}
export function asCatalogueRecord(row){
 return {...row,source_name:'رفع يدوي TXT',publication_display:'ملف: '+row.file_name,source_url:'',review_status:'pending',legal_status:'غير متحقق',publish_ready:false,country:'EG',acquisition:'رفع يدوي'};
}
export function identity(r){
 const type=normalizeArabic(r.legislation_type).replace(/^ال(?=قانون$)/,''), num=normalizeArabic(r.law_number).replace(/^0+(?=\d)/,''),year=normalizeArabic(r.law_year);
 return type==='قانون'&&num&&year?'law:'+num+'/'+year:'';
}
export function fingerprint(r){return normalizeArabic(r.full_text);}
export function duplicateIndex(records){
 const hashes=new Set(), laws=new Set(), titles=new Set();
 function add(r){hashes.add(fingerprint(r));const key=identity(r);if(key)laws.add(key);const title=normalizeArabic(r.title);if(title)titles.add(title);}
 for(const r of records)add(r);
 return {add,reason(r){if(hashes.has(fingerprint(r)))return 'النص مكرر';if(identity(r)&&laws.has(identity(r)))return 'رقم القانون وسنته موجودان';if(titles.has(normalizeArabic(r.title)))return 'عنوان التشريع موجود';return '';}};
}
