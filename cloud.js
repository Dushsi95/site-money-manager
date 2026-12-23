const sessionKey="site-money-manager-auth-v1";
const passwordSetup=["invite","recovery"].includes(new URLSearchParams(location.hash.slice(1)).get("type"));
const remember=document.createElement("input");
remember.type="checkbox";
remember.id="stay-signed-in";
remember.style.cssText="width:18px;height:18px;min-height:18px;margin:0;accent-color:#2563eb";
const rememberLabel=document.createElement("label");
rememberLabel.style.cssText="display:flex;align-items:center;gap:9px;font-size:14px;cursor:pointer";
rememberLabel.append(remember,"Stay signed in on this device");
document.getElementById("login-password").after(rememberLabel);

// The default session stays in memory, including while accepting an invitation.
const temporary=new Map();
let persistent=!passwordSetup;
async function deviceStorage(){
  try{
    const store=window.localStorage;
    if(store){
      const key=sessionKey+"-check";
      store.setItem(key,"1");
      const ok=store.getItem(key)==="1";
      store.removeItem(key);
      if(ok)return store;
    }
  }catch{}
  // Android WebViewer may disable DOM storage independently of IndexedDB.
  return new Promise(resolve=>{
    const request=window.indexedDB.open("site-manager-auth",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("session");
    request.onerror=request.onblocked=()=>resolve(null);
    request.onsuccess=()=>{
      const connection=request.result;
      function run(method,...args){
        return new Promise((done,fail)=>{
          const tx=connection.transaction("session",method==="get"?"readonly":"readwrite");
          const op=tx.objectStore("session")[method](...args);
          tx.oncomplete=()=>done(op.result??null);
          tx.onabort=()=>fail(tx.error);
        });
      }
      resolve({getItem:k=>run("get",k),setItem:(k,v)=>run("put",v,k),removeItem:k=>run("delete",k)});
    };
  });
}
const device=deviceStorage().catch(()=>null);
function memoryOnly(){
  persistent=false;
  remember.checked=false;
  remember.disabled=true;
  rememberLabel.textContent="Device storage unavailable. Sign-in lasts until the app closes.";
  const message=document.getElementById("greeting");
  if(message)message.title=rememberLabel.textContent;
}
device.then(store=>{if(!store)memoryOnly()});
const sessionStore={
  async getItem(key){
    if(persistent){
      try{return await (await device)?.getItem(key)??null}catch{memoryOnly()}
    }
    return temporary.get(key)??null;
  },
  async setItem(key,value){
    if(persistent){
      try{
        const store=await device;
        if(store)return await store.setItem(key,value);
      }catch{}
      memoryOnly();
    }
    temporary.set(key,value);
  },
  async removeItem(key){
    temporary.delete(key);
    if(persistent)await (await device)?.removeItem(key);
  }
};
async function chooseStorage(){
  const store=await device;
  persistent=remember.checked && !!store;
  if(!persistent && store && !passwordSetup)await store.removeItem(sessionKey);
}
const db = supabase.createClient("https://whjgmfobegiflwygwija.supabase.co","sb_publishable_7Q4ygYIQQlGA05JjAyK3Xw_xjvHaG6X",{
  auth:{persistSession:true, storage:sessionStore, storageKey:sessionKey, autoRefreshToken:true, detectSessionInUrl:true}
});
let revision=-1, busy=false, member;
const byId=id=>document.getElementById(id);
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function readBook(){
  const {data,error}=await db.from("shared_ledger").select("revision,data").eq("id",1).maybeSingle();
  if(error) throw error;
  if(!data) throw Error("This account has no access to the shared ledger.");
  if(data.revision===0) data.data=emptyBook();
  const b=data.data;
  if(!/^[\p{L}\p{Sc}. ]{1,12}$/u.test(b.settings.currency_symbol) ||
    [...b.loans,...b.repayments,...b.borrowers,...b.capital].some(x=>!Number.isSafeInteger(x.id)) ||
    b.repayments.some(x=>!Number.isSafeInteger(x.loan_id))) throw Error("Invalid ledger format.");
  return data;
}
async function api(url,options={}){
  const {pathname,searchParams:q}=new URL(url,location.origin);
  const [,,key,num]=pathname.split("/");
  const item=JSON.parse(options.body||"{}");
  if(key==="auth"){
    const {error}=await db.auth.signInWithPassword({email:member.email,password:item.current_password});
    if(error) throw error;
    const result=await db.auth.updateUser({password:item.new_password});
    if(result.error) throw result.error;
    return;
  }
  if(options.method){
    if(busy) throw Error("A save is in progress.");
    busy=true;
    try{
      const row=await readBook();
      if(row.revision!==revision) throw Error("The ledger changed. Reopen this page and check the latest entries.");
      change(row.data,key,Number(num),options.method,item,todayISO());
      const {data,error}=await db.from("shared_ledger").update({data:row.data,revision:revision+1})
        .eq("id",1).eq("revision",revision).select("revision").maybeSingle();
      if(error) throw error;
      if(!data) throw Error("Another edit was saved. Refresh before retrying.");
      revision=data.revision;
    } finally {busy=false}
    return;
  }
  const row=await readBook();
  revision=Math.max(row.revision,revision);
  const result=reports(row.data,todayISO())[key];
  if(!Array.isArray(result)) return result;
  const matches=(filter,v)=>!q.get(filter)||q.get(filter)==="All"||q.get(filter)===String(v);
  return result.filter(x=>matches("entry_type",x.entry_type)&&matches("status",x.status)&&matches("lender",x.lender_name)
    &&matches("borrower_id",x.borrower_id)&&[x.name,x.phone,x.role,x.borrower_name,x.notes,x.id].join(" ").toLowerCase().includes((q.get("search")||"").toLowerCase()));
}
async function downloadCsv(key){
  if(browserExport())return;
  const list=await api("/api/"+key);
  if(!list.length) return showToast("No entries to export.");
  const columns=Object.keys(list[0]);
  const quote=v=>'"'+String(v??"").replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
  const csv=[columns,...list.map(x=>columns.map(k=>x[k]))].map(row=>row.map(v=>typeof v==="number"?v:quote(v)).join(",")).join("\r\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
  a.download=key+"-"+todayISO()+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
window.addEventListener("unhandledrejection",e=>showToast(e.reason.message||"Connection failed. Check entries before retrying.",true));
async function start(user){
  member=user;
  const {data,error}=await db.rpc("my_lender");
  if(error) throw error;
  if(!data) throw Error("This email is not authorized for this ledger.");
  state.currentUser=data;
  const admin=await db.rpc("site_admin");
  state.admin=!admin.error && admin.data===true;
  byId("team-admin").classList.toggle("hidden",!state.admin);
  byId("greeting").textContent="Welcome, "+data;
  updateUserHeader(data+(state.admin?" · Admin":""));
  const prefs=await api("/api/settings");
  state.currency=prefs.currency_symbol;
  state.threshold=prefs.low_cash_threshold;
  applyTheme(prefs.theme);
  switchPage("home");
  byId("login-password").value="";
  byId("app-shell").classList.remove("hidden");
  byId("login-screen").classList.add("hidden");

}
byId("login-form").onsubmit=async e=>{
  e.preventDefault();
  byId("login-error").textContent="Signing in…";
  try{
    await chooseStorage();
    const {data,error}=await db.auth.signInWithPassword({email:byId("login-username").value.trim(),password:byId("login-password").value});
    if(error) throw error;
    await start(data.user);
  }catch(err){byId("login-error").textContent=err.message}
};
byId("logout-btn").onclick=async()=>{if(window.flushAdvances && !(await window.flushAdvances()) && !confirm("Unsaved daily advances will be lost. Sign out anyway?"))return;try{await db.auth.signOut({scope:"local"})}finally{try{await sessionStore.removeItem(sessionKey)}finally{location.replace(location.pathname)}}};
async function initializeSession(){
  try{
    const {data,error}=await db.auth.getSession();
    if(error) throw error;
    if(!data.session){persistent=false;return;}
    if(!passwordSetup){
      remember.checked=true;
      return await start(data.session.user);
    }
    history.replaceState(null,"",location.pathname);
    byId("login-username").value=data.session.user.email;
    byId("login-username").readOnly=true;
    byId("login-password").minLength=8;
    byId("login-password").autocomplete="new-password";
    byId("login-password").placeholder="New password (8+ characters)";
    byId("login-form").querySelector("button").textContent="Set password and sign in";
    byId("login-form").onsubmit=async e=>{
      e.preventDefault();
      try{
        const result=await db.auth.updateUser({password:byId("login-password").value});
        if(result.error) throw result.error;
        const saved=temporary.get(sessionKey);
        await chooseStorage();
        if(persistent && saved) await sessionStore.setItem(sessionKey,saved);
        await start(result.data.user);
      }catch(err){byId("login-error").textContent=err.message}
    };
  }catch(err){byId("login-error").textContent=err.message}
}


