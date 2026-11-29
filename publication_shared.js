// Shared publication client. Uses only Supabase public/publishable key.
export async function createPublicationClient() {
  async function timedFetch(url,options={},ms=12000){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),ms);
    try{return await fetch(url,{...options,signal:controller.signal});}
    finally{clearTimeout(timer);}
  }
  const c=await timedFetch('publication_config.json?v=shared-20261129-3',{cache:'no-store'}).then(r=>r.ok?r.json():null);
  if(!c?.url||!c?.publishableKey) return null;
  const base=new URL(c.url);
  if(base.protocol!=='https:') throw Error('Invalid shared database URL');
  const root=base.origin, key=c.publishableKey;
  let session=null;
  const headers=(auth=false)=>({
    apikey:key,'Content-Type':'application/json',
    ...(auth&&session?.access_token?{Authorization:'Bearer '+session.access_token}:{})
  });
  async function req(path,opts={}) {
    const {auth=false,...init}=opts;
    const r=await timedFetch(root+path,{...init,cache:'no-store',headers:{...headers(auth),...init.headers}});
    if(!r.ok){if(auth&&r.status===401)session=null;throw Error('HTTP '+r.status);}
    const body=await r.text();return body?JSON.parse(body):null;
  }
  return {
    get signedIn(){return !!session?.access_token && Date.now()<session.expiresAt;},
    async login(email,password){
      const s=await req('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password})});
      if(!s?.access_token)throw Error('Login failed');
      session={access_token:s.access_token,expiresAt:Date.now()+1000*(s.expires_in||3600)-5000};
    },
    logout(){session=null;},
    async read(){
      const ids=[];
      for(let offset=0;;offset+=500){
        const rows=await req('/rest/v1/publication_state?select=legislation_id&published=eq.true&order=legislation_id.asc&limit=500&offset='+offset);
        if(!Array.isArray(rows))throw Error('Invalid state');
        ids.push(...rows.map(r=>r.legislation_id));
        if(rows.length<500)break;
      }
      return ids;
    },
    async set(id,value){
      if(!this.signedIn)throw Error('Login required');
      return req('/rest/v1/publication_state?on_conflict=legislation_id',{auth:true,method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({legislation_id:id,published:value})});
    },
    async importLegacy(ids){
      if(!this.signedIn)throw Error('Login required');
      return req('/rest/v1/publication_state?on_conflict=legislation_id',{auth:true,method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(ids.map(id=>({legislation_id:id,published:true})))});
    }
  };
}
