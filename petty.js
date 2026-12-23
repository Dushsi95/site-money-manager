(() => {
  'use strict';

  const DEFAULT_PETTY_CASH=50000;
  let entries = [];
  let initialFloat = DEFAULT_PETTY_CASH;
  let activeFilter = 'all';
  let searchQuery = '';
  let dateFrom = '';
  let dateTo = '';
  let sortField = 'entryNo';
  let sortDir = 'asc';
  let selectedIds = new Set();
  let lastCheckedPendingId = null;
  let pendingSettleIds = [];
  let remarkManuallyEdited = false;

  // Helpers
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const getBalance = (e) => round2(e.submitAmount - e.receivedAmount);
  const fmtMoney = (n) => round2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const todayISO = () => new Date().toISOString().slice(0, 10);

  function fmtDateDisplay(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return y && m && d ? `${d}/${m}/${y}` : iso;
  }

  function uid() {
    return 'e_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function showToast(message, type = 'success') {
    const t = document.createElement('div');
    t.className = `toast toast-${type}`;
    t.textContent = message;
    el.toastContainer.appendChild(t);
    setTimeout(() => {
      t.remove();
    }, 3000);
  }

  let revision,previous;
  const sync=document.getElementById("sync");
  async function load(){
    document.querySelector(".app-shell").hidden=true;
    try{
      const result=await parent.pettyDatabase().from("petty_cash").select("*").eq("id",1).single();
      if(result.error)throw result.error;
      previous=result.data;
      revision=previous.revision;
      initialFloat=previous.initial_float;
      entries=structuredClone(previous.entries);
      selectedIds.clear();
      renderAll();
      document.querySelector(".app-shell").hidden=false;
      sync.textContent="Synced · Refresh";
    }catch(err){sync.textContent="Could not load · Retry";alert(err.message)}
  }
  sync.onclick=()=>location.reload();
  async function saveEntries(){
    document.body.inert=true;
    sync.textContent="Saving…";
    try{
      const result=await parent.pettyDatabase().from("petty_cash").update({entries,initial_float:initialFloat,revision:revision+1}).eq("id",1).eq("revision",revision).select("revision").maybeSingle();
      if(result.error)throw result.error;
      if(!result.data)throw Error("Another member updated Petty Cash. Refresh and retry.");
      revision=result.data.revision;
      previous={entries:structuredClone(entries),initial_float:initialFloat};
      sync.textContent="Synced · Refresh";
      return true;
    }catch(err){
      entries=structuredClone(previous.entries);initialFloat=previous.initial_float;
      renderAll();sync.textContent="Save failed · Refresh";alert(err.message);return false;
    }finally{document.body.inert=false}
  }

  function nextEntryNo() {
    const nums = entries
      .map((e) => parseInt(e.entryNo, 10))
      .filter((n) => !Number.isNaN(n));
    const next = nums.length ? Math.max(...nums) + 1 : 1;
    return String(next).padStart(2, '0');
  }

  // DOM Elements
  const el = {
    kpiPendingBalance: document.getElementById('kpiPendingBalance'),
    kpiPendingCount: document.getElementById('kpiPendingCount'),
    kpiAvailableCard: document.getElementById('kpiAvailableCard'),
    kpiAvailableCash: document.getElementById('kpiAvailableCash'),
    kpiFloatAmount: document.getElementById('kpiFloatAmount'),
    countAll: document.getElementById('countAll'),
    countUnreceived: document.getElementById('countUnreceived'),
    countPending: document.getElementById('countPending'),
    countSettled: document.getElementById('countSettled'),
    searchInput: document.getElementById('searchInput'),
    dateFrom: document.getElementById('dateFrom'),
    dateTo: document.getElementById('dateTo'),
    batchBar: document.getElementById('batchBar'),
    selectedCount: document.getElementById('selectedCount'),
    selectedTotalBalance: document.getElementById('selectedTotalBalance'),
    selectAllPending: document.getElementById('selectAllPending'),
    ledgerBody: document.getElementById('ledgerBody'),
    visibleCount: document.getElementById('visibleCount'),
    footSubmit: document.getElementById('footSubmit'),
    footReceived: document.getElementById('footReceived'),
    footBalance: document.getElementById('footBalance'),
    // Entry Modal
    entryModal: document.getElementById('entryModal'),
    entryModalTitle: document.getElementById('entryModalTitle'),
    entryForm: document.getElementById('entryForm'),
    editingId: document.getElementById('editingId'),
    entryNo: document.getElementById('entryNo'),
    entryDate: document.getElementById('entryDate'),
    submitAmount: document.getElementById('submitAmount'),
    receivedAmount: document.getElementById('receivedAmount'),
    previewBalance: document.getElementById('previewBalance'),
    entryRemark: document.getElementById('entryRemark'),
    entryError: document.getElementById('entryError'),
    // Settle Modal
    settleModal: document.getElementById('settleModal'),
    settleForm: document.getElementById('settleForm'),
    settleEntryList: document.getElementById('settleEntryList'),
    settleTotalAmount: document.getElementById('settleTotalAmount'),
    settleBreakdown: document.getElementById('settleBreakdown'),
    settleDate: document.getElementById('settleDate'),
    settleRemark: document.getElementById('settleRemark'),
    settleError: document.getElementById('settleError'),
    // Data menu & Toast
    btnDataMenu: document.getElementById('btnDataMenu'),
    dataMenu: document.getElementById('dataMenu'),
    inputImportJson: document.getElementById('inputImportJson'),
    toastContainer: document.getElementById('toastContainer')
  };

  function getFilteredEntries() {
    const q = searchQuery.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (activeFilter === 'unreceived') {
        if (!(e.status === 'pending' && round2(e.receivedAmount) === 0)) return false;
      } else if (activeFilter !== 'all' && e.status !== activeFilter) {
        return false;
      }
      if (dateFrom && e.date < dateFrom) return false;
      if (dateTo && e.date > dateTo) return false;
      if (q) {
        const hay = `${e.entryNo} ${e.date} ${fmtDateDisplay(e.date)} ${e.remark || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortField === 'entryNo') {
        return a.entryNo.localeCompare(b.entryNo, undefined, { numeric: true }) * dir;
      }
      if (sortField === 'date') {
        return a.date.localeCompare(b.date) * dir;
      }
      if (sortField === 'balance') {
        return (getBalance(a) - getBalance(b)) * dir;
      }
      return ((a[sortField] || 0) - (b[sortField] || 0)) * dir;
    });

    return list;
  }

  function renderSortIndicators() {
    document.querySelectorAll('th.sortable').forEach((th) => {
      const ind = th.querySelector('.sort-ind');
      if (th.dataset.sort === sortField) {
        ind.textContent = sortDir === 'asc' ? '▲' : '▼';
      } else {
        ind.textContent = '';
      }
    });
  }

  function renderDashboard() {
    let pendingBalance = 0;
    let pendingCount = 0;
    let unreceivedCount = 0;
    let settledCount = 0;

    for (const e of entries) {
      if (e.status === 'settled') {
        settledCount++;
      } else {
        pendingBalance += getBalance(e);
        pendingCount++;
        if (round2(e.receivedAmount) === 0) unreceivedCount++;
      }
    }

    const availableCash = round2(initialFloat - pendingBalance);

    el.kpiPendingBalance.textContent = `LKR ${fmtMoney(pendingBalance)}`;
    el.kpiPendingCount.textContent = pendingCount;

    el.kpiAvailableCash.textContent = `LKR ${fmtMoney(availableCash)}`;
    el.kpiFloatAmount.textContent = `LKR ${fmtMoney(initialFloat)}`;
    el.kpiAvailableCard.classList.toggle('kpi-low', availableCash < 0);

    el.countAll.textContent = entries.length;
    el.countUnreceived.textContent = unreceivedCount;
    el.countPending.textContent = pendingCount;
    el.countSettled.textContent = settledCount;
  }

  function renderTable() {
    const filtered = getFilteredEntries();
    el.ledgerBody.innerHTML = '';

    let visSubmit = 0;
    let visReceived = 0;
    let visBalance = 0;
    const visiblePendingIds = [];

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 9;
      td.className = 'empty-state';
      td.textContent = entries.length === 0
        ? 'No petty cash entries yet. Click "+ New Entry" to add your first summary.'
        : 'No entries match your current filter or search.';
      tr.appendChild(td);
      el.ledgerBody.appendChild(tr);
    } else {
      for (const item of filtered) {
        const bal = getBalance(item);
        visSubmit += item.submitAmount;
        visReceived += item.receivedAmount;
        visBalance += bal;

        const isPending = item.status === 'pending';
        const isZeroReceived = isPending && round2(item.receivedAmount) === 0;
        if (isPending) visiblePendingIds.push(item.id);

        const tr = document.createElement('tr');
        tr.className = isPending
          ? (isZeroReceived ? 'row-unreceived' : 'row-pending')
          : 'row-settled';

        // Checkbox cell
        const tdCheck = document.createElement('td');
        tdCheck.className = 'col-check no-print';
        if (isPending) {
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = selectedIds.has(item.id);
          cb.setAttribute('aria-label', `Select entry ${item.entryNo}`);
          cb.addEventListener('click', (ev) => {
            if (ev.shiftKey && lastCheckedPendingId && visiblePendingIds.includes(lastCheckedPendingId)) {
              const start = visiblePendingIds.indexOf(lastCheckedPendingId);
              const end = visiblePendingIds.indexOf(item.id);
              const [lo, hi] = start < end ? [start, end] : [end, start];
              for (let i = lo; i <= hi; i++) {
                if (cb.checked) selectedIds.add(visiblePendingIds[i]);
                else selectedIds.delete(visiblePendingIds[i]);
              }
              renderTable();
            } else {
              if (cb.checked) selectedIds.add(item.id);
              else selectedIds.delete(item.id);
              updateBatchBar();
              syncSelectAllCheckbox(visiblePendingIds);
            }
            lastCheckedPendingId = item.id;
          });
          tdCheck.appendChild(cb);
        }
        tr.appendChild(tdCheck);

        // Entry No
        const tdNo = document.createElement('td');
        tdNo.className = 'col-entry';
        tdNo.textContent = item.entryNo;
        tr.appendChild(tdNo);

        // Date
        const tdDate = document.createElement('td');
        tdDate.className = 'col-date';
        tdDate.textContent = fmtDateDisplay(item.date);
        tr.appendChild(tdDate);

        // Submit Amount
        const tdSub = document.createElement('td');
        tdSub.className = 'col-num';
        tdSub.textContent = fmtMoney(item.submitAmount);
        tr.appendChild(tdSub);

        // Received Amount
        const tdRec = document.createElement('td');
        tdRec.className = 'col-num';
        tdRec.textContent = fmtMoney(item.receivedAmount);
        tr.appendChild(tdRec);

        // Balance Amount
        const tdBal = document.createElement('td');
        tdBal.className = 'col-num';
        const strongBal = document.createElement('strong');
        strongBal.textContent = fmtMoney(bal);
        tdBal.appendChild(strongBal);
        tr.appendChild(tdBal);

        // Status
        const tdStatus = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = `status-pill ${isPending ? (isZeroReceived ? 'status-unreceived' : 'status-pending') : 'status-settled'}`;
        pill.textContent = isPending ? (isZeroReceived ? 'Pending (0 Rec)' : 'Pending') : 'Settled';
        tdStatus.appendChild(pill);
        tr.appendChild(tdStatus);

        // Remark
        const tdRemark = document.createElement('td');
        tdRemark.textContent = item.remark || (isPending ? 'Awaiting H/O balance' : '');
        tr.appendChild(tdRemark);

        // Actions
        const tdAct = document.createElement('td');
        tdAct.className = 'col-actions no-print';
        const wrap = document.createElement('div');
        wrap.className = 'row-actions';

        if (isPending) {
          const btnSettle = document.createElement('button');
          btnSettle.className = 'btn btn-success btn-sm';
          btnSettle.textContent = 'Settle';
          btnSettle.addEventListener('click', async () => openSettleModal([item.id]));
          wrap.appendChild(btnSettle);
        } else {
          const btnRevert = document.createElement('button');
          btnRevert.className = 'btn btn-secondary btn-sm';
          btnRevert.textContent = 'Revert';
          btnRevert.title = 'Mark as Pending again';
          btnRevert.addEventListener('click', async () => revertEntry(item.id));
          wrap.appendChild(btnRevert);
        }

        const btnEdit = document.createElement('button');
        btnEdit.className = 'btn btn-secondary btn-sm';
        btnEdit.textContent = 'Edit';
        btnEdit.addEventListener('click', async () => openEditModal(item.id));
        wrap.appendChild(btnEdit);

        const btnDel = document.createElement('button');
        btnDel.className = 'btn btn-danger-outline btn-sm';
        btnDel.textContent = 'Del';
        btnDel.title = 'Delete entry';
        btnDel.addEventListener('click', async () => deleteEntry(item.id));
        wrap.appendChild(btnDel);

        tdAct.appendChild(wrap);
        tr.appendChild(tdAct);

        el.ledgerBody.appendChild(tr);
      }
    }

    el.visibleCount.textContent = filtered.length;
    el.footSubmit.textContent = fmtMoney(visSubmit);
    el.footReceived.textContent = fmtMoney(visReceived);
    el.footBalance.textContent = fmtMoney(visBalance);

    syncSelectAllCheckbox(visiblePendingIds);
    updateBatchBar();
  }

  function syncSelectAllCheckbox(visiblePendingIds) {
    if (visiblePendingIds.length === 0) {
      el.selectAllPending.checked = false;
      el.selectAllPending.disabled = true;
      return;
    }
    el.selectAllPending.disabled = false;
    el.selectAllPending.checked = visiblePendingIds.every((id) => selectedIds.has(id));
  }

  function updateBatchBar() {
    // Prune any non-pending or deleted IDs
    const validPending = new Set(entries.filter((e) => e.status === 'pending').map((e) => e.id));
    for (const id of Array.from(selectedIds)) {
      if (!validPending.has(id)) selectedIds.delete(id);
    }

    if (selectedIds.size === 0) {
      el.batchBar.classList.add('hidden');
      return;
    }

    let totalBal = 0;
    for (const e of entries) {
      if (selectedIds.has(e.id)) totalBal += getBalance(e);
    }
    el.selectedCount.textContent = selectedIds.size;
    el.selectedTotalBalance.textContent = fmtMoney(totalBal);
    el.batchBar.classList.remove('hidden');
  }

  function renderAll() {
    renderDashboard();
    renderSortIndicators();
    renderTable();
  }

  // Entry Modal (Add / Edit)
  function updateBalancePreview() {
    const sub = parseFloat(el.submitAmount.value);
    const rec = parseFloat(el.receivedAmount.value);
    el.entryError.classList.add('hidden');

    if (Number.isNaN(sub) || sub <= 0) {
      el.previewBalance.textContent = '0.00';
      return;
    }
    const safeRec = Number.isNaN(rec) ? 0 : rec;
    if (safeRec > sub) {
      el.previewBalance.textContent = 'Invalid';
      showEntryError('Received Amount cannot exceed Submit Amount.');
      return;
    }
    if (safeRec < 0) {
      el.previewBalance.textContent = 'Invalid';
      showEntryError('Received Amount cannot be negative.');
      return;
    }
    el.previewBalance.textContent = fmtMoney(sub - safeRec);
  }

  function showEntryError(msg) {
    el.entryError.textContent = msg;
    el.entryError.classList.remove('hidden');
  }

  function openNewModal() {
    el.entryForm.reset();
    el.editingId.value = '';
    el.entryModalTitle.textContent = 'New Petty Cash Entry';
    el.entryNo.value = nextEntryNo();
    el.entryDate.value = todayISO();
    el.receivedAmount.value = '0';
    el.entryError.classList.add('hidden');
    updateBalancePreview();
    el.entryModal.classList.remove('hidden');
    el.submitAmount.focus();
  }

  function openEditModal(id) {
    const item = entries.find((e) => e.id === id);
    if (!item) return;
    el.editingId.value = item.id;
    el.entryModalTitle.textContent = `Edit Entry ${item.entryNo}`;
    el.entryNo.value = item.entryNo;
    el.entryDate.value = item.date;
    el.submitAmount.value = item.submitAmount;
    el.receivedAmount.value = item.receivedAmount;
    el.entryRemark.value = item.remark || '';
    el.entryError.classList.add('hidden');
    updateBalancePreview();
    el.entryModal.classList.remove('hidden');
  }

  el.entryForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const editingId = el.editingId.value;
    const entryNo = el.entryNo.value.trim();
    const date = el.entryDate.value;
    const submitAmount = round2(parseFloat(el.submitAmount.value));
    const receivedAmount = round2(parseFloat(el.receivedAmount.value || '0'));
    const remark = el.entryRemark.value.trim();

    if (!entryNo) return showEntryError('Entry No is required.');
    if (!date) return showEntryError('Date is required.');
    if (Number.isNaN(submitAmount) || submitAmount <= 0) {
      return showEntryError('Submit Amount must be greater than 0.');
    }
    if (Number.isNaN(receivedAmount) || receivedAmount < 0) {
      return showEntryError('Received Amount must be 0 or greater.');
    }
    if (receivedAmount > submitAmount) {
      return showEntryError('Received Amount cannot exceed Submit Amount.');
    }

    const duplicate = entries.some(
      (e) => e.entryNo.toLowerCase() === entryNo.toLowerCase() && e.id !== editingId
    );
    if (duplicate) {
      return showEntryError(`Entry No "${entryNo}" already exists.`);
    }

    if (editingId) {
      const idx = entries.findIndex((e) => e.id === editingId);
      if (idx !== -1) {
        entries[idx] = {
          ...entries[idx],
          entryNo,
          date,
          submitAmount,
          receivedAmount,
          remark
        };
      }
    } else {
      const isZeroBalance = round2(submitAmount - receivedAmount) === 0;
      entries.push({
        id: uid(),
        entryNo,
        date,
        submitAmount,
        receivedAmount,
        status: isZeroBalance ? 'settled' : 'pending',
        settledDate: isZeroBalance ? date : null,
        batchId: isZeroBalance ? 'batch-' + Date.now() : null,
        remark: remark || (isZeroBalance ? `Fully reimbursed on submit (${fmtDateDisplay(date)})` : '')
      });
    }

    if(!await saveEntries())return;
    el.entryModal.classList.add('hidden');
    renderAll();
    showToast(editingId ? `Entry ${entryNo} updated.` : `Entry ${entryNo} added.`);
  });

  // Settlement Modal (Single & Batch)
  function openSettleModal(ids) {
    const targets = entries.filter((e) => ids.includes(e.id) && e.status === 'pending');
    if (targets.length === 0) return;

    pendingSettleIds = targets.map((t) => t.id);
    const totalBal = targets.reduce((acc, t) => acc + getBalance(t), 0);

    el.settleEntryList.textContent = targets.map((t) => t.entryNo).join(', ');
    el.settleTotalAmount.textContent = `LKR ${fmtMoney(totalBal)}`;
    el.settleBreakdown.innerHTML = '';
    for (const t of targets) {
      const row = document.createElement('div');
      row.className = 'settle-breakdown-item';
      const lbl = document.createElement('span');
      lbl.textContent = `Entry ${t.entryNo} (${fmtDateDisplay(t.date)})`;
      const val = document.createElement('strong');
      val.textContent = fmtMoney(getBalance(t));
      row.append(lbl, val);
      el.settleBreakdown.appendChild(row);
    }

    const today = todayISO();
    el.settleDate.value = today;
    remarkManuallyEdited = false;
    el.settleRemark.value = `Received Balance from H/O ${fmtDateDisplay(today)}`;
    el.settleError.classList.add('hidden');
    el.settleModal.classList.remove('hidden');
  }

  el.settleDate.addEventListener('change', () => {
    if (!remarkManuallyEdited && el.settleDate.value) {
      el.settleRemark.value = `Received Balance from H/O ${fmtDateDisplay(el.settleDate.value)}`;
    }
  });

  el.settleRemark.addEventListener('input', () => {
    remarkManuallyEdited = true;
  });

  el.settleForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const sDate = el.settleDate.value;
    const sRemark = el.settleRemark.value.trim();

    if (!sDate) {
      el.settleError.textContent = 'Settlement Date is required.';
      el.settleError.classList.remove('hidden');
      return;
    }
    if (!sRemark) {
      el.settleError.textContent = 'Settlement Remark is required.';
      el.settleError.classList.remove('hidden');
      return;
    }

    const batchId = 'batch-' + Date.now();
    for (const e of entries) {
      if (pendingSettleIds.includes(e.id)) {
        e.status = 'settled';
        e.settledDate = sDate;
        e.batchId = batchId;
        e.remark = sRemark;
        selectedIds.delete(e.id);
      }
    }

    if(!await saveEntries())return;
    el.settleModal.classList.add('hidden');
    renderAll();
    showToast(`Settled ${pendingSettleIds.length} ${pendingSettleIds.length === 1 ? 'entry' : 'entries'}.`);
  });

  async function revertEntry(id) {
    const item = entries.find((e) => e.id === id);
    if (!item) return;
    if (!confirm(`Revert Entry ${item.entryNo} back to Pending?`)) return;
    item.status = 'pending';
    item.settledDate = null;
    item.batchId = null;
    item.remark = '';
    if(!await saveEntries())return;
    renderAll();
    showToast(`Entry ${item.entryNo} reverted to Pending.`, 'warn');
  }

  async function deleteEntry(id) {
    const item = entries.find((e) => e.id === id);
    if (!item) return;
    if (!confirm(`Delete Entry ${item.entryNo}? This cannot be undone.`)) return;
    entries = entries.filter((e) => e.id !== id);
    selectedIds.delete(id);
    if(!await saveEntries())return;
    renderAll();
    showToast(`Entry ${item.entryNo} deleted.`, 'warn');
  }

  // Export CSV
  function exportCSV() {
    const headers = ['Entry No', 'Date', 'Submit Amount', 'Received Amount', 'Balance Amount', 'Status', 'Settled Date', 'Remark'];
    const rows = getFilteredEntries().map((e) => [
      e.entryNo,
      fmtDateDisplay(e.date),
      round2(e.submitAmount).toFixed(2),
      round2(e.receivedAmount).toFixed(2),
      getBalance(e).toFixed(2),
      e.status === 'settled' ? 'Settled' : 'Pending',
      e.settledDate ? fmtDateDisplay(e.settledDate) : '',
      e.remark || ''
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `petty-cash-summary-${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported CSV summary.');
  }

  // Wire Events
  document.getElementById('btnNewEntry').addEventListener('click', openNewModal);
  document.getElementById('btnExportCsv').addEventListener('click', exportCSV);
  document.getElementById('btnPrint').addEventListener('click', async () => window.print());

  document.getElementById('btnEditFloat').addEventListener('click', async () => {
    const input = prompt('Enter Initial Petty Cash Float (LKR):', initialFloat);
    if (input === null) return;
    const val = round2(parseFloat(input));
    if (Number.isNaN(val) || val < 0) {
      alert('Please enter a valid non-negative amount.');
      return;
    }
    initialFloat = val;
    if(!await saveEntries())return;
    renderDashboard();
    showToast(`Initial Petty Cash Float updated to LKR ${fmtMoney(initialFloat)}.`);
  });

  document.querySelectorAll('th.sortable').forEach((th) => {
    th.addEventListener('click', async () => {
      const field = th.dataset.sort;
      if (sortField === field) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortField = field;
        sortDir = 'asc';
      }
      renderSortIndicators();
      renderTable();
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      el.entryModal.classList.add('hidden');
      el.settleModal.classList.add('hidden');
      el.dataMenu.classList.add('hidden');
    }
  });

  el.submitAmount.addEventListener('input', updateBalancePreview);
  el.receivedAmount.addEventListener('input', updateBalancePreview);

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      document.getElementById(btn.dataset.close).classList.add('hidden');
    });
  });

  [el.entryModal, el.settleModal].forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  document.querySelectorAll('.filter-tabs .tab').forEach((tab) => {
    tab.addEventListener('click', async () => {
      document.querySelectorAll('.filter-tabs .tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      activeFilter = tab.dataset.filter;
      renderTable();
    });
  });

  el.searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderTable();
  });

  el.dateFrom.addEventListener('change', (e) => {
    dateFrom = e.target.value;
    renderTable();
  });

  el.dateTo.addEventListener('change', (e) => {
    dateTo = e.target.value;
    renderTable();
  });

  document.getElementById('btnClearFilters').addEventListener('click', async () => {
    searchQuery = '';
    dateFrom = '';
    dateTo = '';
    el.searchInput.value = '';
    el.dateFrom.value = '';
    el.dateTo.value = '';
    renderTable();
  });

  el.selectAllPending.addEventListener('change', () => {
    const visiblePending = getFilteredEntries().filter((e) => e.status === 'pending');
    if (el.selectAllPending.checked) {
      visiblePending.forEach((e) => selectedIds.add(e.id));
    } else {
      visiblePending.forEach((e) => selectedIds.delete(e.id));
    }
    renderTable();
  });

  document.getElementById('btnClearSelection').addEventListener('click', async () => {
    selectedIds.clear();
    renderTable();
  });

  document.getElementById('btnBatchSettle').addEventListener('click', async () => {
    openSettleModal(Array.from(selectedIds));
  });

  // Data Menu
  el.btnDataMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    el.dataMenu.classList.toggle('hidden');
  });

  document.addEventListener('click', async () => {
    el.dataMenu.classList.add('hidden');
  });

  document.getElementById('btnExportJson').addEventListener('click', async () => {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `petty-cash-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  el.inputImportJson.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data)) throw new Error('Invalid format');
        const valid = data.every(
          (item) =>
            item &&
            typeof item.entryNo === 'string' &&
            typeof item.date === 'string' &&
            typeof item.submitAmount === 'number' &&
            typeof item.receivedAmount === 'number'
        );
        if (!valid) throw new Error('Invalid entry structure');
        entries = data;
        selectedIds.clear();
        if(!await saveEntries())return;
        renderAll();
        showToast(`Restored ${entries.length} entries from backup.`);
      } catch {
        alert('Invalid JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('btnClearAll').addEventListener('click', async () => {
    if (!confirm('Clear all petty cash entries? This cannot be undone.')) return;
    entries = [];
    selectedIds.clear();
    if(!await saveEntries())return;
    renderAll();
  });

  // Init
  if(parent!==window && parent.pettyDatabase)load();else location.replace("./");
})();
