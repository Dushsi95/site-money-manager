let directory=[];
const normalized=value=>String(value||"").trim().toLowerCase();
const workerCategories=people=>[...new Set(people.filter(p=>p.worker).map(p=>p.role).filter(Boolean))].sort();
const workerOptions=people=>workerCategories(people).map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
async function loadWorkers(){
  const people=await api("/api/borrowers");
  directory=people;
  const categories=byId("worker-category"),previous=categories.value;
  categories.innerHTML='<option value="">All categories</option>'+workerOptions(people);
  categories.value=workerCategories(people).includes(previous)?previous:"";
  renderWorkers();
}
function renderWorkers(){
  const query=normalized(byId("worker-search").value),category=byId("worker-category").value;
  const workers=directory.filter(p=>p.worker&&(!category||p.role===category)&&normalized([p.name,p.phone,p.role,p.id].join(" ")).includes(query));
  byId("worker-count").textContent=workers.length+" worker"+(workers.length===1?"":"s");
  byId("worker-list").innerHTML=workers.map(p=>`<tr>
    <td><strong>${escapeHtml(p.name)}</strong> <small class="muted">#${p.id}</small></td>
    <td><span class="pill pill-info">${escapeHtml(p.role)}</span></td>
    <td>${escapeHtml(p.phone||"—")}</td>
    <td><button class="btn btn-sm" onclick="editWorker(${p.id})">Edit</button>
    <button class="btn btn-sm" onclick="workerLoans(${p.id})">View borrower</button></td></tr>`).join("")||
    '<tr><td colspan="4" class="muted">No workers found. Add a worker or change your filters.</td></tr>';
}
async function workerLoans(id){
  byId("borrower-search").value="";
  switchPage("borrowers");
  await loadBorrowers();
  await selectBorrower(id);
}
async function editWorker(id=null){
  const people=await api("/api/borrowers");
  const person=people.find(p=>p.id===id);
  if(id&&!person)return showToast("This person is no longer available.",true);
  const existing=people.filter(p=>!p.worker);
  openModal(person?.worker?"Edit worker":"Add worker",`
    <form class="form-stack" id="worker-form">
    ${!id&&existing.length?`<label>Worker record<select id="worker-source"><option value="">Create new worker</option>${existing.map(p=>`<option value="${p.id}">Link borrower #${p.id} · ${escapeHtml(p.name)} ${escapeHtml(p.phone)}</option>`).join("")}</select></label>`:""}
    <label>Full name<input id="worker-name" required maxlength="100"></label>
    <label>Category<input id="worker-role" required list="worker-suggestions" maxlength="80" placeholder="Choose or type a category"></label>
    <datalist id="worker-suggestions">${workerOptions(people)}</datalist>
    <label>Phone (optional)<input type="tel" id="worker-phone"></label>
    <label>Notes (optional)<textarea id="worker-notes"></textarea></label>
    <div class="muted">This record is shared with Borrowers and Daily Advance. Saved sheets keep their original names and categories.</div>
    <div id="worker-error" role="alert" class="text-danger"></div>
    <button class="btn btn-primary">Save worker</button></form>`);
  let selected;
  function fill(p){
    selected=p;
    for(const key of ["name","role","phone","notes"])byId("worker-"+key).value=p?.[key]||"";
  }
  fill(person);
  if(byId("worker-source"))byId("worker-source").onchange=e=>fill(existing.find(p=>p.id===Number(e.target.value)));
  byId("worker-form").onsubmit=async e=>{
    e.preventDefault();
    const submit=e.currentTarget.querySelector("button");
    const body={worker:true};
    for(const key of ["name","role","phone","notes"])body[key]=byId("worker-"+key).value.trim();
    try{
      if(!body.name||!body.role)throw Error("Enter a name and category.");
      body.role=workerCategories(people).find(r=>normalized(r)===normalized(body.role))||body.role;
      const match=people.find(p=>p.id!==selected?.id&&normalized(p.name)===normalized(body.name));
      if(match&&!confirm("A record already exists for "+match.name+" (#"+match.id+"). Save this as a different person?"))return;
      submit.disabled=true;
      await api(selected?"/api/borrowers/"+selected.id:"/api/borrowers",{method:selected?"PUT":"POST",body:JSON.stringify(body)});
    }catch(err){byId("worker-error").textContent=err.message;submit.disabled=false;return}
    closeModal();showToast("Worker saved.");
    if(byId("page-workers").classList.contains("active"))await loadWorkers();
    else {
      await loadBorrowers();
      if(selected&&state.selectedBorrowerId===selected.id)await selectBorrower(selected.id);
    }
  };
}
function pickWorkers(workers,existing,onAdd){
  const picked=new Set();
  openModal("Add workers to sheet",`
    <div class="form-stack">
      <input id="pick-query" aria-label="Search workers" placeholder="Search by name, phone or category">
      <select id="pick-category" aria-label="Category"><option value="">All categories</option>${workerOptions(workers)}</select>
      <button class="btn btn-sm" id="pick-all">Select visible workers</button>
      <div id="pick-list"></div>
      <button class="btn btn-primary" id="pick-save" disabled>Add selected workers</button>
      <button class="btn" id="pick-manage">Worker Management</button>
    </div>`);
  const list=byId("pick-list"),save=byId("pick-save");
  let visible=[];
  function render(){
    const category=byId("pick-category").value,q=normalized(byId("pick-query").value);
    visible=workers.filter(p=>(!category||p.role===category)&&normalized([p.name,p.role,p.phone,p.id].join(" ")).includes(q));
    list.innerHTML=visible.map(p=>`<label class="pick-row"><input type="checkbox" value="${p.id}" ${existing.has(p.id)?"disabled checked":picked.has(p.id)?"checked":""}>
      <span><strong>${escapeHtml(p.name)}</strong> #${p.id}<br><small class="muted">${escapeHtml(p.role)} · ${existing.has(p.id)?"Already on sheet":escapeHtml(p.phone||"")}</small></span></label>`).join("")||'<p class="muted">No matching workers. Add workers in Worker Management.</p>';
    save.disabled=!picked.size;
    save.textContent="Add selected workers ("+picked.size+")";
  }
  list.onchange=e=>{const id=Number(e.target.value);if(e.target.checked)picked.add(id);else picked.delete(id);render()};
  byId("pick-query").oninput=byId("pick-category").onchange=render;
  byId("pick-all").onclick=()=>{visible.forEach(p=>{if(!existing.has(p.id))picked.add(p.id)});render()};
  byId("pick-manage").onclick=()=>{closeModal();switchPage("workers")};
  save.onclick=()=>{closeModal();onAdd(workers.filter(p=>picked.has(p.id)))};
  render();
}
