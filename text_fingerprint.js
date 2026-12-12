// Compatibility with PostgreSQL md5(regexp_replace(btrim(full_text), '[[:space:]]+', ' ', 'g')).
// MD5 is used solely for duplicate detection, not security.
const roundConstants=Array.from({length:64},(_,i)=>Math.floor(Math.abs(Math.sin(i+1))*4294967296)|0);
export function databaseFingerprint(value){
 const bytes=new TextEncoder().encode(String(value??'').replace(/^ +| +$/g,'').replace(/\s+/gu,' '));
 const len=bytes.length, n=Math.ceil((len+9)/64)*64, buf=new Uint8Array(n);buf.set(bytes);buf[len]=128;
 const dv=new DataView(buf.buffer);dv.setUint32(n-8,(len*8)>>>0,true);dv.setUint32(n-4,Math.floor(len/0x20000000),true);
 let a0=0x67452301,b0=0xefcdab89,c0=0x98badcfe,d0=0x10325476;
 const shifts=[7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
 for(let o=0;o<n;o+=64){let a=a0,b=b0,c=c0,d=d0;
  for(let i=0;i<64;i++){let f,g;if(i<16){f=(b&c)|(~b&d);g=i}else if(i<32){f=(d&b)|(~d&c);g=(5*i+1)%16}else if(i<48){f=b^c^d;g=(3*i+5)%16}else{f=c^(b|~d);g=(7*i)%16}
   const k=roundConstants[i],t=(a+f+k+dv.getUint32(o+g*4,true))|0,s=shifts[(i>>4)*4+i%4];const prev=d;d=c;c=b;b=(b+((t<<s)|(t>>>(32-s))))|0;a=prev
  }a0=(a0+a)|0;b0=(b0+b)|0;c0=(c0+c)|0;d0=(d0+d)|0
 }
 const out=new DataView(new ArrayBuffer(16));[a0,b0,c0,d0].forEach((v,i)=>out.setUint32(i*4,v>>>0,true));return Array.from(new Uint8Array(out.buffer),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function normalizedFingerprint(text,normalize){
 const bytes=new TextEncoder().encode(normalize(text));const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
