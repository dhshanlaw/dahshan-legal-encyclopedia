// TXT decoding and metadata helpers. No upload is performed until the manager confirms.
export function normalizeArabic(value) {
 return String(value ?? '').normalize('NFC').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/\s+/g,' ').trim().toLowerCase();
}
// Collapse a title that consists entirely of repeated copies; never modify the legal text.
export function cleanTitle(value){
 const original=String(value??'').trim();
 const words=original.split(/\s+/u);
 for(let n=1;n<=words.length/2;n++){
  if(words.length%n===0&&words.every((w,i)=>w===words[i%n]))return words.slice(0,n).join(' ');
 }
 return original;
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
 const startType=value=>normalizeArabic(value).replace(/^ال(?=قانون|قرار|مرسوم|لايحة|امر|حكم|طعن)/,'');
 const pattern=/(?:رقم\s*)?\(?\s*(\d{1,12})\s*\)?\s*(?:لسنة|لسنه|لعام|سنة)\s*\(?\s*(\d{4})\s*\)?/;
 const matchLine=lines.find(x=>/^(?:قانون|قرار|مرسوم|لايحة|امر|حكم|طعن)/.test(startType(x))&&pattern.test(normalizeArabic(x)));
 const heading=matchLine||cleanName;
 const match=normalizeArabic(heading).match(pattern)||normalizeArabic(cleanName).match(pattern);
 const n=startType(heading);
 const type=n.startsWith('قرار رئيس الجمهورية')?'قرار رئيس الجمهورية':n.startsWith('قرار رئيس مجلس الوزراء')?'قرار رئيس مجلس الوزراء':n.startsWith('قرار بقانون')?'قرار بقانون':n.startsWith('مرسوم بقانون')?'مرسوم بقانون':n.startsWith('قانون')?'قانون':/^(?:حكم|الحكم|طعن|الطعن)/.test(n)?'حكم قضائي':n.startsWith('قرار')?'قرار':n.startsWith('مرسوم')?'مرسوم':n.startsWith('لايحة')?'لائحة':'تشريع';
 let title=heading;
 if(matchLine&&normalizeArabic(matchLine).endsWith(match?.[2]||'____')){
  const next=lines[lines.indexOf(matchLine)+1];if(next&&next.length<220&&!/^(مادة|المادة|رئيس|باسم|بعد الاطلاع)/.test(normalizeArabic(next)))title+=' '+next;
 }
 return {title:cleanTitle(title).slice(0,500),legislation_type:type,law_number:match?.[1]||'',law_year:match?.[2]||normalizeArabic(heading).match(/(?:لسنة|لسنه|لعام|سنة)\s*(\d{4})/)?.[1]||''};
}
export function asCatalogueRecord(row){
 return {...row,title:cleanTitle(row.title),source_name:/\.xml(?:\s|$)/i.test(row.file_name)?'استيراد XML':'رفع يدوي TXT',publication_display:'ملف: '+row.file_name,source_url:'',review_status:'pending',legal_status:'غير متحقق',publish_ready:false,country:'EG',acquisition:'رفع يدوي'};
}
export const categories = ['القوانين','اللوائح والقرارات','الأحكام القضائية'];
export function categoryOf(r){
 const t=normalizeArabic(r.legislation_type);
 if(/حكم|احكام|قضائي|طعن/.test(t))return categories[2];
 if(/قانون|قوانين|دستور/.test(t))return categories[0];
 return categories[1];
}
export function applyCategory(r,category){
 if(!categories.includes(category))throw Error('اختر القسم');
 if(categoryOf(r)!==category)r.legislation_type=category===categories[0]?'قانون':category===categories[1]?'قرار / لائحة':'حكم قضائي';
 return r;
}
export function identity(r){
 const type=normalizeArabic(r.legislation_type).replace(/^ال(?=قانون$)/,''), num=normalizeArabic(r.law_number).replace(/^0+(?=\d)/,''),year=normalizeArabic(r.law_year);
 return type==='قانون'&&num&&year?'law:'+num+'/'+year:'';
}
export function fingerprint(r){return normalizeArabic(r.full_text);}
export function duplicateIndex(records){
 const hashes=new Set(), laws=new Set(), titles=new Set();
 function add(r){if(r.full_text)hashes.add(fingerprint(r));const key=identity(r);if(key)laws.add(key);const title=categoryOf(r)+':'+normalizeArabic(cleanTitle(r.title));if(title)titles.add(title);}
 for(const r of records)add(r);
 return {add,reason(r){if(r.full_text&&hashes.has(fingerprint(r)))return 'النص مكرر';if(identity(r)&&laws.has(identity(r)))return 'رقم القانون وسنته موجودان';if(categoryOf(r)===categories[0]&&titles.has(categoryOf(r)+':'+normalizeArabic(cleanTitle(r.title))))return 'عنوان التشريع موجود';return '';}};
}

// Blogger Atom exports contain one law per entry. HTML stays inert and only text is retained.
// Judicial case numbers and judicial years differ from calendar years.
export function judicialMetadata(title,labels=[]){
 const n=normalizeArabic(title);
 const numbered=n.match(/^(?:ال)?(?:دعوي|طعن|حكم|قضية|قضيه|منازعة|منازعه)\s*(?:رقم\s*)?(\d{1,12})\s*(?:لسنة|لسنه|سنة)\s*(\d{1,4})(?:[\s-]|$)/);
 const judicial=!!numbered||/^(?:ال)?(?:حكم|طعن)(?:\s|$)/.test(n)||labels.some(label=>/احكام (?:محاكم|المحكمة)|احكام قضائية/.test(normalizeArabic(label)));
 if(!judicial)return null;
 const date=n.match(/(?:^|[\s-])(?:\d{1,2})[-/](?:\d{1,2})[-/](\d{4})(?:\s|$)/);
 return {legislation_type:'حكم قضائي',law_number:numbered?.[1]||'',law_year:date?.[1]||''};
}
export function parseBloggerXml(xml, filename) {
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('لا تُقبل تعريفات الكيانات الخارجية في XML');
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 const ns='http://www.w3.org/2005/Atom';
 if(doc.getElementsByTagName('parsererror').length||doc.documentElement.localName!=='feed'||doc.documentElement.namespaceURI!==ns)throw Error('ملف XML غير صالح أو ليس ملف تصدير Atom/Blogger');
 const entries=Array.from(doc.documentElement.children).filter(e=>e.localName==='entry'&&e.namespaceURI===ns);
 if(!entries.length)throw Error('لا توجد سجلات في الملف');
 if(entries.length>10000)throw Error('الحد الأقصى 10000 سجل لكل ملف XML');
 const read=(entry,tag)=>Array.from(entry.children).find(e=>e.localName===tag&&e.namespaceURI===ns)?.textContent?.trim()||'';
 return entries.map((entry,i)=>{
  const name=filename+' — '+(i+1), title=cleanTitle(read(entry,'title'));
  try{
   const categories=Array.from(entry.children).filter(e=>e.localName==='category').map(e=>e.getAttribute('term')||'');
   const kinds=categories.filter(c=>c.includes('/kind#'));
   if(kinds.length&&!kinds.some(c=>c.endsWith('/kind#post')))throw Error('تم استبعاد سجل غير منشور تشريعي');
   const meta=extractMetadata(title,title);const judicial=judicialMetadata(title,categories);if(judicial)Object.assign(meta,judicial);
   const normalizedTitle=normalizeArabic(title);
   if(!title||(!judicial&&!/^(?:ال)?(?:قانون|قرار|مرسوم|لايحة|امر|حكم|طعن|دستور)(?:\s|$)/.test(normalizedTitle)))throw Error('العنوان لا يدل على تشريع — تم استبعاده');
   const raw=read(entry,'content');
   if(!raw)throw Error('لا يوجد نص للتشريع');
   const template=document.createElement('template');
   template.innerHTML=raw;
   const root=template.content;
   root.querySelectorAll('script,style,noscript,iframe,object,embed,svg,form,template').forEach(e=>e.remove());
   // Remove the catalogue metadata above the explicit law body, without changing the law.
   const bodyHeading=Array.from(root.querySelectorAll('h1,h2,h3,h4')).find(e=>/^نص (?:القانون|التشريع|القرار)$/.test(normalizeArabic(e.textContent)));
   if(bodyHeading){
    const range=document.createRange();range.setStartAfter(bodyHeading);range.setEnd(root,root.childNodes.length);
    const clone=range.cloneContents();root.replaceChildren(clone);
   }
   const parts=[];
   function walk(node){
    if(node.nodeType===3){parts.push(node.nodeValue);return}
    if(node.nodeType!==1&&node.nodeType!==11)return;
    const block=/^(P|DIV|H[1-6]|LI|TR|TABLE|SECTION|ARTICLE|BLOCKQUOTE|PRE|HR|BR)$/i.test(node.nodeName);
    if(block)parts.push('\n');
    for(const child of node.childNodes)walk(child);
    if(block)parts.push('\n');else if(/^(TD|TH)$/i.test(node.nodeName))parts.push(' | ');
   }
   walk(root);
   const text=parts.join('').replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').split('\n').map(l=>l.trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim();
   if(!text||!/[\u0600-\u06ff]/.test(text)||text.includes('\uFFFD'))throw Error('نص التشريع فارغ أو غير مقروء');
   if(new TextEncoder().encode(text).length>2097152)throw Error('نص التشريع يتجاوز 2 ميجابايت');
   if(normalizedTitle.startsWith('دستور'))meta.legislation_type='دستور';
   return {name,record:{...meta,title:cleanTitle(title).slice(0,500),full_text:text,file_name:(filename.slice(0,230)+' — '+(i+1)).slice(0,255)}};
  }catch(e){return {name: title ? name+' — '+title : name,error:e.message}}
 });
}
