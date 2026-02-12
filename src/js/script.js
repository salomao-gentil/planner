(() => {
  const $ = (sel, el=document) => el.querySelector(sel);
  const $$ = (sel, el=document) => Array.from(el.querySelectorAll(sel));

  const DOW = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const LS_KEY = "rotinaSemanal_vApple";

  // Helpers
  const pad2 = (n) => String(n).padStart(2, "0");
  const formatDate = (d) => `${pad2(d.getDate())}/${pad2(d.getMonth()+1)}`;

  function startOfWeek(date){
    const d = new Date(date);
    const day = d.getDay(); // 0=Dom, 1=Seg...
    // Ajuste: No Brasil a semana começa domingo ou segunda?
    // Seu código original assumia Segunda como início (day===0 ? -6).
    const diff = (day === 0 ? -6 : 1 - day);
    d.setDate(d.getDate() + diff);
    d.setHours(0,0,0,0);
    return d;
  }
  const addDays = (date, n) => { const d = new Date(date); d.setDate(d.getDate()+n); return d; };
  const weekKey = (ws) => `${ws.getFullYear()}-${pad2(ws.getMonth()+1)}-${pad2(ws.getDate())}`;
  const uid = () => Math.random().toString(16).slice(2) + "-" + Date.now().toString(16);
  const safeText = (s) => (s ?? "").toString().replace(/[<>]/g, "");

  const timeToMin = (t) => {
    if(!t) return null;
    const [h,m] = t.split(":").map(Number);
    if(Number.isNaN(h) || Number.isNaN(m)) return null;
    return h*60 + m;
  };
  const minToTime = (min) => `${pad2(Math.floor(min/60))}:${pad2(min%60)}`;

  // Storage
  function loadState(){
    try{
      const raw = localStorage.getItem(LS_KEY);
      if(!raw) return { weeks:{}, showDone:true, view:"kanban", theme:"light" };
      const st = JSON.parse(raw);
      if(!st.weeks) st.weeks = {};
      if(typeof st.showDone !== "boolean") st.showDone = true;
      if(!st.view) st.view = "kanban";
      if(!st.theme) st.theme = "light";
      return st;
    }catch{
      return { weeks:{}, showDone:true, view:"kanban", theme:"light" };
    }
  }
  const state = loadState();
  const saveState = () => localStorage.setItem(LS_KEY, JSON.stringify(state));

  // Toast
  function toast(type, title, message, timeout=2200){
    const wrap = $("#toastWrap");
    if(!wrap) return;
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.innerHTML = `
      <div class="dot" aria-hidden="true"></div>
      <div>
        <h5>${safeText(title)}</h5>
        <p>${safeText(message)}</p>
      </div>
      <button class="x" aria-label="Fechar">×</button>
    `;
    wrap.appendChild(el);

    const close = () => {
      el.classList.add("out");
      setTimeout(() => { if(el.parentElement) el.remove(); }, 230);
    };
    $(".x", el).addEventListener("click", close);
    setTimeout(close, timeout);
  }

  // State
  let currentWeekStart = startOfWeek(new Date());
  let editingId = null;
  let modalSubtasks = [];
  let draggingId = null;
  const dropMarker = document.createElement("div");
  dropMarker.className = "dropMarker";

  // Elements
  const intro = $("#intro");
  const skeleton = $("#skeleton");
  const weekStage = $("#weekStage");
  const weekView = $("#weekView");
  const grid = $("#grid");
  const calendar = $("#calendar");
  const weekLabel = $("#weekLabel");
  const hint = $("#hint");

  const backdrop = $("#backdrop");
  const addTaskBtn = $("#addTask");
  const prevWeekBtn = $("#prevWeek");
  const nextWeekBtn = $("#nextWeek");
  const exportCSVBtn = $("#exportCSV");
  const exportPDFBtn = $("#exportPDF");

  const toggleDone = $("#toggleDone");
  const toggleTheme = $("#toggleTheme");
  const viewKanbanBtn = $("#viewKanban");
  const viewCalendarBtn = $("#viewCalendar");

  const taskForm = $("#taskForm");
  const titleInput = $("#title");
  const daySelect = $("#day");
  const prioritySelect = $("#priority");
  const startTimeInput = $("#startTime");
  const endTimeInput = $("#endTime");
  const notesInput = $("#notes");

  const subInput = $("#subInput");
  const addSubBtn = $("#addSubBtn");
  const subList = $("#subList");

  // Skeleton builder
  function buildSkeleton(){
    skeleton.innerHTML = "";
    for(let i=0;i<7;i++){
      const col = document.createElement("div");
      col.className = "skCol";
      col.innerHTML = `
        <div class="shimmer skLine w60"></div>
        <div class="shimmer skLine w85"></div>
        <div class="shimmer skCard"></div>
        <div class="shimmer skCard"></div>
        <div class="shimmer skCard"></div>
      `;
      skeleton.appendChild(col);
    }
  }

  // Theme + view
  function applyTheme(theme){
    document.documentElement.setAttribute("data-theme", theme);
    state.theme = theme;
    saveState();
    const isLight = theme === "light";
    if(toggleTheme) {
        toggleTheme.dataset.on = String(isLight);
        toggleTheme.setAttribute("aria-checked", String(isLight));
    }
  }

  function applyView(view){
    state.view = view;
    saveState();
    const isKanban = view === "kanban";
    grid.hidden = !isKanban;
    calendar.hidden = isKanban;
    viewKanbanBtn.setAttribute("aria-selected", String(isKanban));
    viewCalendarBtn.setAttribute("aria-selected", String(!isKanban));
    hint.textContent = isKanban ? "Arraste para mover e reordenar" : "Clique no bloco para editar";
  }

  // Modal
  function openModal(mode="create", task=null){
    editingId = (mode==="edit" && task) ? task.id : null;

    $("#modalTitle").textContent = editingId ? "Editar tarefa" : "Nova tarefa";
    $("#modalSubtitle").textContent = editingId ? "Ajuste detalhes com precisão." : "Crie com clareza.";

    if(task){
      titleInput.value = task.title ?? "";
      daySelect.value = task.day ?? "0";
      prioritySelect.value = task.priority ?? "media";
      notesInput.value = task.notes ?? "";
      startTimeInput.value = task.startTime ?? "";
      endTimeInput.value = task.endTime ?? "";
      modalSubtasks = Array.isArray(task.subtasks)
        ? task.subtasks.map(s => ({ id: s.id ?? uid(), text: s.text ?? "", done: !!s.done }))
        : [];
    }else{
      // Se estiver abrindo vazio, usa o dia selecionado atualmente (se formos adicionar)
      // Se não, usa 0. Se já estiver no select, mantemos.
      if(daySelect.value === "") daySelect.value = "0";
      
      titleInput.value = "";
      prioritySelect.value = "media";
      notesInput.value = "";
      startTimeInput.value = "";
      endTimeInput.value = "";
      modalSubtasks = [];
    }

    renderSubtasks();
    backdrop.classList.add("show");
    backdrop.setAttribute("aria-hidden","false");
    setTimeout(()=>titleInput.focus(), 50);
  }

  function closeModal(){
    backdrop.classList.remove("show");
    backdrop.setAttribute("aria-hidden","true");
    editingId = null;
    titleInput.classList.remove("error");
    modalSubtasks = [];
    subInput.value = "";
  }

  $("#closeModal").addEventListener("click", closeModal);
  $("#cancelBtn").addEventListener("click", closeModal);
  backdrop.addEventListener("click", (e)=>{ if(e.target===backdrop) closeModal(); });
  document.addEventListener("keydown", (e)=>{ if(e.key==="Escape" && backdrop.classList.contains("show")) closeModal(); });

  // Subtasks
  function renderSubtasks(){
    subList.innerHTML = "";
    if(modalSubtasks.length===0){
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.textContent = "Sem subtarefas.";
      subList.appendChild(empty);
      return;
    }
    for(const s of modalSubtasks){
      const row = document.createElement("div");
      row.className = "subItem" + (s.done ? " done" : "");
      row.innerHTML = `
        <input type="checkbox" ${s.done ? "checked":""} aria-label="Concluir subtarefa" />
        <div class="subItemText">${safeText(s.text)}</div>
        <button type="button" class="subX" aria-label="Remover subtarefa">×</button>
      `;
      $("input", row).addEventListener("change", (ev)=>{
        s.done = ev.target.checked;
        row.classList.toggle("done", s.done);
      });
      $(".subX", row).addEventListener("click", ()=>{
        modalSubtasks = modalSubtasks.filter(x => x.id !== s.id);
        renderSubtasks();
      });
      subList.appendChild(row);
    }
  }

  function addSubtaskFromInput(){
    const text = subInput.value.trim();
    if(!text) return;
    modalSubtasks.push({ id: uid(), text, done:false });
    subInput.value = "";
    renderSubtasks();
    subInput.focus();
  }
  addSubBtn.addEventListener("click", addSubtaskFromInput);
  subInput.addEventListener("keydown", (e)=>{ if(e.key==="Enter"){ e.preventDefault(); addSubtaskFromInput(); }});

  // Day select
  function populateDaySelect(weekStart){
    const currentVal = daySelect.value;
    daySelect.innerHTML = "";
    for(let i=0;i<7;i++){
      const dt = addDays(weekStart, i);
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = `${DOW[i]} • ${formatDate(dt)}`;
      daySelect.appendChild(opt);
    }
    // Tenta manter a seleção
    if(currentVal && Number(currentVal) >=0 && Number(currentVal) <=6) {
        daySelect.value = currentVal;
    }
  }

  // Data model
  function ensureWeek(weekStart){
    const key = weekKey(weekStart);
    if(!state.weeks[key]) state.weeks[key] = { tasks: [] };
    return state.weeks[key];
  }
  function getWeekTasks(weekStart){
    const wk = ensureWeek(weekStart);
    // Sanitização e migração de dados
    wk.tasks = (wk.tasks ?? []).map(t => ({
      id: t.id ?? uid(),
      title: t.title ?? "",
      day: t.day ?? "0",
      priority: t.priority ?? "media",
      notes: t.notes ?? "",
      done: !!t.done,
      order: typeof t.order === "number" ? t.order : 0,
      createdAt: t.createdAt ?? Date.now(),
      startTime: t.startTime ?? "",
      endTime: t.endTime ?? "",
      subtasks: Array.isArray(t.subtasks) ? t.subtasks : []
    }));
    return wk.tasks;
  }
  function setWeekTasks(weekStart, tasks){
    ensureWeek(weekStart).tasks = tasks;
    saveState();
  }

  // UI helpers
  function renderWeekLabel(weekStart){
    const end = addDays(weekStart, 6);
    weekLabel.innerHTML = `Semana <b>${formatDate(weekStart)}</b> — <b>${formatDate(end)}</b> • <span style="font-family:var(--mono);">${weekKey(weekStart)}</span>`;
  }
  function groupTasksByDay(tasks){
    const grouped = Array.from({length:7}, () => []);
    for(const t of tasks){
      const d = Number(t.day ?? 0);
      if(grouped[d]) grouped[d].push(t);
    }
    return grouped;
  }
  function subtasksProgress(task){
    const subs = Array.isArray(task.subtasks) ? task.subtasks : [];
    if(subs.length===0) return null;
    const done = subs.filter(s=>s.done).length;
    return `${done}/${subs.length}`;
  }

  // Render Kanban
  function renderKanban(weekStart){
    grid.innerHTML = "";
    const tasks = getWeekTasks(weekStart);
    const grouped = groupTasksByDay(tasks);

    for(let i=0;i<7;i++){
      const dt = addDays(weekStart, i);
      const col = document.createElement("div");
      col.className = "col";
      col.dataset.day = String(i);
      col.innerHTML = `
        <div class="colHead">
          <div>
            <div class="dow">${DOW[i]}</div>
            <div class="date">${formatDate(dt)}</div>
          </div>
          <button class="iconBtn" data-add="${i}" aria-label="Adicionar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 13H13v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
          </button>
        </div>
        <div class="tasks" id="tasks-${i}"></div>
      `;
      grid.appendChild(col);

      const list = $(`#tasks-${i}`, col);
      const dayTasks = grouped[i]
        .filter(t => state.showDone ? true : !t.done)
        .sort((a,b)=> (a.order ?? 0) - (b.order ?? 0));

      if(dayTasks.length===0){
        // Mantém área de drop mesmo vazio
        list.style.minHeight = "40px";
      }else{
        for(const task of dayTasks) list.appendChild(renderCard(task));
      }

      bindSortableList(list, i);
    }

    $$("[data-add]").forEach(btn=>{
      btn.addEventListener("click", ()=>{
        daySelect.value = btn.dataset.add;
        openModal("create");
      });
    });
  }

  function renderCard(task){
    const card = document.createElement("div");
    card.className = "card" + (task.done ? " done" : "");
    card.draggable = true;
    card.tabIndex = 0;
    card.dataset.id = task.id;
    card.dataset.day = task.day;

    const prioClass = `prio-${task.priority ?? "media"}`;
    const prioLabel = (task.priority ?? "media").toUpperCase();
    const prog = subtasksProgress(task);

    const timeTag = (task.startTime || task.endTime)
      ? `<span class="tag">⏱ ${safeText(task.startTime || "--")}–${safeText(task.endTime || "--")}</span>`
      : "";
    const subTag = prog ? `<span class="tag">☑ ${prog}</span>` : "";

    card.innerHTML = `
      <button class="check" aria-label="Concluir">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"></path></svg>
      </button>

      <div class="content">
        <h4 title="${safeText(task.title)}">${safeText(task.title)}</h4>
        <div class="meta">
          <span class="tag ${prioClass}">${prioLabel}</span>
          ${timeTag}
          ${subTag}
          ${task.notes ? `<span class="tag">📝</span>` : ""}
          ${task.done ? `<span class="tag" style="border-color:rgba(52,199,89,.30);background:rgba(52,199,89,.08)">✅</span>` : ""}
        </div>
      </div>

      <div class="actions">
        <button class="iconBtn edit" aria-label="Editar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm2.92 2.83H5v-.92l8.06-8.06.92.92L5.92 20.08zM20.71 7.04a1.003 1.003 0 0 0 0-1.42L18.37 3.29a1.003 1.003 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.84-1.83z"/></svg>
        </button>
        <button class="iconBtn del" aria-label="Excluir">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
        </button>
      </div>
    `;

    $(".check", card).addEventListener("click", (e)=>{ e.stopPropagation(); toggleTaskDone(task.id); });
    $(".edit", card).addEventListener("click", (e)=>{ e.stopPropagation(); openModal("edit", task); });
    $(".del", card).addEventListener("click", (e)=>{ e.stopPropagation(); removeTaskAnimated(task.id, card); });

    card.addEventListener("dragstart", (e)=>{
      draggingId = task.id;
      card.classList.add("dragging");
      e.dataTransfer.setData("text/plain", task.id);
      e.dataTransfer.effectAllowed = "move";
    });
    card.addEventListener("dragend", ()=>{
      draggingId = null;
      card.classList.remove("dragging");
      if(dropMarker.parentElement) dropMarker.remove();
    });

    return card;
  }

  // Sortable Logic (Desktop)
  function getDragAfterElement(container, y){
    const els = [...container.querySelectorAll(".card:not(.dragging)")];
    return els.reduce((closest, child) => {
        const box = child.getBoundingClientRect();
        const offset = y - box.top - box.height / 2;
        if(offset < 0 && offset > closest.offset) {
            return { offset: offset, element: child };
        } else {
            return closest;
        }
    }, { offset: Number.NEGATIVE_INFINITY }).element;
  }

  function bindSortableList(listEl, dayIndex){
    listEl.addEventListener("dragover", (e)=>{
      e.preventDefault();
      // Remove marcador se estiver em outra lista
      if(dropMarker.parentElement && dropMarker.parentElement !== listEl) {
        dropMarker.remove();
      }
      
      const afterEl = getDragAfterElement(listEl, e.clientY);
      
      // Limpa mensagem vazia se existir
      const emptyMsg = Array.from(listEl.childNodes).find(n => n.nodeType === 3 || (n.tagName === 'DIV' && !n.classList.contains('card') && !n.classList.contains('dropMarker')));
      if(emptyMsg && emptyMsg.textContent === "Sem tarefas.") emptyMsg.remove();

      if(afterEl == null) {
        listEl.appendChild(dropMarker);
      } else {
        listEl.insertBefore(dropMarker, afterEl);
      }
    });

    listEl.addEventListener("drop", (e)=>{
      e.preventDefault();
      const id = e.dataTransfer.getData("text/plain") || draggingId;
      if(!id) return;

      const dragged = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
      // Verifica se o drop foi válido (dentro de uma lista com o marker)
      if(dragged && dropMarker.parentElement === listEl){
        listEl.insertBefore(dragged, dropMarker);
        dropMarker.remove();
        
        // Atualiza a lógica
        persistOrderFromDOM(dayIndex);
        
        // Atualiza o dia da tarefa se mudou de coluna
        const tasks = getWeekTasks(currentWeekStart);
        const t = tasks.find(x => x.id === id);
        if(t && Number(t.day) !== dayIndex){
          t.day = String(dayIndex);
          setWeekTasks(currentWeekStart, tasks);
        }
        // Re-renderiza para garantir limpeza e ordenação
        renderAll(currentWeekStart);
      }
    });
  }

  function persistOrderFromDOM(dayIndex){
    const tasks = getWeekTasks(currentWeekStart);
    const list = document.querySelector(`#tasks-${dayIndex}`);
    if(!list) return;

    const ids = [...list.querySelectorAll(".card")].map(el => el.dataset.id);
    let order = 0;
    for(const id of ids){
      const t = tasks.find(x => x.id === id);
      if(t){ t.order = order++; t.day = String(dayIndex); }
    }
    setWeekTasks(currentWeekStart, tasks);
  }

  // Calendar
  const CAL_START = 6; // 06:00
  const CAL_END = 23;  // 23:00
  const CAL_HOURS = CAL_END - CAL_START + 1;
  const HOUR_HEIGHT = 48; // Igual ao CSS

  function renderCalendar(weekStart){
    calendar.innerHTML = "";

    const head = document.createElement("div");
    head.className = "calHead";
    head.innerHTML = `<div class="cell"></div>` + DOW.map((d,i)=>{
      const dt = addDays(weekStart, i);
      return `<div class="cell"><b>${d}</b><div class="muted" style="margin-top:2px">${formatDate(dt)}</div></div>`;
    }).join("");
    calendar.appendChild(head);

    const body = document.createElement("div");
    body.className = "calBody";

    const timeCol = document.createElement("div");
    timeCol.className = "timeCol";
    for(let h=CAL_START; h<=CAL_END; h++){
      const cell = document.createElement("div");
      cell.className = "timeCell";
      cell.textContent = `${pad2(h)}:00`;
      timeCol.appendChild(cell);
    }
    body.appendChild(timeCol);

    const dayCols = [];
    for(let d=0; d<7; d++){
      const dayCol = document.createElement("div");
      dayCol.className = "dayCol";
      for(let h=CAL_START; h<=CAL_END; h++){
        const row = document.createElement("div");
        row.className = "hourRow";
        dayCol.appendChild(row);
      }
      const inner = document.createElement("div");
      inner.className = "dayColInner";
      dayCol.appendChild(inner);
      dayCols.push(inner);
      body.appendChild(dayCol);
    }
    body.style.height = `${CAL_HOURS * HOUR_HEIGHT + 20}px`; // Altura forçada para scroll funcionar
    calendar.appendChild(body);

    const tasks = getWeekTasks(weekStart).filter(t => state.showDone ? true : !t.done);

    for(const t of tasks){
      const day = Number(t.day ?? 0);
      const host = dayCols[day];
      if(!host) continue;

      const start = timeToMin(t.startTime);
      let end = timeToMin(t.endTime);

      let topMin, heightMin;
      // Se não tem hora, coloca no topo como "All day" (simulado)
      if(start == null){
         // Ignoramos tarefas sem hora no visual de calendário ou colocamos às 06:00
         topMin = CAL_START*60; heightMin = 30;
      } else {
         // Clamping visual: Se começa antes das 6, mostra cortado ou no início
         topMin = Math.max(start, CAL_START*60);
         
         if(end == null || end <= start) end = start + 60;
         // Clamping final
         const clampedEnd = Math.min(end, (CAL_END+1)*60);
         
         heightMin = clampedEnd - topMin;
         if (heightMin < 20) heightMin = 20; // Altura mínima visual
      }

      // Converte minutos relativos ao início do calendário em pixels
      const offsetMin = topMin - (CAL_START*60);
      const topPx = (offsetMin / 60) * HOUR_HEIGHT;
      const heightPx = (heightMin / 60) * HOUR_HEIGHT;

      // Se a tarefa começa depois do fim do calendário, não mostra (ou mostra no fim)
      if (topMin >= (CAL_END+1)*60) continue; 

      const block = document.createElement("div");
      block.className = "calTask" + (t.done ? " done" : "");
      block.style.top = `${topPx}px`;
      block.style.height = `${heightPx}px`;

      const timeLabel = (t.startTime || t.endTime)
        ? `${safeText(t.startTime || "")} - ${safeText(t.endTime || "")}`
        : "Sem horário";

      block.innerHTML = `
        <p class="tTitle" title="${safeText(t.title)}">${safeText(t.title)}</p>
        <div class="tMeta">${timeLabel}</div>
      `;
      block.addEventListener("click", ()=> openModal("edit", t));
      host.appendChild(block);
    }
  }

  // CRUD
  function addTask(data){
    const tasks = getWeekTasks(currentWeekStart);
    const day = Number(data.day);
    const maxOrder = Math.max(-1, ...tasks.filter(t => Number(t.day)===day).map(t => t.order ?? 0));

    tasks.push({
      id: uid(),
      title: data.title,
      day: String(day),
      priority: data.priority,
      notes: data.notes,
      done:false,
      order: maxOrder + 1,
      createdAt: Date.now(),
      startTime: data.startTime || "",
      endTime: data.endTime || "",
      subtasks: data.subtasks || []
    });

    setWeekTasks(currentWeekStart, tasks);
    toast("ok","Salvo","Tarefa adicionada.", 1600);
  }

  function updateTask(id, data){
    const tasks = getWeekTasks(currentWeekStart);
    const idx = tasks.findIndex(t => t.id === id);
    if(idx < 0) return;

    const prevDay = Number(tasks[idx].day);
    const newDay = Number(data.day);

    tasks[idx].title = data.title;
    tasks[idx].priority = data.priority;
    tasks[idx].notes = data.notes;
    tasks[idx].startTime = data.startTime || "";
    tasks[idx].endTime = data.endTime || "";
    tasks[idx].subtasks = data.subtasks || [];

    if(prevDay !== newDay){
      tasks[idx].day = String(newDay);
      const maxOrder = Math.max(-1, ...tasks.filter(t => Number(t.day)===newDay).map(t => t.order ?? 0));
      tasks[idx].order = maxOrder + 1;
    }

    setWeekTasks(currentWeekStart, tasks);
    toast("ok","Atualizado","Tarefa editada.", 1500);
  }

  function toggleTaskDone(id){
    const tasks = getWeekTasks(currentWeekStart);
    const idx = tasks.findIndex(t => t.id === id);
    if(idx < 0) return;
    tasks[idx].done = !tasks[idx].done;
    setWeekTasks(currentWeekStart, tasks);
    toast("ok","Status", tasks[idx].done ? "Concluída 🎉" : "Reaberta ✅", 1300);
    renderAll(currentWeekStart);
  }

  function removeTaskAnimated(id, cardEl){
    const el = cardEl || document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if(el){
      el.animate(
        [{ transform:"translateY(0)", opacity:1 }, { transform:"translateY(8px)", opacity:0 }],
        { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" }
      ).onfinish = () => removeTask(id);
    } else removeTask(id);
  }

  function removeTask(id){
    const tasks = getWeekTasks(currentWeekStart).filter(t => t.id !== id);
    setWeekTasks(currentWeekStart, tasks);
    toast("bad","Excluída","Tarefa removida.", 1400);
    renderAll(currentWeekStart);
  }

  // Render router
  function renderAll(weekStart){
    if(state.view === "kanban") renderKanban(weekStart);
    else renderCalendar(weekStart);
  }

  // Exports
  function csvEscape(value){
    const s = (value ?? "").toString().replace(/\r?\n/g, " ");
    if(/[",;]/.test(s)) return `"${s.replace(/"/g,'""')}"`;
    return s;
  }

  function exportCSV(){
    const tasks = getWeekTasks(currentWeekStart);
    const wk = weekKey(currentWeekStart);
    const header = ["weekKey","dayIndex","dayName","date","title","priority","done","startTime","endTime","notes","subtasks"];
    const lines = [header.join(";")];

    for(const t of tasks){
      const day = Number(t.day ?? 0);
      const dt = addDays(currentWeekStart, day);
      lines.push([
        wk, day, DOW[day], formatDate(dt),
        csvEscape(t.title),
        csvEscape(t.priority),
        t.done ? "true" : "false",
        csvEscape(t.startTime),
        csvEscape(t.endTime),
        csvEscape(t.notes),
        csvEscape(JSON.stringify(t.subtasks ?? []))
      ].join(";"));
    }

    const blob = new Blob([lines.join("\n")], { type:"text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rotina_${wk}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("ok","Exportado","CSV baixado.", 1400);
  }

  function exportPDF(){
    // print-friendly window
    const wk = weekKey(currentWeekStart);
    const end = addDays(currentWeekStart, 6);
    const tasks = getWeekTasks(currentWeekStart).slice()
      .sort((a,b)=> Number(a.day)-Number(b.day) || (a.order ?? 0)-(b.order ?? 0));

    const grouped = groupTasksByDay(tasks);

    // Estilos melhorados para impressão
    const html = `
      <!doctype html><html lang="pt-BR"><head>
      <meta charset="utf-8" /><title>Rotina ${wk}</title>
      <style>
        body{ font-family: -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif; margin: 30px; color:#111; line-height: 1.4; }
        h1{ font-size: 24px; margin:0 0 10px; border-bottom: 2px solid #eee; padding-bottom: 10px; }
        .muted{ color:#666; font-size: 14px; margin:0 0 20px; }
        .day{ margin-bottom: 25px; page-break-inside: avoid; }
        .day h2{ font-size: 18px; margin: 0 0 10px; color: #000; background: #f5f5f5; padding: 5px 10px; border-radius: 6px; }
        .item{ padding: 8px 0; border-bottom: 1px solid #eee; }
        .top{ display:flex; justify-content:space-between; gap:12px; }
        .title{ font-weight: 600; font-size: 15px; }
        .meta{ font-size: 12px; color:#555; margin-top: 2px; }
        ul{ margin: 4px 0 0 18px; padding: 0; }
        li { font-size: 12px; color: #444; }
        .done{ opacity: .6; }
        .done .title { text-decoration: line-through; }
      </style></head><body>
      <h1>Rotina Semanal</h1>
      <p class="muted">Semana de ${formatDate(currentWeekStart)} a ${formatDate(end)}</p>
      ${grouped.map((arr,i)=>{
        const dt = addDays(currentWeekStart, i);
        if(arr.length === 0) return ""; // Não imprime dias vazios para economizar papel
        const items = arr.map(t=>{
          const time = (t.startTime||t.endTime) ? `${safeText(t.startTime||"--")} - ${safeText(t.endTime||"--")}` : "";
          const timeStr = time ? ` • ⏰ ${time}` : "";
          const subs = Array.isArray(t.subtasks) ? t.subtasks : [];
          const subsHtml = subs.length ? `<ul>${subs.map(s=>`<li class="${s.done?'done':''}">- ${safeText(s.text)}</li>`).join("")}</ul>` : "";
          const notes = t.notes ? `<div class="meta" style="font-style:italic">${safeText(t.notes)}</div>` : "";
          return `<div class="item ${t.done?'done':''}">
            <div class="top">
              <div class="title">${t.done ? "✅ " : "⬜ "}${safeText(t.title)}</div>
            </div>
            <div class="meta">PRIO: ${(t.priority??"media").toUpperCase()}${timeStr}</div>
            ${notes}${subsHtml}
          </div>`;
        }).join("");
        return `<div class="day"><h2>${DOW[i]} • ${formatDate(dt)}</h2>${items}</div>`;
      }).join("")}
      <script>window.onload=()=>setTimeout(()=>window.print(),200);</script>
      </body></html>
    `;
    const w = window.open("", "_blank", "width=900,height=700");
    if(w){
        w.document.open(); w.document.write(html); w.document.close();
    } else {
        toast("bad", "Erro", "Pop-up bloqueado. Permita pop-ups para imprimir.");
    }
  }

  // Navigation + view animation
  function slideWeek(direction){
    // Removido cloneNode complexo que causava problemas de ID duplicado e eventos
    // Nova abordagem simples com CSS Animation na div principal
    
    // 1. Remove classes antigas
    weekView.classList.remove("slideLeftOut", "slideLeftIn", "slideRightOut", "slideRightIn");
    
    // Força reflow
    void weekView.offsetWidth;

    // 2. Aplica animação de entrada
    if(direction === "next"){
        weekView.classList.add("slideLeftIn");
    } else {
        weekView.classList.add("slideRightIn");
    }
  }

  function setWeek(weekStart, direction=null){
    currentWeekStart = weekStart;
    populateDaySelect(currentWeekStart);
    renderWeekLabel(currentWeekStart);
    renderAll(currentWeekStart); // Renderiza primeiro para o conteúdo novo aparecer
    if(direction) slideWeek(direction); // Anima a entrada
  }

  // Events
  addTaskBtn.addEventListener("click", ()=>{ 
      // Não reseta o diaSelect para 0 aqui, usa o padrão do openModal
      openModal("create"); 
  });
  prevWeekBtn.addEventListener("click", ()=> setWeek(addDays(currentWeekStart,-7), "prev"));
  nextWeekBtn.addEventListener("click", ()=> setWeek(addDays(currentWeekStart, 7), "next"));
  exportCSVBtn.addEventListener("click", exportCSV);
  exportPDFBtn.addEventListener("click", exportPDF);

  toggleDone.addEventListener("click", ()=>{
    const on = toggleDone.dataset.on === "true";
    const next = !on;
    toggleDone.dataset.on = String(next);
    toggleDone.setAttribute("aria-checked", String(next));
    state.showDone = next;
    saveState();
    renderAll(currentWeekStart);
  });

  toggleTheme.addEventListener("click", ()=>{
    const isLight = toggleTheme.dataset.on === "true";
    applyTheme(isLight ? "dark" : "light");
    // Removido toast repetitivo, a mudança visual é feedback suficiente
  });

  viewKanbanBtn.addEventListener("click", ()=>{ applyView("kanban"); renderAll(currentWeekStart); });
  viewCalendarBtn.addEventListener("click", ()=>{ applyView("calendar"); renderAll(currentWeekStart); });

  // Form submit
  taskForm.addEventListener("submit", (e)=>{
    e.preventDefault();

    const title = titleInput.value.trim();
    if(!title){
      titleInput.classList.add("error");
      titleInput.focus();
      toast("bad","Atenção","O título é obrigatório.", 1600);
      return;
    }
    titleInput.classList.remove("error");

    const day = daySelect.value;
    const priority = prioritySelect.value;
    const notes = notesInput.value.trim();
    const startTime = startTimeInput.value;
    const endTime = endTimeInput.value;

    let stMin = timeToMin(startTime);
    let enMin = timeToMin(endTime);
    let fixedEnd = endTime;
    
    // Auto-ajuste simples de hora
    if(stMin != null && enMin != null && enMin <= stMin){
      enMin = stMin + 60; // 1 hora padrão se fim < inicio
      // Corrige rollover de 24h
      if (enMin >= 24*60) enMin = (24*60) - 1;
      fixedEnd = minToTime(enMin);
      toast("warn","Horário","Fim ajustado automaticamente.", 2000);
    }

    const payload = {
      title, day, priority, notes,
      startTime: startTime || "",
      endTime: fixedEnd || "",
      subtasks: modalSubtasks.map(s => ({ id: s.id, text: s.text, done: !!s.done }))
    };

    if(editingId) updateTask(editingId, payload);
    else addTask(payload);

    closeModal();
    renderAll(currentWeekStart);
  });

  // Init
  // APLICA TEMA IMEDIATAMENTE PARA EVITAR FLASH
  applyTheme(state.theme); 

  function init(){
    // Resto da inicialização
    if(toggleDone) {
        toggleDone.dataset.on = String(state.showDone);
        toggleDone.setAttribute("aria-checked", String(state.showDone));
    }
    applyView(state.view);

    buildSkeleton();
    skeleton.style.display = "grid";
    weekStage.style.display = "none";

    populateDaySelect(currentWeekStart);
    renderWeekLabel(currentWeekStart);

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delay = reduceMotion ? 0 : 400; // Reduzi delay inicial

    setTimeout(()=>{
      skeleton.style.display = "none";
      weekStage.style.display = "block";
      renderAll(currentWeekStart);

      document.body.classList.add("isLoaded");
      if(intro){
        intro.classList.add("hide");
        setTimeout(()=> intro.remove(), reduceMotion ? 0 : 520);
      }
    }, delay);
  }

  document.addEventListener("DOMContentLoaded", init);
})();