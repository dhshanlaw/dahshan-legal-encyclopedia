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
  const sessionKey='dahshan.encyclopedia.session.v2';
  const clearSession=()=>{session=null;try{sessionStorage.removeItem(sessionKey)}catch{}};
  const saveSession=()=>{try{sessionStorage.setItem(sessionKey,JSON.stringify({access_token:session.access_token,expiresAt:session.expiresAt,userId:session.userId}))}catch{}};
  const headers=(auth=false)=>({
    apikey:key,'Content-Type':'application/json',
    ...(auth&&session?.access_token?{Authorization:'Bearer '+session.access_token}:{})
  });
  async function req(path,opts={}) {
    const {auth=false,...init}=opts;
    const r=await timedFetch(root+path,{...init,cache:'no-store',headers:{...headers(auth),...init.headers}});
    if(!r.ok){const err=await r.json().catch(()=>null);if(auth&&r.status===401)clearSession();throw Error(err?.message||'HTTP '+r.status);}
    const body=await r.text();return body?JSON.parse(body):null;
  }
  // Read-only real-time notifications; REST remains the source of truth.
  // No staff access token is sent to this public-read subscription.
  function subscribe(onChange,onStatus=()=>{}){
    let socket=null,heartbeat=null,reconnect=null,joinTimeout=null,stopped=false,ref=0,joined=false,retries=0,pendingHeartbeat=null;
    const topic='realtime:dahshan-publication-state';
    const report=status=>{try{onStatus(status)}catch{}};
    const changed=()=>{try{onChange()}catch{}};
    function cleanup(){clearInterval(heartbeat);clearTimeout(joinTimeout);heartbeat=null;joinTimeout=null;pendingHeartbeat=null;joined=false}
    function connect(){
      if(stopped||typeof WebSocket==='undefined')return;
      report('connecting');
      const wsURL=new URL('/realtime/v1/websocket',root);wsURL.protocol='wss:';wsURL.searchParams.set('apikey',key);wsURL.searchParams.set('vsn','1.0.0');
      try{socket=new WebSocket(wsURL.toString())}catch{schedule();return}
      const ws=socket;
      let joinRef=null;
      function send(t,event,payload,join_ref=null){if(ws.readyState!==1)return null;const id=String(++ref);ws.send(JSON.stringify({topic:t,event,payload,ref:id,join_ref}));return id}
      ws.onopen=()=>{
        joinRef=String(ref+1);
        send(topic,'phx_join',{config:{broadcast:{ack:false,self:false},presence:{enabled:false},postgres_changes:[{event:'*',schema:'public',table:'publication_state'}],private:false}},joinRef);
        joinTimeout=setTimeout(()=>{if(!joined)ws.close()},12000);
        heartbeat=setInterval(()=>{if(pendingHeartbeat){ws.close();return}pendingHeartbeat=send('phoenix','heartbeat',{})},20000);
      };
      ws.onmessage=e=>{
        if(ws!==socket||stopped)return;let m;try{m=JSON.parse(e.data)}catch{return}
        if(m.topic==='phoenix'&&m.event==='phx_reply'&&m.ref===pendingHeartbeat){pendingHeartbeat=null;return}
        if(m.topic!==topic)return;
        if(m.event==='phx_reply'&&m.ref===joinRef){if(m.payload?.status!=='ok'){ws.close();return}clearTimeout(joinTimeout);joined=true;retries=0;report('live');changed();return}
        if(m.event==='postgres_changes'&&m.payload?.data?.schema==='public'&&m.payload?.data?.table==='publication_state')changed();
        if(m.event==='phx_error'||m.event==='phx_close'||(m.event==='system'&&m.payload?.status==='error'))ws.close();
      };
      ws.onerror=()=>{try{ws.close()}catch{}};
      ws.onclose=()=>{if(ws!==socket)return;cleanup();socket=null;report('offline');schedule()};
    }
    function schedule(){if(stopped)return;clearTimeout(reconnect);reconnect=setTimeout(connect,Math.min(30000,1000*2**Math.min(retries++,5)))}
    connect();
    return ()=>{stopped=true;clearTimeout(reconnect);cleanup();if(socket)socket.close()};
  }
  async function verifyProfile(){if(!session?.userId||!session?.access_token||Date.now()>=session.expiresAt)throw Error('Session expired');const rows=await req('/rest/v1/profiles?select=id,role,active&id=eq.'+encodeURIComponent(session.userId),{auth:true});const profile=rows?.[0];if(!profile?.active||!['admin','lawyer'].includes(profile.role))throw Error('STAFF_REQUIRED');session.role=profile.role;}
  try{const saved=JSON.parse(sessionStorage.getItem(sessionKey)||'null');if(saved){session=saved;await verifyProfile()}}catch{clearSession()}
  return {
    subscribe,
    get signedIn(){if(!session?.access_token||Date.now()>=session.expiresAt)return false;try{return JSON.parse(sessionStorage.getItem(sessionKey)||'null')?.access_token===session.access_token}catch{return true}},
    get userId(){return this.signedIn?session.userId:null;},
    get isAdmin(){return this.signedIn&&session.role==='admin';},
    async login(email,password){
      const s=await req('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password})});
      if(!s?.access_token)throw Error('Login failed');
      session={access_token:s.access_token,expiresAt:Date.now()+1000*(s.expires_in||3600)-5000,userId:s.user?.id};
      try{await verifyProfile();saveSession()}catch(e){clearSession();throw e;}
    },
    logout(){clearSession();},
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
    async readTxtImports(metadataOnly=false){
      if(!this.signedIn)throw Error('Login required');
      const result=[],pageSize=metadataOnly?500:25,fields='id,title,legislation_type,law_number,law_year,file_name,imported_at,text_fingerprint'+(metadataOnly?'':',full_text');
      for(let offset=0;;offset+=pageSize){
        const rows=await req('/rest/v1/encyclopedia_txt_imports?select='+fields+'&order=imported_at.asc,id.asc&limit='+pageSize+'&offset='+offset,{auth:true});
        if(!Array.isArray(rows))throw Error('Invalid imported catalogue');
        result.push(...rows);if(rows.length<pageSize)break;
      }
      return result;
    },
    async readTxtRecord(id){
      if(!this.signedIn)throw Error('Login required');
      const rows=await req('/rest/v1/encyclopedia_txt_imports?select=id,title,legislation_type,law_number,law_year,full_text,file_name,imported_at&id=eq.'+encodeURIComponent(id),{auth:true});
      if(!Array.isArray(rows)||rows.length!==1||!rows[0].full_text)throw Error('Missing text');
      return rows[0];
    },
    async insertTxt(record){
      if(!this.isAdmin)throw Error('ADMIN_REQUIRED');
      return req('/rest/v1/encyclopedia_txt_imports?select=id,title,legislation_type,law_number,law_year,full_text,file_name,imported_at,text_fingerprint',{auth:true,method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(record)});
    },
    async readAutoQueue(queue='encyclopedia_auto_queue'){
      if(!['encyclopedia_auto_queue','encyclopedia_judgment_queue'].includes(queue))throw Error('Invalid queue');
      if(!this.isAdmin)throw Error('ADMIN_REQUIRED');
      const result=[];
      for(let offset=0;;offset+=500){
        const rows=await req('/rest/v1/'+queue+'?select=legislation_id,title,legislation_type,law_number,law_year,imported_at,state,blogger_url,note,updated_at,published_at&order=imported_at.desc.nullslast,legislation_id.asc&limit=500&offset='+offset,{auth:true});
        if(!Array.isArray(rows))throw Error('Invalid automation queue');
        result.push(...rows);if(rows.length<500)break;
      }
      return result;
    },
    async readStaffStats(){
      if(!this.signedIn)throw Error('Login required');
      return req('/rest/v1/rpc/encyclopedia_staff_publication_stats',{auth:true,method:'POST',body:'{}'});
    },
    async readWork(){
      if(!this.signedIn)return [];
      const result=[];
      for(let offset=0;;offset+=500){const rows=await req('/rest/v1/encyclopedia_work?select=legislation_id,owner_id,owner_name,started_at,expires_at,publisher_id,publisher_name,published_at&order=legislation_id.asc&limit=500&offset='+offset,{auth:true});if(!Array.isArray(rows))throw Error('Invalid work state');result.push(...rows);if(rows.length<500)break;}
      return result;
    },
    async workAction(id,action){if(!this.signedIn)throw Error('Login required');return req('/rest/v1/rpc/encyclopedia_work_action',{auth:true,method:'POST',body:JSON.stringify({p_id:id,p_action:action})});},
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
