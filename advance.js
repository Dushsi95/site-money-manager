let advanceLoading=false;
async function getAdvanceRow(){
  const {data,error}=await db.from("daily_advance").select("data,revision").eq("id",1).single();
  if(error) throw error;
  return data;
}
async function openAdvances(){
  if(advanceLoading)return;
  const host=byId("advance-root");
  const root=host.shadowRoot||host.attachShadow({mode:"open"});
  if(window.refreshAdvances)return window.refreshAdvances();
  advanceLoading=true;
  root.textContent="Loading daily advances…";
  try{
    const row=await getAdvanceRow();
    root.replaceChildren(byId("advance-view").content.cloneNode(true));
    mountAdvances(root,row);
  }catch(err){
    root.textContent="Daily Advance could not load. "+err.message+" ";
    const retry=document.createElement("button");
    retry.textContent="Retry";
    retry.onclick=openAdvances;
    root.append(retry);
  }finally{advanceLoading=false}
}
function mountAdvances(root,row){
  // Helpers
  function todayISO() {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function formatDisplayDate(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${String(d).padStart(2, '0')}/${months[m - 1]}/${y}`;
  }

  function parseAmount(val) {
    if (val === null || val === undefined) return 0;
    const num = Number(String(val).replace(/,/g, '').trim());
    return Number.isFinite(num) ? num : 0;
  }

  function formatMoney(num) {
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function currentRoster(roster,people){
    const groups=[];
    const included=new Set();
    for(const section of roster){
      section.people.forEach((name,i)=>{
        const id=section.workerIds?.[i];
        const worker=id&&people.find(p=>p.worker&&p.id===id);
        if(worker&&included.has(id))return;
        if(worker)included.add(id);
        const title=worker?worker.role:section.title;
        let group=groups.find(g=>g.title===title);
        if(!group){group={title,people:[],workerIds:[]};groups.push(group)}
        group.people.push(worker?worker.name:name);
        group.workerIds.push(id||null);
      });
      if(!section.people.length)groups.push(section);
    }
    return groups;
  }
  function buildBlankSheet(advanceDateIso, site, roster) {
    return {
      site: site || '',
      attendanceDate: '',
      advanceDate: advanceDateIso,
      sections: (roster || []).map((sec) => ({
        title: sec.title,
        rows: sec.people.map((name,i) => ({ name, workerId:sec.workerIds?.[i]||null, adv: '', on: '', off: '', rem: '' })),
      })),
    };
  }

  let draft=false, revision=row.revision, state, timer, pending=false, writing=null, stale=false;
  const pill=root.getElementById("saveStatus"), retry=root.getElementById("retry-advance");
  function restore(data,preferred){
    state=data;
    const keys=Object.keys(state.records).sort();
    state.activeKey=state.records[preferred]?preferred:keys.at(-1)||todayISO();
    draft=!keys.length;
    if(draft)state.records[state.activeKey]=buildBlankSheet(state.activeKey,state.site,state.roster);
  }
  restore(row.data);
  function status(text,error=false){
    pill.textContent=text;
    pill.toggleAttribute("data-error",error);
    retry.hidden=!error||stale;
  }
  function persistState(){
    if(draft){draft=false;renderHistory()}
    pending=true;
    clearTimeout(timer);
    if(stale)return;
    status("Saving…");
    timer=setTimeout(flush,450);
  }
  async function flush(){
    clearTimeout(timer);
    if(writing) return writing;
    if(stale)return false;
    writing=(async()=>{
      while(pending){
        pending=false;
        try{
          const snapshot=clone({site:state.site,roster:state.roster,records:draft?{}:state.records});
          const result=await db.from("daily_advance").update({revision:revision+1,data:snapshot}).eq("id",1).eq("revision",revision).select("revision").maybeSingle();
          if(result.error)throw result.error;
          if(!result.data){
            stale=true;
            throw Error("Another member saved changes. Download your PDF before refreshing.");
          }
          revision=result.data.revision;
          status("Synced");
        }catch(err){
          pending=true;
          status("Not saved. "+err.message,true);
          return false;
        }
      }
      return true;
    })();
    try{return await writing}finally{writing=null}
  }
  window.flushAdvances=flush;
  window.refreshAdvances=async(manual=false)=>{
    if(writing)return;
    if(pending && (!manual||!confirm("Discard unsaved changes and load the shared sheets?")))return;
    const before=revision;
    const hadPending=pending;
    const lastEdit=timer;
    try{
      const fresh=await getAdvanceRow();
      if(before!==revision||writing||timer!==lastEdit||pending!==hadPending)return;
      if(fresh.revision!==revision||manual){
        clearTimeout(timer);
        revision=fresh.revision;
        pending=stale=false;
        restore(fresh.data,state.activeKey);
        renderAll();
      }
      status("Synced");
    }catch{status("Refresh failed. Check connection.",true);retry.hidden=true}
  };
  retry.onclick=flush;
  root.getElementById("reload-advance").onclick=()=>window.refreshAdvances(true);
  window.addEventListener("beforeunload",e=>{if(pending||writing){e.preventDefault();e.returnValue=""}});
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&pending)flush()});

  function currentSheet() {
    return state.records[state.activeKey];
  }

  // DOM refs
  const siteInput = root.getElementById('siteInput');
  const attInput = root.getElementById('attendanceDateInput');
  const advInput = root.getElementById('advanceDateInput');
  const sheetBody = root.getElementById('sheetBody');
  const historyChips = root.getElementById('historyChips');

  function renderAll() {
    const sheet = currentSheet();
    siteInput.value = sheet.site || '';
    attInput.value = sheet.attendanceDate || '';
    advInput.value = sheet.advanceDate || state.activeKey;

    renderHistory();
    renderTable();
    updateTotals();
  }

  function renderHistory() {
    const keys = draft?[]:Object.keys(state.records).sort().reverse();
    historyChips.innerHTML = '<span class="history-label">Saved Dates:</span>';
    for (const k of keys) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'date-chip' + (k === state.activeKey ? ' active' : '');
      chip.textContent = formatDisplayDate(k);
      chip.onclick = () => {
        state.activeKey = k;
        renderAll();
      };

      if (keys.length) {
        const del = document.createElement('span');
        del.className = 'chip-del';
        del.textContent = '✕';
        del.title = 'Delete this date sheet';
        del.onclick = (e) => {
          e.stopPropagation();
          if (!confirm(`Delete sheet for ${formatDisplayDate(k)}?`)) return;
          delete state.records[k];
          const remaining = Object.keys(state.records).sort();
          state.activeKey = remaining[remaining.length - 1];
          if(!remaining.length){state.activeKey=todayISO();draft=true;state.records[state.activeKey]=buildBlankSheet(state.activeKey,state.site,state.roster);pending=true;flush()}else persistState();
          renderAll();
        };
        chip.appendChild(del);
      }
      historyChips.appendChild(chip);
    }
    root.getElementById('kpiSavedCount').textContent = keys.length;
  }

  function renderTable() {
    const sheet = currentSheet();
    sheetBody.innerHTML = '';

    if(!sheet.sections.length){
      const row=sheetBody.insertRow(),cell=row.insertCell();
      cell.colSpan=7;
      cell.style.cssText="text-align:center;padding:28px";
      cell.textContent="Select + Add workers to start your attendance sheet.";
    }
    sheet.sections.forEach((sec, sIdx) => {
      // Section header row
      const hdrTr = document.createElement('tr');
      hdrTr.className = 'section-hdr';
      hdrTr.innerHTML = `
        <td colspan="7">
          <div class="section-hdr-inner">
            <input type="text" class="section-name-input" value="${escapeAttr(sec.title)}" data-sidx="${sIdx}">
            <div style="display:flex; gap:6px; align-items:center;">
              <button type="button" class="btn btn-sm" data-add-person="${sIdx}">+ Add Person</button>
              <button type="button" class="btn-danger-ghost" data-del-sec="${sIdx}" title="Remove category">✕</button>
            </div>
          </div>
        </td>
      `;
      sheetBody.appendChild(hdrTr);

      // Person rows
      sec.rows.forEach((row, rIdx) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="text-align:center; font-weight:600; color:#475569;">${String(rIdx + 1).padStart(2, '0')}</td>
          <td><input type="text" class="cell-input" ${row.workerId?'readonly title="Linked worker"':""} value="${escapeAttr(row.name)}" placeholder="Name" data-s="${sIdx}" data-r="${rIdx}" data-f="name"></td>
          <td><input type="text" inputmode="decimal" aria-label="Advance" class="cell-input cell-num" value="${escapeAttr(row.adv)}" placeholder="0.00" data-s="${sIdx}" data-r="${rIdx}" data-f="adv"></td>
          <td><input type="text" inputmode="decimal" class="cell-input cell-center" value="${escapeAttr(row.on)}" placeholder="08.00" data-s="${sIdx}" data-r="${rIdx}" data-f="on"></td>
          <td><input type="text" inputmode="decimal" class="cell-input cell-center" value="${escapeAttr(row.off)}" placeholder="17.00" data-s="${sIdx}" data-r="${rIdx}" data-f="off"></td>
          <td><input type="text" class="cell-input" value="${escapeAttr(row.rem)}" placeholder="Remark" data-s="${sIdx}" data-r="${rIdx}" data-f="rem"></td>
          <td style="text-align:center;"><button type="button" class="btn-danger-ghost" data-del-row="${sIdx}:${rIdx}" title="Remove person">✕</button></td>
        `;
        sheetBody.appendChild(tr);
      });

      // Section total row
      const totTr = document.createElement('tr');
      totTr.className = 'sec-total-row';
      totTr.innerHTML = `
        <td></td>
        <td>Total</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums;" id="secTotal-${sIdx}">0.00</td>
        <td></td><td></td><td></td><td></td>
      `;
      sheetBody.appendChild(totTr);
    });
  }

  function escapeAttr(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function updateTotals() {
    const sheet = currentSheet();
    let grandTotal = 0;
    let totalPeople = 0;
    let withAdvance = 0;

    sheet.sections.forEach((sec, sIdx) => {
      let secSum = 0;
      sec.rows.forEach((r) => {
        if ((r.name || '').trim()) totalPeople++;
        const amt = parseAmount(r.adv);
        if (amt > 0) withAdvance++;
        secSum += amt;
      });
      grandTotal += secSum;
      const el = root.getElementById(`secTotal-${sIdx}`);
      if (el) el.textContent = secSum > 0 ? formatMoney(secSum) : '-';
    });

    const formattedGrand = formatMoney(grandTotal);
    root.getElementById('grandTotalDisplay').textContent = formattedGrand;
    root.getElementById('kpiTotalAdvance').textContent = formattedGrand;
    root.getElementById('kpiTotalPeople').textContent = totalPeople;
    root.getElementById('kpiWithAdvance').textContent = withAdvance;
  }

  root.getElementById("pick-workers").onclick=async()=>{
    const sheet=currentSheet();
    const workers=(await api("/api/borrowers")).filter(p=>p.worker);
    if(sheet!==currentSheet())return;
    const existing=new Set(sheet.sections.flatMap(s=>s.rows.map(r=>r.workerId)).filter(Boolean));
    pickWorkers(workers,existing,selected=>{
      if(sheet!==currentSheet())return showToast("Sheet changed. Select workers again.",true);
      for(const worker of selected){
        if(existing.has(worker.id))continue;
        const same=sheet.sections.flatMap(s=>s.rows).filter(r=>!r.workerId&&normalized(r.name)===normalized(worker.name));
        if(same.length===1&&confirm("Link the existing row for "+worker.name+" and keep its amounts and times?")){
          same[0].workerId=worker.id;
          continue;
        }
        let section=sheet.sections.find(s=>normalized(s.title)===normalized(worker.role));
        if(!section){section={title:worker.role,rows:[]};sheet.sections.push(section)}
        const blank=section.rows.find(r=>!r.workerId&&!r.name&&!r.adv&&!r.on&&!r.off&&!r.rem);
        const row=blank||{adv:"",on:"",off:"",rem:""};
        row.name=worker.name;
        row.workerId=worker.id;
        if(!blank)section.rows.push(row);
      }
      persistState();
      renderAll();
      flush();
    });
  };
  // Event listeners
  siteInput.addEventListener('input', (e) => {
    currentSheet().site = e.target.value;
    state.site = e.target.value;
    persistState();
  });

  attInput.addEventListener('change', (e) => {
    currentSheet().attendanceDate = e.target.value;
    persistState();
  });

  advInput.addEventListener('change', (e) => {
    const newKey = e.target.value;
    if (!newKey) {advInput.value=state.activeKey;return;}
    if (newKey !== state.activeKey) {
      if (state.records[newKey]) {
        if (!confirm(`A sheet for ${formatDisplayDate(newKey)} already exists. Switch to it instead?`)) {
          e.target.value = state.activeKey;
          return;
        }
        state.activeKey = newKey;
      } else {
        const sheet = currentSheet();
        sheet.advanceDate = newKey;
        state.records[newKey] = sheet;
        delete state.records[state.activeKey];
        state.activeKey = newKey;
      }
      persistState();
      renderAll();
    }
  });

  sheetBody.addEventListener('input', (e) => {
    const target = e.target;
    if (target.classList.contains('section-name-input')) {
      const sIdx = Number(target.dataset.sidx);
      currentSheet().sections[sIdx].title = target.value;
      persistState();
      return;
    }
    if (target.dataset.f) {
      const s = Number(target.dataset.s);
      const r = Number(target.dataset.r);
      const f = target.dataset.f;
      currentSheet().sections[s].rows[r][f] = target.value;
      persistState();
      if (f === 'adv' || f === 'name') updateTotals();
    }
  });

  sheetBody.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-add-person]');
    if (addBtn) {
      const sIdx = Number(addBtn.dataset.addPerson);
      currentSheet().sections[sIdx].rows.push({ name: '', adv: '', on: '', off: '', rem: '' });
      persistState();
      renderTable();
      updateTotals();
      return;
    }

    const delSec = e.target.closest('[data-del-sec]');
    if (delSec) {
      const sIdx = Number(delSec.dataset.delSec);
      const sec = currentSheet().sections[sIdx];
      if (!confirm(`Remove category "${sec.title}"?`)) return;
      currentSheet().sections.splice(sIdx, 1);
      persistState();
      renderTable();
      updateTotals();
      return;
    }

    const delRow = e.target.closest('[data-del-row]');
    if (delRow) {
      const [sIdx, rIdx] = delRow.dataset.delRow.split(':').map(Number);
      currentSheet().sections[sIdx].rows.splice(rIdx, 1);
      persistState();
      renderTable();
      updateTotals();
    }
  });

  root.getElementById('btnAddCategory').addEventListener('click', () => {
    const title = prompt('Enter new category name (e.g. Sub Contractor):');
    if (!title || !title.trim()) return;
    currentSheet().sections.push({
      title: title.trim(),
      rows: [{ name: '', adv: '', on: '', off: '', rem: '' }],
    });
    persistState();
    renderTable();
    updateTotals();
  });

  root.getElementById('btnClearAmounts').addEventListener('click', () => {
    if (!confirm('Clear all daily advances, ON/OFF times, and remarks for this date (keeping names)?')) return;
    currentSheet().sections.forEach((sec) => {
      sec.rows.forEach((r) => {
        r.adv = '';
        r.on = '';
        r.off = '';
        r.rem = '';
      });
    });
    persistState();
    renderTable();
    updateTotals();
  });

  root.getElementById('btnSaveRoster').addEventListener('click', () => {
    const sheet = currentSheet();
    state.roster = sheet.sections.map((sec) => ({
      title: sec.title,
      people: sec.rows.map((r) => r.name),
      workerIds: sec.rows.map(r=>r.workerId||null),
    }));
    state.site = sheet.site;
    persistState();
    flush();
  });

  root.getElementById('btnNewSheet').addEventListener('click', async () => {
    const suggested = todayISO();
    const dateStr = prompt('Enter Advance Date for the new sheet (YYYY-MM-DD):', suggested);
    if (!dateStr) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
      alert('Please use YYYY-MM-DD format (for example '+todayISO()+').');
      return;
    }
    const key = dateStr.trim();
    if (!Number.isFinite(Date.parse(key)) || new Date(key).toISOString().slice(0,10)!==key) return alert("Enter a valid date.");
    let roster=state.roster;
    if((draft||!state.records[key])&&roster.some(s=>s.workerIds?.some(Boolean))){
      const sheet=currentSheet();
      const people=await api("/api/borrowers");
      if(sheet!==currentSheet())return;
      roster=currentRoster(roster,people);
      if(draft&&key===state.activeKey)state.records[key]=buildBlankSheet(key,state.site,roster);
    }
    if(draft && key!==state.activeKey)delete state.records[state.activeKey];
    if (state.records[key]) {
      state.activeKey = key;
      if(!draft){renderAll();return;}
    } else {
      state.records[key] = buildBlankSheet(key, state.site || currentSheet()?.site, roster);
      state.activeKey = key;
    }
    persistState();
    renderAll();
  });

  // ============================================================================
  // Pure-JS Vector PDF 1.4 Generator (100% Offline, Exact A4 Layout)
  // ============================================================================
  const HELV_WIDTHS = {
    ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667, "'": 191,
    '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278,
    '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556,
    '8': 556, '9': 556, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556,
    '@': 1015, 'A': 667, 'B': 667, 'C': 722, 'D': 722, 'E': 667, 'F': 611, 'G': 778,
    'H': 722, 'I': 278, 'J': 500, 'K': 667, 'L': 556, 'M': 833, 'N': 722, 'O': 778,
    'P': 667, 'Q': 778, 'R': 722, 'S': 667, 'T': 611, 'U': 722, 'V': 667, 'W': 944,
    'X': 667, 'Y': 667, 'Z': 611, '[': 278, '\\': 278, ']': 278, '^': 469, '_': 556,
    '`': 333, 'a': 556, 'b': 556, 'c': 500, 'd': 556, 'e': 556, 'f': 278, 'g': 556,
    'h': 556, 'i': 222, 'j': 222, 'k': 500, 'l': 222, 'm': 833, 'n': 556, 'o': 556,
    'p': 556, 'q': 556, 'r': 333, 's': 500, 't': 278, 'u': 556, 'v': 500, 'w': 722,
    'x': 500, 'y': 500, 'z': 500,
  };

  function measureText(text, fontSize, bold = false) {
    let total = 0;
    for (const ch of String(text)) total += HELV_WIDTHS[ch] || 556;
    return (total / 1000) * fontSize * (bold ? 1.05 : 1.0);
  }

  function pdfEscape(str) {
    return String(str)
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  function generatePdfBytes(sheet) {
    const PAGE_W = 595.28;
    const PAGE_H = 841.89;
    const MARGIN_X = 42;
    const TABLE_W = PAGE_W - MARGIN_X * 2;
    const BOTTOM_LIMIT = 46;

    const COLS = [
      { key: 'no', w: 36, align: 'center' },
      { key: 'name', w: 150, align: 'left' },
      { key: 'adv', w: 84, align: 'right' },
      { key: 'on', w: 50, align: 'center' },
      { key: 'off', w: 50, align: 'center' },
      { key: 'rem', w: 141.28, align: 'left' },
    ];

    const pageStreams = [];
    let cmds = [];
    let y = PAGE_H - 42;

    const setFillGray = (g) => cmds.push(`${g} g`);
    const setStrokeGray = (g) => cmds.push(`${g} G`);
    const drawRect = (x, bottomY, w, h, fillGray = null, stroke = true) => {
      if (fillGray !== null) {
        setFillGray(fillGray);
        cmds.push(`${x.toFixed(2)} ${bottomY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
      }
      if (stroke) {
        setStrokeGray(0.15);
        cmds.push('0.75 w');
        cmds.push(`${x.toFixed(2)} ${bottomY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
      }
    };
    const drawText = (text, x, baselineY, fontKey, size, gray = 0.05) => {
      if (!text) return;
      cmds.push('BT');
      cmds.push(`/${fontKey} ${size} Tf`);
      cmds.push(`${gray} g`);
      cmds.push(`1 0 0 1 ${x.toFixed(2)} ${baselineY.toFixed(2)} Tm`);
      cmds.push(`(${pdfEscape(text)}) Tj`);
      cmds.push('ET');
    };

    const drawPageHeader = (isContinuation = false) => {
      y = PAGE_H - 42;
      const headerText = 'LIMAC ENGINEERING (PVT) LTD';
      const headerW = measureText(headerText, 16, true);
      drawText(headerText, (PAGE_W - headerW) / 2, y - 14, 'F3', 16);
      y -= 30;

      if (!isContinuation) {
        const metaRows = [
          { label: 'SITE', value: `:- ${sheet.site || ''}`.trimEnd(), fill: 0.85 },
          { label: 'ATTENDANCE DATE', value: `:- ${formatDisplayDate(sheet.attendanceDate)}`.trimEnd(), fill: null },
          { label: 'ADVANCE DATE', value: `:- ${formatDisplayDate(sheet.advanceDate)}`.trimEnd(), fill: null },
        ];
        const metaH = 20;
        for (const mr of metaRows) {
          drawRect(MARGIN_X, y - metaH, TABLE_W, metaH, mr.fill, true);
          const baseline = y - 13.5;
          drawText(mr.label, MARGIN_X + 6, baseline, 'F2', 10);
          drawText(mr.value, MARGIN_X + 122, baseline, 'F2', 10);
          y -= metaH;
        }
      }

      const titleH = 22;
      drawRect(MARGIN_X, y - titleH, TABLE_W, titleH, 0.95, true);
      const titleText = isContinuation ? 'Attendance Sheet (Continued)' : 'Attendance Sheet';
      const titleW = measureText(titleText, 11.5, true);
      drawText(titleText, MARGIN_X + (TABLE_W - titleW) / 2, y - 15, 'F2', 11.5);
      y -= titleH;

      const colHdrH = 28;
      drawRect(MARGIN_X, y - colHdrH, TABLE_W, colHdrH, 0.97, true);
      let cx = MARGIN_X;
      for (let i = 0; i < COLS.length; i++) {
        if (i > 0) {
          cmds.push(`${cx.toFixed(2)} ${y.toFixed(2)} m ${cx.toFixed(2)} ${(y - colHdrH).toFixed(2)} l S`);
        }
        const col = COLS[i];
        if (col.key === 'adv') {
          drawText('DAILY', cx + (col.w - measureText('DAILY', 8.5, true)) / 2, y - 11.5, 'F2', 8.5);
          drawText('ADVANCE', cx + (col.w - measureText('ADVANCE', 8.5, true)) / 2, y - 22, 'F2', 8.5);
        } else {
          const labels = { no: 'NO', name: 'NAME OF THE PERSON', on: 'ON', off: 'OFF', rem: 'Remark' };
          const lbl = labels[col.key];
          drawText(lbl, cx + (col.w - measureText(lbl, 9, true)) / 2, y - 17, 'F2', 9);
        }
        cx += col.w;
      }
      y -= colHdrH;
    };

    const ensureSpace = (neededH) => {
      if (y - neededH < BOTTOM_LIMIT) {
        pageStreams.push(cmds.join('\n'));
        cmds = [];
        drawPageHeader(true);
      }
    };

    const drawRow = (cells, { bold = false, fill = null, rowH = 19, isGrandTotal = false } = {}) => {
      ensureSpace(rowH);
      drawRect(MARGIN_X, y - rowH, TABLE_W, rowH, fill, true);
      let x = MARGIN_X;
      const fontKey = bold ? 'F2' : 'F1';
      const fontSize = isGrandTotal ? 10.5 : 9.5;
      const baseline = y - (rowH / 2 + fontSize * 0.34);

      for (let i = 0; i < COLS.length; i++) {
        if (i > 0) {
          cmds.push(`${x.toFixed(2)} ${y.toFixed(2)} m ${x.toFixed(2)} ${(y - rowH).toFixed(2)} l S`);
        }
        const col = COLS[i];
        const val = cells[col.key] || '';
        if (val) {
          const tw = measureText(val, fontSize, bold);
          let tx = x + 6;
          const align = isGrandTotal && col.key === 'name' ? 'center' : col.align;
          if (align === 'center') tx = x + (col.w - tw) / 2;
          else if (align === 'right') tx = x + col.w - tw - 6;
          drawText(val, tx, baseline, fontKey, fontSize);
        }
        x += col.w;
      }
      y -= rowH;
    };

    drawPageHeader(false);

    let grandTotal = 0;
    for (const sec of sheet.sections) {
      ensureSpace(39);
      const secH = 20;
      drawRect(MARGIN_X, y - secH, TABLE_W, secH, 0.93, true);
      drawText(sec.title || '', MARGIN_X + 6, y - 13.5, 'F2', 10);
      y -= secH;

      let secTotal = 0;
      sec.rows.forEach((r, idx) => {
        const num = parseAmount(r.adv);
        secTotal += num;
        drawRow({
          no: String(idx + 1).padStart(2, '0'),
          name: r.name || '',
          adv: num > 0 ? formatMoney(num) : '',
          on: r.on || '',
          off: r.off || '',
          rem: r.rem || '',
        }, { rowH: 19 });
      });

      grandTotal += secTotal;
      drawRow(
        { no: '', name: 'Total', adv: secTotal > 0 ? formatMoney(secTotal) : '-', on: '', off: '', rem: '' },
        { bold: true, fill: 0.98, rowH: 19.5 }
      );
    }

    drawRow(
      { no: '', name: 'TOTAL AMOUNT', adv: formatMoney(grandTotal), on: '', off: '', rem: '' },
      { bold: true, fill: 0.85, rowH: 25, isGrandTotal: true }
    );

    pageStreams.push(cmds.join('\n'));

    // Assemble PDF 1.4
    const objects = [];
    const addObj = (content) => { objects.push(content); return objects.length; };
    const catalogId = addObj('');
    const pagesId = addObj('');
    const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
    const f3Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>');

    const pageIds = [];
    for (const stream of pageStreams) {
      const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R /F3 ${f3Id} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    }

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (let i = 0; i < objects.length; i++) {
      offsets.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    }
    const xrefPos = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
    return bytes;
  }

  root.getElementById('btnDownloadPdf').addEventListener('click', () => {
    const sheet = currentSheet();
    if(typeof browserExport==="function" && browserExport())return;
    const pdfBytes = generatePdfBytes(sheet);
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeSite = (sheet.site || 'Attendance_Sheet').replace(/[^a-z0-9]+/gi, '_');
    const datePart = sheet.advanceDate || state.activeKey;
    a.href = url;
    a.download = `Daily Advance_Sheet_${safeSite}_${datePart}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  renderAll();

}
