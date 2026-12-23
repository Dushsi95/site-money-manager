let state = {
  currency: "Rs.",
  theme: "light",
  threshold: 5000,
  currentUser: "Dushyantha",
  borrowers: [],
  selectedBorrowerId: null,
  loans: [],
  cashflowChart: null,
  borrowersChart: null,
};

function fmt(amount) {
  const n = Number(amount || 0);
  const abs = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `-${state.currency} ${abs}` : `${state.currency} ${abs}`;
}

function todayISO() {
  return new Date().toLocaleDateString("sv-SE");
}

function pillHtml(label) {
  const map = {
    "Active": "pill-info",
    "Partially Paid": "pill-warning",
    "Overdue": "pill-danger",
    "Settled": "pill-success",
    "Capital In": "pill-success",
    "Repayment": "pill-success",
    "Capital Out": "pill-danger",
    "Loan Given": "pill-info",
  };
  return `<span class="pill ${map[label] || 'pill-neutral'}">${label}</span>`;
}

function showToast(msg, isErr = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.style.background = isErr ? "var(--danger-soft)" : "var(--success-soft)";
  el.style.color = isErr ? "var(--danger)" : "var(--success)";
  el.style.borderColor = isErr ? "var(--danger)" : "var(--success)";
  el.classList.remove("hidden");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

// --- Navigation ---
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchPage(btn.dataset.page));
});

document.getElementById("menu-toggle").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("open");
});

window.pettyDatabase=()=>db;
function switchPage(page) {
  if(page==="petty"&&!byId("petty-frame").getAttribute("src"))byId("petty-frame").src="./petty.html";
  if(typeof window.scrollTo==="function")window.scrollTo(0,0);
  const activeTab=["loans","borrowers","ledger"].includes(page)?"dashboard":page;
  document.querySelectorAll(".phone-tabs button").forEach(b=>b.setAttribute("aria-current",b.dataset.tab===activeTab?"page":"false"));
  if(page==="workers")loadWorkers();
  if(page==="advance") openAdvances();
  const money=["dashboard","borrowers","loans","ledger"].includes(page);
  byId("money-pages").classList.toggle("hidden",!money);
  byId("money-nav").classList.toggle("selected",money);
  byId("app-shell").classList.toggle("in-money",money);
  if(page==="settings" && state.admin) loadTeam();
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.page === page));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === `page-${page}`));
  const titles = {
    home:"Home",petty:"Petty Cash", workers:"Worker Management", advance:"Daily Advance", dashboard:"Money Manager",
    borrowers: "Borrowers",
    loans: "Loans & Repayments",
    ledger: "Money Ledger",
    settings: "Settings",
  };
  document.getElementById("page-title").textContent = titles[page] || "Dashboard";
  document.getElementById("sidebar").classList.remove("open");
  if (page === "dashboard") loadDashboard();
  if (page === "borrowers") loadBorrowers();
  if (page === "loans") loadLoans();
  if (page === "ledger") loadLedger();
  if (page === "settings") loadSettings();
}

// --- Theme & Auth ---
function applyTheme(theme) {
  state.theme = theme;
  document.body.classList.toggle("dark", theme === "dark");
  document.getElementById("theme-toggle").textContent = theme === "dark" ? "☀️ Light" : "🌙 Dark";
}

document.getElementById("theme-toggle").addEventListener("click", async () => {
  const next = state.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        currency_symbol: state.currency,
        theme: next,
        low_cash_threshold: state.threshold,
      }),
    });
  } catch (_) {}
});

function updateUserHeader(username) {
  const badge = document.getElementById("user-badge");
  badge.textContent = `👤 ${username}`;
  badge.classList.remove("hidden");
  document.getElementById("logout-btn").classList.remove("hidden");
}

async function loadDashboard() {
  const data = await api("/api/dashboard");
  const s = data.summary;
  const st = data.settings || {};
  state.currency = st.currency_symbol || "Rs.";
  state.threshold = Number(st.low_cash_threshold ?? 5000);
  applyTheme(st.theme || "light");

  const syncBadge = document.getElementById("sync-badge");
  if (data.cloud) {
    syncBadge.textContent = "☁️ CLOUD SYNCED";
    syncBadge.className = "pill pill-success";
  } else {
    syncBadge.textContent = "💾 LOCAL DB";
    syncBadge.className = "pill pill-neutral";
  }

  document.getElementById("sidebar-cash").textContent = `Cash: ${fmt(s.cash_on_hand)}`;
  document.getElementById("hero-cash-val").textContent = fmt(s.cash_on_hand);
  document.getElementById("hero-cash-sub").textContent =
    `Capital In: ${fmt(s.total_capital_in)} • Capital Out: ${fmt(s.total_capital_out)}`;

  const low = s.cash_on_hand < state.threshold;
  document.getElementById("low-cash-badge").classList.toggle("hidden", !low);
  const pill = document.getElementById("hero-status-pill");
  pill.textContent = low ? "LOW CASH" : "HEALTHY";
  pill.className = `pill ${low ? "pill-danger" : "pill-success"}`;

  const rec = s.total_lent > 0 ? Math.min(100, Math.round((s.total_repaid / s.total_lent) * 100)) : 0;
  document.getElementById("recovery-pct").textContent = `${rec}%`;
  document.getElementById("recovery-bar").style.width = `${rec}%`;

  const totalSplit = s.dushyantha_outstanding + s.hiruni_outstanding;
  const dPct = totalSplit > 0 ? Math.round((s.dushyantha_outstanding / totalSplit) * 100) : 50;
  document.getElementById("split-val").textContent =
    `D: ${fmt(s.dushyantha_outstanding)} | H: ${fmt(s.hiruni_outstanding)}`;
  document.getElementById("lender-bar").style.width = `${dPct}%`;

  document.getElementById("kpi-outstanding").textContent = fmt(s.total_outstanding);
  document.getElementById("kpi-outstanding-sub").textContent = `${s.active_loans_count} active loans`;
  document.getElementById("kpi-lent").textContent = fmt(s.total_lent);
  document.getElementById("kpi-lent-sub").textContent = `${s.borrowers_count} borrowers`;
  document.getElementById("kpi-repaid").textContent = fmt(s.total_repaid);
  document.getElementById("kpi-repaid-sub").textContent = `${s.settled_loans_count} settled loans`;
  document.getElementById("kpi-overdue").textContent = fmt(s.overdue_amount);
  document.getElementById("kpi-overdue-sub").textContent = `${s.overdue_count} overdue loans`;

  // Urgent table
  document.getElementById("dash-urgent-body").innerHTML = data.urgent_loans.map((l) => `
    <tr>
      <td>${escapeHtml(l.borrower_name)}</td>
      <td>${escapeHtml(l.lender_name)}</td>
      <td>${escapeHtml(l.due_date || "No due date")}</td>
      <td class="right">${fmt(l.remaining_balance)}</td>
      <td>${pillHtml(l.status)}</td>
      <td><button class="btn btn-sm btn-success" onclick="openRepayModal('loan', ${l.id}, ${l.remaining_balance})">Repay</button></td>
    </tr>
  `).join("") || `<tr><td colspan="6" class="muted">No open loans.</td></tr>`;

  // Recent ledger
  document.getElementById("dash-recent-body").innerHTML = data.recent_ledger.map((e) => `
    <tr>
      <td>${escapeHtml(e.entry_date)}</td>
      <td>${pillHtml(e.entry_type)}</td>
      <td>${escapeHtml(e.person_or_source)}</td>
      <td class="right" style="color:${e.signed_amount >= 0 ? 'var(--success)' : 'var(--danger)'}">${fmt(e.signed_amount)}</td>
      <td class="right">${fmt(e.running_balance)}</td>
    </tr>
  `).join("") || `<tr><td colspan="5" class="muted">No movements yet.</td></tr>`;

  if(window.Chart) renderCharts(data.monthly_cashflow, data.top_borrowers);
}

function renderCharts(monthly, topBorrowers) {
  if (typeof Chart === "undefined") return;
  if (state.cashflowChart) state.cashflowChart.destroy();
  if (state.borrowersChart) state.borrowersChart.destroy();

  state.cashflowChart = new Chart(document.getElementById("cashflow-chart"), {
    type: "bar",
    data: {
      labels: monthly.map((m) => m.label),
      datasets: [
        { label: "Lent Out", data: monthly.map((m) => m.lent_amount), backgroundColor: "#2563eb", borderRadius: 4 },
        { label: "Repaid", data: monthly.map((m) => m.repaid_amount), backgroundColor: "#16a34a", borderRadius: 4 },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  });

  state.borrowersChart = new Chart(document.getElementById("borrowers-chart"), {
    type: "bar",
    data: {
      labels: topBorrowers.map((b) => b.name),
      datasets: [{
        label: "Outstanding",
        data: topBorrowers.map((b) => b.outstanding_balance),
        backgroundColor: topBorrowers.map((b) => (b.overdue_loans_count > 0 ? "#dc2626" : "#2563eb")),
        borderRadius: 4,
      }],
    },
    options: { indexAxis: "y", responsive: true, maintainAspectRatio: false },
  });
}

// --- Borrowers ---
async function loadBorrowers() {
  const q = document.getElementById("borrower-search").value;
  state.borrowers = await api(`/api/borrowers?search=${encodeURIComponent(q)}`);
  document.getElementById("borrowers-body").innerHTML = state.borrowers.map((b) => `
    <tr class="${b.id === state.selectedBorrowerId ? 'selected' : ''}" onclick="selectBorrower(${b.id})">
      <td><strong>${escapeHtml(b.name)}</strong> ${b.worker?'<span class="pill pill-info">Worker</span>':""}</td>
      <td>${escapeHtml(b.phone || "")}</td>
      <td>${escapeHtml(b.role || "")}</td>
      <td class="right">${fmt(b.total_borrowed)}</td>
      <td class="right">${fmt(b.total_repaid)}</td>
      <td class="right">${fmt(b.outstanding_balance)}</td>
      <td>
        <button class="btn btn-sm" onclick="event.stopPropagation(); openBorrowerModal(${b.id})">Edit</button>
        ${b.worker?"":`<button class="btn btn-sm" onclick="event.stopPropagation();editWorker(${b.id})">Link as worker</button><button class="btn btn-sm btn-danger" onclick="event.stopPropagation();deleteBorrower(${b.id})">Del</button>`}
      </td>
    </tr>
  `).join("") || `<tr><td colspan="7" class="muted">No borrowers found.</td></tr>`;
}

async function selectBorrower(id) {
  if(window.matchMedia?.("(max-width:740px)").matches)byId("borrower-detail").scrollIntoView({behavior:"smooth"});
  state.selectedBorrowerId = id;
  const b = state.borrowers.find((x) => x.id === id);
  if (!b) return;
  document.getElementById("bd-name").textContent = b.name;
  document.getElementById("bd-meta").textContent = `${escapeHtml(b.role || "Worker")} | ${escapeHtml(b.phone || "No phone")}`;
  document.getElementById("bd-summary").textContent =
    `Borrowed: ${fmt(b.total_borrowed)} | Repaid: ${fmt(b.total_repaid)} | Outstanding: ${fmt(b.outstanding_balance)}`;
  const loans = await api(`/api/loans?borrower_id=${id}`);
  document.getElementById("bd-loans-body").innerHTML = loans.map((l) => `
    <tr>
      <td>${escapeHtml(l.loan_date)}</td>
      <td>${escapeHtml(l.lender_name)}</td>
      <td class="right">${fmt(l.amount)}</td>
      <td class="right">${fmt(l.remaining_balance)}</td>
      <td>${pillHtml(l.status)}</td>
    </tr>
  `).join("") || `<tr><td colspan="5" class="muted">No loans yet.</td></tr>`;
  loadBorrowers();
}

async function copyBorrowerStatement() {
  const b = state.borrowers.find((x) => x.id === state.selectedBorrowerId);
  if (!b) return showToast("Select a borrower first.", true);
  const text = `Site Money Statement — ${escapeHtml(b.name)}\nBorrowed: ${fmt(b.total_borrowed)}\nRepaid: ${fmt(b.total_repaid)}\nOutstanding: ${fmt(b.outstanding_balance)}`;
  await navigator.clipboard.writeText(text);
  showToast(`Copied statement for ${escapeHtml(b.name)}`);
}

function giveLoanToSelected() {
  if (!state.selectedBorrowerId) return showToast("Select a borrower first.", true);
  openLoanModal(state.selectedBorrowerId);
}

function repaySelectedBorrower() {
  const b = state.borrowers.find((x) => x.id === state.selectedBorrowerId);
  if (!b || b.outstanding_balance <= 0) return showToast("No outstanding balance for this borrower.", true);
  openRepayModal("borrower", b.id, b.outstanding_balance);
}

async function deleteBorrower(id) {
  if (!confirm("Delete this borrower?")) return;
  try {
    await api(`/api/borrowers/${id}`, { method: "DELETE" });
    showToast("Borrower deleted.");
    loadBorrowers();
  } catch (err) {
    showToast(err.message, true);
  }
}

// --- Loans & Repayments ---
async function loadLoans() {
  const q = document.getElementById("loan-search").value;
  const lender = document.getElementById("loan-lender-filter").value;
  const status = document.getElementById("loan-status-filter").value;
  const [loans, reps] = await Promise.all([
    api(`/api/loans?status=${encodeURIComponent(status)}&lender=${encodeURIComponent(lender)}&search=${encodeURIComponent(q)}`),
    api("/api/repayments"),
  ]);
  state.loans = loans;

  document.getElementById("loans-body").innerHTML = loans.map((l) => `
    <tr>
      <td>#${l.id}</td>
      <td>${escapeHtml(l.borrower_name)}</td>
      <td>${escapeHtml(l.lender_name)}</td>
      <td>${escapeHtml(l.loan_date)}</td>
      <td>${escapeHtml(l.due_date || "—")}</td>
      <td class="right">${fmt(l.amount)}</td>
      <td class="right">${fmt(l.repaid_amount)}</td>
      <td class="right">${fmt(l.remaining_balance)}</td>
      <td>${pillHtml(l.status)}</td>
      <td>
        ${l.remaining_balance > 0 ? `<button class="btn btn-sm btn-success" onclick="openRepayModal('loan', ${l.id}, ${l.remaining_balance})">Repay</button>` : ""}
        <button class="btn btn-sm btn-danger" onclick="deleteLoan(${l.id})">Del</button>
      </td>
    </tr>
  `).join("") || `<tr><td colspan="10" class="muted">No loans found.</td></tr>`;

  document.getElementById("repayments-body").innerHTML = reps.map((r) => `
    <tr>
      <td>#${r.id}</td>
      <td>${escapeHtml(r.repayment_date)}</td>
      <td>${escapeHtml(r.borrower_name)}</td>
      <td>#${r.loan_id}</td>
      <td>${escapeHtml(r.payment_method)}</td>
      <td class="right" style="color:var(--success)">${fmt(r.amount)}</td>
      <td><button class="btn btn-sm btn-danger" onclick="deleteRepayment(${r.id})">Del</button></td>
    </tr>
  `).join("") || `<tr><td colspan="7" class="muted">No repayments yet.</td></tr>`;
}

async function deleteLoan(id) {
  if (!confirm(`Delete Loan #${id}?`)) return;
  await api(`/api/loans/${id}`, { method: "DELETE" });
  showToast(`Loan #${id} deleted.`);
  loadLoans();
}

async function deleteRepayment(id) {
  if (!confirm(`Delete Repayment #${id}?`)) return;
  await api(`/api/repayments/${id}`, { method: "DELETE" });
  showToast(`Repayment #${id} deleted.`);
  loadLoans();
}

// --- Ledger ---
async function loadLedger() {
  const t = document.getElementById("ledger-type-filter").value;
  const rows = await api(`/api/ledger?entry_type=${encodeURIComponent(t)}`);
  document.getElementById("ledger-body").innerHTML = rows.map((e) => `
    <tr>
      <td>${escapeHtml(e.entry_date)}</td>
      <td>${pillHtml(e.entry_type)}</td>
      <td>${escapeHtml(e.person_or_source)}</td>
      <td class="right" style="color:${e.signed_amount >= 0 ? 'var(--success)' : 'var(--danger)'}">${fmt(e.signed_amount)}</td>
      <td class="right">${fmt(e.running_balance)}</td>
      <td>${escapeHtml(e.notes || "")}</td>
    </tr>
  `).join("") || `<tr><td colspan="6" class="muted">Ledger is empty.</td></tr>`;
}

// --- Settings ---
async function loadSettings() {
  const s = await api("/api/settings");
  document.getElementById("set-currency").value = s.currency_symbol;
  document.getElementById("set-theme").value = s.theme;
  document.getElementById("set-threshold").value = s.low_cash_threshold;
}

document.getElementById("settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    currency_symbol: document.getElementById("set-currency").value,
    theme: document.getElementById("set-theme").value,
    low_cash_threshold: Number(document.getElementById("set-threshold").value),
  };
  await api("/api/settings", { method: "PUT", body: JSON.stringify(payload) });
  applyTheme(payload.theme);
  showToast("Settings saved.");
});

document.getElementById("password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password: document.getElementById("pw-current").value,
        new_password: document.getElementById("pw-new").value,
      }),
    });
    document.getElementById("pw-current").value = "";
    document.getElementById("pw-new").value = "";
    showToast("Password updated successfully.");
  } catch (err) {
    showToast(err.message, true);
  }
});

// --- Modals ---
function openModal(title, html) {
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = html;
  document.getElementById("modal-backdrop").classList.remove("hidden");
}
function closeModal() {
  document.getElementById("modal-backdrop").classList.add("hidden");
}

function openBorrowerModal(id = null) {
  if(state.borrowers.find(p=>p.id===id)?.worker)return editWorker(id);
  const b = id ? state.borrowers.find((x) => x.id === id) : null;
  openModal(b ? "Edit Borrower" : "Add Borrower", `
    <form id="m-borrower" class="form-stack">
      <label>Name * <input id="mb-name" value="${escapeHtml(b ? b.name : '')}" required /></label>
      <label>Phone <input id="mb-phone" value="${escapeHtml(b ? b.phone : '')}" /></label>
      <label>Role <input id="mb-role" value="${escapeHtml(b ? b.role : '')}" /></label>
      <label>Notes <textarea id="mb-notes">${escapeHtml(b ? b.notes : '')}</textarea></label>
      <button type="submit" class="btn btn-primary">Save</button>
    </form>
  `);
  document.getElementById("m-borrower").onsubmit = async (e) => {
    e.preventDefault();
    const body = {
      name: document.getElementById("mb-name").value,
      phone: document.getElementById("mb-phone").value,
      role: document.getElementById("mb-role").value,
      notes: document.getElementById("mb-notes").value,
    };
    await api(b ? `/api/borrowers/${b.id}` : "/api/borrowers", {
      method: b ? "PUT" : "POST",
      body: JSON.stringify(body),
    });
    closeModal();
    showToast(b ? "Borrower updated." : "Borrower added.");
    loadBorrowers();
  };
}

async function openLoanModal(preBorrowerId = null) {
  const borrowers = await api("/api/borrowers");
  const opts = borrowers.map((b) =>
    `<option value="${b.id}" ${b.id === preBorrowerId ? 'selected' : ''}>${escapeHtml(b.name)} (${escapeHtml(b.role || 'Worker')})</option>`
  ).join("");
  openModal("Give Loan", `
    <form id="m-loan" class="form-stack">
      <label>Borrower * <select id="ml-b" required>${opts}</select></label>
      <label>Lent By * <select id="ml-lender">
        <option value="Dushyantha" ${state.currentUser === 'Dushyantha' ? 'selected' : ''}>Dushyantha</option>
        <option value="Hiruni" ${state.currentUser === 'Hiruni' ? 'selected' : ''}>Hiruni</option>
      </select></label>
      <label>Amount * <input type="number" step="0.01" min="0.01" id="ml-amt" required /></label>
      <label>Loan Date * <input type="date" id="ml-date" value="${todayISO()}" required /></label>
      <label>Due Date (optional) <input type="date" id="ml-due" /></label>
      <label>Notes <textarea id="ml-notes"></textarea></label>
      <button type="submit" class="btn btn-primary">Save Loan</button>
    </form>
  `);
  document.getElementById("m-loan").onsubmit = async (e) => {
    e.preventDefault();
    await api("/api/loans", {
      method: "POST",
      body: JSON.stringify({
        borrower_id: Number(document.getElementById("ml-b").value),
        lender_name: document.getElementById("ml-lender").value,
        amount: Number(document.getElementById("ml-amt").value),
        loan_date: document.getElementById("ml-date").value,
        due_date: document.getElementById("ml-due").value || null,
        notes: document.getElementById("ml-notes").value,
      }),
    });
    closeModal();
    showToast("Loan recorded.");
    refreshActivePage();
  };
}

async function openRepayModal(mode = "borrower", targetId = null, defaultAmt = "") {
  const borrowers = (await api("/api/borrowers")).filter((b) => b.outstanding_balance > 0);
  const loans = (await api("/api/loans")).filter((l) => l.remaining_balance > 0);
  const opts = [
    ...borrowers.map((b) => `<option value="borrower:${b.id}:${b.outstanding_balance}" ${mode === 'borrower' && targetId === b.id ? 'selected' : ''}>[Auto FIFO] ${escapeHtml(b.name)} (${fmt(b.outstanding_balance)})</option>`),
    ...loans.map((l) => `<option value="loan:${l.id}:${l.remaining_balance}" ${mode === 'loan' && targetId === l.id ? 'selected' : ''}>Loan #${l.id} — ${escapeHtml(l.borrower_name)} (${fmt(l.remaining_balance)})</option>`),
  ].join("");
  openModal("Record Repayment", `
    <form id="m-repay" class="form-stack">
      <label>Target * <select id="mr-target">${opts}</select></label>
      <label>Amount * <input type="number" step="0.01" min="0.01" id="mr-amt" value="${defaultAmt}" required /></label>
      <label>Date * <input type="date" id="mr-date" value="${todayISO()}" required /></label>
      <label>Method <select id="mr-method"><option>Cash</option><option>Bank Transfer</option><option>UPI</option><option>Cheque</option></select></label>
      <label>Notes <textarea id="mr-notes"></textarea></label>
      <button type="submit" class="btn btn-success">Save Repayment</button>
    </form>
  `);
  const sel = document.getElementById("mr-target");
  const amtIn = document.getElementById("mr-amt");
  if (!defaultAmt && sel.value) amtIn.value = sel.value.split(":")[2];
  sel.onchange = () => { if (sel.value) amtIn.value = sel.value.split(":")[2]; };

  document.getElementById("m-repay").onsubmit = async (e) => {
    e.preventDefault();
    const [m, tid] = sel.value.split(":");
    try {
      await api("/api/repayments", {
        method: "POST",
        body: JSON.stringify({
          mode: m,
          target_id: Number(tid),
          amount: Number(amtIn.value),
          repayment_date: document.getElementById("mr-date").value,
          payment_method: document.getElementById("mr-method").value,
          notes: document.getElementById("mr-notes").value,
        }),
      });
      closeModal();
      showToast("Repayment recorded.");
      refreshActivePage();
    } catch (err) {
      showToast(err.message, true);
    }
  };
}

function openCapitalModal(defaultType = "capital_in") {
  openModal("Site Capital Movement", `
    <form id="m-cap" class="form-stack">
      <label>Type * <select id="mc-type">
        <option value="capital_in" ${defaultType === 'capital_in' ? 'selected' : ''}>Capital In</option>
        <option value="capital_out" ${defaultType === 'capital_out' ? 'selected' : ''}>Capital Out</option>
      </select></label>
      <label>Amount * <input type="number" step="0.01" min="0.01" id="mc-amt" required /></label>
      <label>Date * <input type="date" id="mc-date" value="${todayISO()}" required /></label>
      <label>Notes <textarea id="mc-notes"></textarea></label>
      <button type="submit" class="btn btn-primary">Save</button>
    </form>
  `);
  document.getElementById("m-cap").onsubmit = async (e) => {
    e.preventDefault();
    await api("/api/capital", {
      method: "POST",
      body: JSON.stringify({
        movement_type: document.getElementById("mc-type").value,
        amount: Number(document.getElementById("mc-amt").value),
        movement_date: document.getElementById("mc-date").value,
        notes: document.getElementById("mc-notes").value,
      }),
    });
    closeModal();
    showToast("Capital movement recorded.");
    refreshActivePage();
  };
}

function refreshActivePage() {
  const active = document.querySelector(".nav-btn.active")?.dataset.page || "dashboard";
  switchPage(active);
}



async function loadTeam(){
  const list=byId("team-list");
  const {data,error}=await db.rpc("site_team");
  if(error){list.textContent=error.message;return}
  list.replaceChildren();
  for(const user of data){
    const row=document.createElement("div");
    for(const value of [user.display_name,user.email,user.is_admin?"Admin":"Member",user.active?"Active":"Invited"]){
      const field=document.createElement("span");
      field.textContent=value;
      row.append(field);
    }
    list.append(row);
  }
}
byId("invite-form").onsubmit=async event=>{
  event.preventDefault();
  if(!state.admin)return;
  const form=event.currentTarget,button=form.querySelector("button"),result=byId("invite-result");
  const name=byId("invite-name").value.trim(),email=byId("invite-email").value.trim();
  if(!name){result.textContent="Enter the person's name.";return}
  if(!confirm("Invite "+email+" to view and edit this site's financial records?"))return;
  button.disabled=true;
  result.textContent="Sending invitation…";
  try{
    const {data,error}=await db.functions.invoke("invite-site-user",{body:{name,email}});
    if(error){
      const info=await error.context?.json?.().catch(()=>null);
      throw Error(info?.message||error.message);
    }
    result.textContent=data.message+" "+email;
    form.reset();
    await loadTeam();
  }catch(err){result.textContent=err.message}
  finally{button.disabled=false}
};

function openExternalSite(){
  if(window.AppInventor)window.AppInventor.setWebViewString("browser-"+Date.now());
}
function browserExport(){
  if(!window.AppInventor)return false;
  if(confirm("Open Site Manager in your browser to download files? Sign in there and select the same report."))openExternalSite();
  return true;
}
window.siteBack=()=>{
  if(!byId("modal-backdrop").classList.contains("hidden"))closeModal();
  else if(byId("sidebar").classList.contains("open"))byId("sidebar").classList.remove("open");
  else if(!byId("app-shell").classList.contains("hidden"))switchPage("home");
};
if(window.AppInventor)document.body.classList.add("android-shell");
initializeSession();
