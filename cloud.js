const db = supabase.createClient("https://whjgmfobegiflwygwija.supabase.co","sb_publishable_7Q4ygYIQQlGA05JjAyK3Xw_xjvHaG6X",{
  auth:{persistSession:false, detectSessionInUrl:true}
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
  updateUserHeader(data);
  await loadDashboard();
  byId("login-password").value="";
  byId("app-shell").classList.remove("hidden");
  byId("login-screen").classList.add("hidden");
  await loadDashboard();
}
byId("login-form").onsubmit=async e=>{
  e.preventDefault();
  byId("login-error").textContent="Signing in…";
  try{
    const {data,error}=await db.auth.signInWithPassword({email:byId("login-username").value.trim(),password:byId("login-password").value});
    if(error) throw error;
    await start(data.user);
  }catch(err){byId("login-error").textContent=err.message}
};
byId("logout-btn").onclick=async()=>{try{await db.auth.signOut({scope:"local"})}finally{location.replace(location.pathname)}};
async function initializeSession(){
  try{
    const {data,error}=await db.auth.getSession();
    if(error) throw error;
    if(!data.session) return;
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
        await start(result.data.user);
      }catch(err){byId("login-error").textContent=err.message}
    };
  }catch(err){byId("login-error").textContent=err.message}
}

