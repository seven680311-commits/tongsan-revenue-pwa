// 分店營收 PWA（純前端、可離線）
// ✅ 可在手機加到主畫面
// ✅ 老闆可改分店/房租/師傅名單（停用不刪除）/服務價格
// ✅ 日結/月結 匯出：師傅明細 + 支出明細（CSV=Excel 可開）
// ✅ PDF：用列印→存成 PDF（手機也可）
// ✅ 備份/還原（JSON）

const $ = (sel, el=document) => el.querySelector(sel);
const $$ = (sel, el=document) => Array.from(el.querySelectorAll(sel));
const uid = () => Math.floor(Date.now() + Math.random()*9999);

const DEFAULT_DB = () => ({
  version: 3,
  bossPin: "0000",
  stores: [
    { id: 1, code: "1", name: "灸舞笈 (總店)", rent: 62000, utilities: 0, fixedMisc: 0 },
    { id: 2, code: "2", name: "艾之道 (二店)", rent: 10000, utilities: 0, fixedMisc: 0 },
    { id: 3, code: "3", name: "笈緻 (三店)", rent: 30000, utilities: 0, fixedMisc: 0 },
  ],
  masters: [
    { id: 101, name: "淑慧", storeId: 1, active: true },
    { id: 102, name: "VIVIAN", storeId: 1, active: true },
    { id: 103, name: "珍珍", storeId: 1, active: true },
    { id: 104, name: "若嫻", storeId: 1, active: true },
    { id: 105, name: "惠文", storeId: 1, active: true },
    { id: 201, name: "婷婷", storeId: 2, active: true },
    { id: 202, name: "孺", storeId: 2, active: true },
    { id: 203, name: "彥如", storeId: 2, active: true },
    { id: 301, name: "佳佳", storeId: 3, active: true },
    { id: 302, name: "秀芬", storeId: 3, active: true },
  ],
  services: [
    { id: "item_1", name: "頭肩頸溫罐", price: 299, commission: 150 },
    { id: "item_2", name: "全背溫罐", price: 900, commission: 450 },
    { id: "item_3", name: "全身溫罐", price: 1500, commission: 750 },
  ],
  expenseTypes: [
    { id:"utilities", name:"水電費" },
    { id:"supplies", name:"備品採購" },
    { id:"rent", name:"店租支出" },
    { id:"maintenance", name:"維修保養" },
  ],
  transactions: [
    {
      id: 1,
      storeId: 1,
      masterId: 101,
      date: "2025-04-04",
      type: "revenue",
      category: "服務營收",
      amount: 1196,
      masterCommission: 600,
      items: { "item_1": 4 },
      productAmount: 0,
      productBonus: 0,
      note: "頭肩頸溫罐x4"
    }
  ]
});

const DB_KEY = "revenue_pwa_db_v2";
const CLOUD_CFG_KEY = "revenue_pwa_cloud_cfg_v1";

function loadCloudCfg(){
  try{
    const raw = localStorage.getItem(CLOUD_CFG_KEY);
    if(!raw) return { sheetId: "", token: "" };
    const v = JSON.parse(raw);
    return { sheetId: v.sheetId || "", token: v.token || "" };
  }catch(_){
    return { sheetId: "", token: "" };
  }
}

function saveCloudCfg(cfg){
  localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify({
    sheetId: (cfg.sheetId||"").trim(),
    token: (cfg.token||"").trim()
  }));
}

async function cloudPull(sheetId, token){
  const res = await fetch("/.netlify/functions/pull", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sheetId, token })
  });
  if(!res.ok){
    const msg = await res.text().catch(()=>"同步失敗");
    throw new Error(msg || "同步失敗");
  }
  return res.json();
}

async function cloudPush(sheetId, token, db){
  const res = await fetch("/.netlify/functions/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sheetId, token, db })
  });
  if(!res.ok){
    const msg = await res.text().catch(()=>"同步失敗");
    throw new Error(msg || "同步失敗");
  }
  return res.json();
}

function loadDB(){
  try{
    const raw = localStorage.getItem(DB_KEY);
    if(!raw) return DEFAULT_DB();
    const db = JSON.parse(raw);
    // 基本補洞
    if(!db.version) db.version = 3;
    db.stores ||= [];
    db.masters ||= [];
    db.services ||= [];
    // 新增欄位補洞（v2 -> v3）
    db.stores.forEach(st=>{
      if(typeof st.utilities !== "number") st.utilities = Number(st.utilities||0) || 0;
      if(typeof st.fixedMisc !== "number") st.fixedMisc = Number(st.fixedMisc||0) || 0;
    });

    db.expenseTypes ||= DEFAULT_DB().expenseTypes;
    db.transactions ||= [];
    if(typeof db.bossPin !== "string") db.bossPin = "0000";
    return db;
  }catch(e){
    console.error(e);
    return DEFAULT_DB();
  }
}
function saveDB(){
  localStorage.setItem(DB_KEY, JSON.stringify(state.db));
}

function todayISO(){
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,"0");
  const dd = String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${dd}`;
}
function monthISO(dateISO){
  return dateISO.slice(0,7); // YYYY-MM
}
function money(n){ return (Number(n)||0).toLocaleString(); }

function csvEscape(s){
  const v = (s ?? "").toString();
  if(/[",\n]/.test(v)) return `"${v.replace(/"/g,'""')}"`;
  return v;
}
function downloadText(filename, text, mime="text/plain"){
  const blob = new Blob([text], {type:mime});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 4000);
}
function downloadJSON(filename, obj){
  downloadText(filename, JSON.stringify(obj, null, 2), "application/json");
}
function downloadCSV(filename, rows){
  // 加 BOM，Excel 開中文不會亂碼
  const bom = "\ufeff";
  const text = bom + rows.map(r => r.map(csvEscape).join(",")).join("\n");
  downloadText(filename, text, "text/csv;charset=utf-8");
}

function computeMonth(db, ym){
  const tx = db.transactions.filter(t => t.date?.startsWith(ym));
  const totalRevenue = tx.filter(t=>t.type==="revenue").reduce((s,t)=>s+(+t.amount||0),0);
  const totalExpense = tx.filter(t=>t.type==="expense").reduce((s,t)=>s+(+t.amount||0),0);
  const totalCommission = tx.filter(t=>t.type==="revenue").reduce((s,t)=>s+(+t.masterCommission||0),0);
  const shopShare = totalRevenue - totalCommission;
  const totalRent = db.stores.reduce((s,st)=>s+(+st.rent||0)+(+st.utilities||0)+(+st.fixedMisc||0),0);
  const net = shopShare - totalExpense - totalRent;

  const storePerf = db.stores.map(st=>{
    const stx = tx.filter(t=>t.storeId===st.id);
    const r = stx.filter(t=>t.type==="revenue").reduce((s,t)=>s+(+t.amount||0),0);
    const e = stx.filter(t=>t.type==="expense").reduce((s,t)=>s+(+t.amount||0),0);
    const c = stx.filter(t=>t.type==="revenue").reduce((s,t)=>s+(+t.masterCommission||0),0);
    const p = r - e - c - (+st.rent||0) - (+st.utilities||0) - (+st.fixedMisc||0);
    return {...st, revenue:r, expense:e, commission:c, profit:p};
  }).sort((a,b)=>b.profit-a.profit);

  return { totalRevenue, totalExpense, totalCommission, shopShare, totalRent, net, storePerf };
}

function buildServiceColumns(db){
  // 每個服務一欄次數
  return db.services.map(s => ({ id:s.id, col:`${s.name}_次數` }));
}

function getStoreName(db, storeId){
  return db.stores.find(s=>s.id===storeId)?.name || `Store#${storeId}`;
}
function getMaster(db, masterId){
  return db.masters.find(m=>m.id===masterId);
}
function getMasterName(db, masterId){
  return getMaster(db, masterId)?.name || `Master#${masterId}`;
}

function upsertRevenue(db, storeId, masterId, date, payload){
  // 一天一位師傅只保留一筆 revenue（覆蓋）
  db.transactions = db.transactions.filter(t => !(t.type==="revenue" && t.storeId===storeId && t.masterId===masterId && t.date===date));
  if((payload.amount||0) > 0){
    db.transactions.push({ id: uid(), storeId, masterId, date, type:"revenue", category:"服務營收", ...payload });
  }
}

function deleteExpense(db, id){
  db.transactions = db.transactions.filter(t=>t.id!==id);
}

function getRevenueByDay(db, storeId, date){
  return db.transactions.filter(t => t.type==="revenue" && t.storeId===storeId && t.date===date);
}
function getExpenseByDay(db, storeId, date){
  return db.transactions.filter(t => t.type==="expense" && t.storeId===storeId && t.date===date);
}
function getRevenueOfMasterDay(db, storeId, masterId, date){
  return db.transactions.find(t=>t.type==="revenue" && t.storeId===storeId && t.masterId===masterId && t.date===date);
}

function calcEditPreview(db, form){
  let total = 0;
  let comm = 0;
  for(const [sid, cnt] of Object.entries(form.items||{})){
    const s = db.services.find(x=>x.id===sid);
    if(!s) continue;
    const c = Number(cnt)||0;
    total += (Number(s.price)||0) * c;
    comm  += (Number(s.commission)||0) * c;
  }
  total += Number(form.productAmount||0);
  comm  += Number(form.productBonus||0);
  return { total, comm };
}

function buildAutoNote(db, form){
  const parts = [];
  for(const [sid, cnt] of Object.entries(form.items||{})){
    const c = Number(cnt)||0;
    if(c<=0) continue;
    const name = db.services.find(x=>x.id===sid)?.name || sid;
    parts.push(`${name}x${c}`);
  }
  if(Number(form.productAmount||0) > 0) parts.push(`產品$${Number(form.productAmount||0)}`);
  let note = parts.join(", ");
  if(form.note?.trim()) note += ` (${form.note.trim()})`;
  return note || (form.note?.trim() || "");
}

function buildMasterDetailRows(db, opt){
  // opt: {mode:"daily"|"monthly", ym, date, storeId|null}
  const cols = buildServiceColumns(db);
  const header = ["日期","月份","分店","師傅","總營收","抽成","產品銷售","產品獎金","備註", ...cols.map(c=>c.col)];
  const rows = [header];

  const tx = db.transactions.filter(t => t.type==="revenue");
  const filtered = tx.filter(t=>{
    if(opt.mode==="daily"){
      if(opt.date && t.date !== opt.date) return false;
    }else{
      if(opt.ym && !t.date.startsWith(opt.ym)) return false;
    }
    if(opt.storeId && t.storeId !== opt.storeId) return false;
    return true;
  }).sort((a,b)=> (a.date+b.storeId) > (b.date+a.storeId) ? 1 : -1);

  for(const t of filtered){
    const items = t.items || {};
    const row = [
      t.date,
      t.date?.slice(0,7) || "",
      getStoreName(db, t.storeId),
      getMasterName(db, t.masterId),
      Number(t.amount||0),
      Number(t.masterCommission||0),
      Number(t.productAmount||0),
      Number(t.productBonus||0),
      t.note || ""
    ];
    for(const c of cols){
      row.push(Number(items[c.id]||0));
    }
    rows.push(row);
  }
  return rows;
}

function buildExpenseDetailRows(db, opt){
  const header = ["日期","月份","分店","類別","金額","備註"];
  const rows = [header];
  const tx = db.transactions.filter(t => t.type==="expense");

  const filtered = tx.filter(t=>{
    if(opt.mode==="daily"){
      if(opt.date && t.date !== opt.date) return false;
    }else{
      if(opt.ym && !t.date.startsWith(opt.ym)) return false;
    }
    if(opt.storeId && t.storeId !== opt.storeId) return false;
    return true;
  }).sort((a,b)=> (a.date+b.storeId) > (b.date+a.storeId) ? 1 : -1);

  for(const t of filtered){
    rows.push([
      t.date,
      t.date?.slice(0,7) || "",
      getStoreName(db, t.storeId),
      t.category || "支出",
      Number(t.amount||0),
      t.note || ""
    ]);
  }
  return rows;
}

function openPrintReport(db, opt){
  // opt: {mode:"daily"|"monthly", date/ym, storeId|null}
  const title = opt.mode==="daily" ? `日結報表 ${opt.date}` : `月結報表 ${opt.ym}`;
  const storeName = opt.storeId ? getStoreName(db, opt.storeId) : "全部分店";
  const masterRows = buildMasterDetailRows(db, opt);
  const expenseRows = buildExpenseDetailRows(db, opt);

  const masterTable = rowsToHTMLTable(masterRows);
  const expenseTable = rowsToHTMLTable(expenseRows);

  const k = computeMonth(db, opt.mode==="daily" ? opt.date.slice(0,7) : opt.ym);

  const win = window.open("", "_blank");
  win.document.write(`
    <!doctype html><html lang="zh-Hant"><head>
      <meta charset="utf-8"/>
      <meta name="viewport" content="width=device-width,initial-scale=1"/>
      <title>${title}</title>
      <style>
        body{font-family: system-ui,-apple-system,Segoe UI,Roboto,Arial; margin:18px; color:#0f172a;}
        h1{margin:0 0 6px 0; font-size:20px;}
        .meta{color:#475569; font-size:12px; margin-bottom:12px;}
        .kpis{display:flex; gap:10px; flex-wrap:wrap; margin:14px 0;}
        .kpi{border:1px solid #e2e8f0; border-radius:14px; padding:10px 12px; min-width:160px;}
        .kpi b{font-size:16px;}
        table{width:100%; border-collapse:collapse; margin:10px 0 18px;}
        th,td{border:1px solid #e2e8f0; padding:8px; font-size:11px; vertical-align:top;}
        th{background:#f8fafc; text-align:left;}
        .sec{margin-top:16px;}
        @media print{button{display:none}}
      </style>
    </head><body>
      <button onclick="window.print()" style="padding:10px 12px;border:0;border-radius:10px;background:#0f172a;color:#fff;font-weight:800;cursor:pointer;">列印 / 存成 PDF</button>
      <h1>${title}</h1>
      <div class="meta">範圍：${storeName}　|　產生時間：${new Date().toLocaleString()}</div>

      <div class="kpis">
        <div class="kpi">總營收<br><b>${money(k.totalRevenue)}</b></div>
        <div class="kpi">總支出<br><b>${money(k.totalExpense)}</b></div>
        <div class="kpi">師傅抽成<br><b>${money(k.totalCommission)}</b></div>
        <div class="kpi">扣房租淨利<br><b>${money(k.net)}</b></div>
      </div>

      <div class="sec"><h2 style="font-size:14px;margin:0 0 6px;">師傅明細</h2>${masterTable}</div>
      <div class="sec"><h2 style="font-size:14px;margin:0 0 6px;">支出明細</h2>${expenseTable}</div>
    </body></html>
  `);
  win.document.close();
}

function rowsToHTMLTable(rows){
  if(rows.length<=1) return `<div style="color:#64748b;font-size:12px;">沒有資料</div>`;
  const [head, ...body] = rows;
  const th = head.map(h=>`<th>${escapeHTML(h)}</th>`).join("");
  const tb = body.map(r=>`<tr>${r.map(c=>`<td>${escapeHTML(c)}</td>`).join("")}</tr>`).join("");
  return `<table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table>`;
}
function escapeHTML(v){
  const s = (v ?? "").toString();
  return s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
}

// -------- App State --------
const state = {
  db: loadDB(),
  view: "login",      // login | staff | boss
  staffStoreId: null,
  selectedDate: todayISO(),
  selectedMonth: monthISO(todayISO()),
  editingMasterId: null,
  editForm: { items:{}, productAmount:0, productBonus:0, note:"" },
  expenseForm: { amount:"", note:"" },
  boss: { showSettings:false, showSalary:false, salaryStoreId: 1, exportStoreId: 0, exportDate: todayISO() },
};

function setState(patch){
  Object.assign(state, patch);
  render();
}

function toast(msg){
  alert(msg);
}

// -------- Render --------
const root = $("#root");

function render(){
  if(state.view === "login") return renderLogin();
  if(state.view === "staff") return renderStaff();
  if(state.view === "boss") return renderBoss();
  renderLogin();
}

function renderLogin(){
  root.innerHTML = `
    <div class="topbar noPrint">
      <div class="toprow">
        <div>
          <div class="title">桐珊刮痧分店營收</div>
          <div class="subtitle">手機可安裝・離線可用・可匯出日結/月結</div>
        </div>
        <div class="chip">PWA</div>
      </div>
    </div>

    <div class="container">
      <div class="card cardPad">
        <div class="h1">登入</div>
        <div class="note" style="margin-top:6px;">員工：輸入分店代碼（可在老闆設定修改）<br>老闆：輸入 PIN（預設 0000，可改）</div>

        <div class="divider"></div>

        <div class="grid">
          <div>
            <div class="label">員工登入：分店代碼</div>
            <input id="staffCode" class="input" inputmode="numeric" placeholder="例如：1" />
            <div style="height:10px"></div>
            <button id="staffLoginBtn" class="btn2 btnGreen" style="width:100%;">員工登入</button>
          </div>

          <div class="divider"></div>

          <div>
            <div class="label">老闆登入：PIN</div>
            <input id="bossPin" class="input" inputmode="numeric" placeholder="例如：0000" />
            <div style="height:10px"></div>
            <button id="bossLoginBtn" class="btn2" style="width:100%;">老闆登入</button>
          </div>

          <div class="warnBox">
            小提醒：資料存在你的手機/電腦裡（離線也能用）。建議老闆定期到「設定 → 備份」下載備份檔，換手機才不會不見。
          </div>
        </div>
      </div>

      <div class="footspace"></div>
    </div>
  `;

  $("#staffLoginBtn").onclick = () => {
    const code = $("#staffCode").value.trim();
    const st = state.db.stores.find(s=>s.code===code);
    if(!st) return toast("代碼錯誤，請確認分店代碼（老闆可在設定修改）");
    state.staffStoreId = st.id;
    state.view = "staff";
    state.selectedDate = todayISO();
    state.selectedMonth = monthISO(state.selectedDate);
    saveDB();
    render();
  };

  $("#bossLoginBtn").onclick = () => {
    const pin = $("#bossPin").value.trim();
    if(pin !== state.db.bossPin) return toast("PIN 錯誤");
    state.view = "boss";
    state.selectedMonth = monthISO(todayISO());
    state.boss.salaryStoreId = state.db.stores[0]?.id || 1;
    render();
  };
}

function renderStaff(){
  const db = state.db;
  const store = db.stores.find(s=>s.id===state.staffStoreId);
  if(!store){
    state.view = "login";
    return renderLogin();
  }

  const masters = db.masters.filter(m=>m.storeId===store.id && m.active);
  const rev = getRevenueByDay(db, store.id, state.selectedDate);
  const exp = getExpenseByDay(db, store.id, state.selectedDate);
  const todayRevenue = rev.reduce((s,t)=>s+(+t.amount||0),0);
  const todayExpense = exp.reduce((s,t)=>s+(+t.amount||0),0);

  root.innerHTML = `
    <div class="topbar noPrint">
      <div class="toprow">
        <button id="backBtn" class="btn">←</button>
        <div style="flex:1; min-width:0;">
          <div class="title">${escapeHTML(store.name)}</div>
          <div class="subtitle">每日輸入</div>
        </div>
        <button id="printDaily" class="btn">PDF</button>
        <button id="exportDaily" class="btn">Excel</button>
      </div>

      <div style="height:10px"></div>

      <div class="rowBetween">
        <div class="chip">📅 <input id="dateInput" type="date" value="${state.selectedDate}" style="border:0;background:transparent;color:#fff;font-weight:900;outline:none"/></div>
        <div class="chip">營收 $${money(todayRevenue)}　|　支出 $${money(todayExpense)}</div>
      </div>
    </div>

    <div class="container">
      <div class="h2 muted">師傅業績（點擊輸入）</div>
      <div class="footspace"></div>

      <div class="list">
        ${masters.map(m=>{
          const d = getRevenueOfMasterDay(db, store.id, m.id, state.selectedDate);
          const has = !!d;
          return `
            <button class="itemBtn" data-master="${m.id}">
              <div class="rowBetween">
                <div class="row" style="min-width:0;">
                  <div class="avatar ${has?'avatarOn':''}">${escapeHTML(m.name[0]||"M")}</div>
                  <div style="min-width:0;">
                    <div style="font-weight:1000;">${escapeHTML(m.name)}</div>
                    <div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:240px;">${has?escapeHTML(d.note||""):"尚未輸入"}</div>
                  </div>
                </div>
                <div style="text-align:right;">
                  <div class="money ${has?'moneyGreen':''}">$${money(has?d.amount:0)}</div>
                  <div class="small muted">抽成 $${money(has?d.masterCommission:0)}</div>
                </div>
              </div>
            </button>
          `;
        }).join("")}
      </div>

      <div class="footspace"></div>

      <div class="h2 muted">新增一般雜支</div>
      <div class="footspace"></div>
      <div class="card cardPad">
        <div class="grid">
          <div>
            <div class="label">金額</div>
            <input id="expAmount" class="input" inputmode="numeric" placeholder="例如：200" value="${escapeHTML(state.expenseForm.amount)}"/>
          </div>
          <div>
            <div class="label">備註</div>
            <input id="expNote" class="input" placeholder="例如：衛生紙" value="${escapeHTML(state.expenseForm.note)}"/>
          </div>
          <button id="saveExpenseBtn" class="btn2" style="width:100%;">儲存支出</button>

          ${exp.length>0 ? `
            <div class="divider"></div>
            <div class="small muted" style="font-weight:900;">今日已紀錄：</div>
            <div class="list">
              ${exp.map(t=>`
                <div class="itemBtn" style="cursor:default;">
                  <div class="rowBetween">
                    <div style="min-width:0;">
                      <span class="tag">${escapeHTML(t.category||"支出")}</span>
                      <span style="margin-left:8px; font-weight:900;">${escapeHTML(t.note||"")}</span>
                    </div>
                    <div class="row">
                      <div class="money moneyRed">-$${money(t.amount)}</div>
                    </div>
                  </div>
                </div>
              `).join("")}
            </div>
          ` : `<div class="note">今天還沒有支出紀錄。</div>`}
        </div>
      </div>

      <div class="footspace"></div>
    </div>

    ${state.editingMasterId ? renderEditModalHTML() : ""}
  `;

  $("#backBtn").onclick = ()=>{
    state.view = "login";
    state.staffStoreId = null;
    state.editingMasterId = null;
    render();
  };
  $("#dateInput").onchange = (e)=>{
    state.selectedDate = e.target.value;
    state.selectedMonth = monthISO(state.selectedDate);
    state.editingMasterId = null;
    render();
  };

  $("#saveExpenseBtn").onclick = ()=>{
    const amt = Number($("#expAmount").value||0);
    const note = $("#expNote").value.trim();
    if(!amt) return toast("請輸入金額");
    db.transactions.push({
      id: uid(),
      storeId: store.id,
      masterId: null,
      date: state.selectedDate,
      type: "expense",
      category: "一般雜支",
      amount: amt,
      note: note || "一般雜支"
    });
    state.expenseForm = { amount:"", note:"" };
    saveDB();
    toast("支出已紀錄");
    render();
  };

  // 綁定輸入框 state
  $("#expAmount").oninput = (e)=>{ state.expenseForm.amount = e.target.value; };
  $("#expNote").oninput = (e)=>{ state.expenseForm.note = e.target.value; };

  // master click
  $$(".itemBtn[data-master]").forEach(btn=>{
    btn.onclick = ()=>{
      const mid = Number(btn.dataset.master);
      openMasterEdit(mid);
    };
  });

  $("#exportDaily").onclick = ()=>{
    // 兩份：師傅明細 + 支出明細
    const storeId = store.id;
    const date = state.selectedDate;
    const rows1 = buildMasterDetailRows(db, {mode:"daily", date, storeId});
    const rows2 = buildExpenseDetailRows(db, {mode:"daily", date, storeId});
    downloadCSV(`日結_師傅明細_${safeName(store.name)}_${date}.csv`, rows1);
    downloadCSV(`日結_支出明細_${safeName(store.name)}_${date}.csv`, rows2);
  };
  $("#printDaily").onclick = ()=>{
    openPrintReport(db, {mode:"daily", date: state.selectedDate, storeId: store.id});
  };

  // modal handlers if open
  if(state.editingMasterId){
    bindEditModalHandlers(store.id);
  }
}

function safeName(s){
  return (s||"").toString().replace(/[\\/:*?"<>|]/g,"_").slice(0,40);
}

function openMasterEdit(masterId){
  const db = state.db;
  const storeId = state.staffStoreId;
  const existing = getRevenueOfMasterDay(db, storeId, masterId, state.selectedDate);
  if(existing){
    state.editForm = {
      items: {...(existing.items||{})},
      productAmount: Number(existing.productAmount||0),
      productBonus: Number(existing.productBonus||0),
      note: existing.rawNote || ""
    };
  }else{
    state.editForm = { items:{}, productAmount:0, productBonus:0, note:"" };
  }
  state.editingMasterId = masterId;
  render();
}

function renderEditModalHTML(){
  const db = state.db;
  const m = getMaster(db, state.editingMasterId);
  const preview = calcEditPreview(db, state.editForm);

  const servicesHTML = db.services.map(s=>{
    const count = Number(state.editForm.items?.[s.id]||0);
    return `
      <div class="rowBetween" style="padding:10px 0; border-bottom:1px solid #f1f5f9;">
        <div style="min-width:0;">
          <div style="font-weight:1000;">${escapeHTML(s.name)}</div>
          <div class="small muted">客價 $${money(s.price)} / 抽成 $${money(s.commission)}</div>
        </div>
        <div class="row">
          <button class="miniBtn" data-dec="${s.id}">−</button>
          <div style="width:36px;text-align:center;font-weight:1000;font-size:18px; color:${count>0?'#059669':'#cbd5e1'};">${count}</div>
          <button class="miniBtn miniBtnOk" data-inc="${s.id}">＋</button>
        </div>
      </div>
    `;
  }).join("");

  return `
    <div class="modalMask">
      <div class="modal">
        <div class="modalHead">
          <div style="font-weight:1000;">編輯：${escapeHTML(m?.name||"師傅")}</div>
          <button class="xbtn" id="closeModal">✕</button>
        </div>
        <div class="modalBody">
          <div class="warnBox">日期：${escapeHTML(state.selectedDate)}　|　分店：${escapeHTML(getStoreName(db, state.staffStoreId))}</div>
          <div style="height:10px"></div>

          <div class="card cardPad">
            ${servicesHTML}
          </div>

          <div style="height:12px"></div>

          <div class="card cardPad">
            <div class="h2">賣產品（選填）</div>
            <div style="height:10px"></div>
            <div class="grid grid2">
              <div>
                <div class="label">銷售總額</div>
                <input id="prodAmt" class="input" inputmode="numeric" value="${Number(state.editForm.productAmount||0)}" />
              </div>
              <div>
                <div class="label">給師傅獎金</div>
                <input id="prodBonus" class="input" inputmode="numeric" value="${Number(state.editForm.productBonus||0)}" />
              </div>
            </div>
            <div style="height:10px"></div>
            <div>
              <div class="label">備註</div>
              <input id="rawNote" class="input" value="${escapeHTML(state.editForm.note||"")}" placeholder="例如：指定客…" />
            </div>
          </div>

          <div style="height:12px"></div>

          <button id="saveMasterBtn" class="btn2 btnGreen" style="width:100%; display:flex; justify-content:space-between; align-items:center;">
            <span>確認儲存</span>
            <span class="small" style="opacity:.95;">營收 $${money(preview.total)} / 抽成 $${money(preview.comm)}</span>
          </button>

          <div style="height:10px"></div>
          <button id="clearMasterBtn" class="miniBtn miniBtnDanger" style="width:100%;">清除此日資料（營收=0）</button>

          <div style="height:14px"></div>
          <div class="note">小提醒：這裡輸入完「確認儲存」後，回到列表就會顯示今日營收與抽成。</div>
        </div>
      </div>
    </div>
  `;
}

function bindEditModalHandlers(storeId){
  const db = state.db;
  $("#closeModal").onclick = ()=>{
    state.editingMasterId = null;
    render();
  };

  $$("[data-inc]").forEach(b=>{
    b.onclick = ()=>{
      const id = b.dataset.inc;
      const cur = Number(state.editForm.items[id]||0);
      state.editForm.items[id] = cur + 1;
      render();
    };
  });
  $$("[data-dec]").forEach(b=>{
    b.onclick = ()=>{
      const id = b.dataset.dec;
      const cur = Number(state.editForm.items[id]||0);
      state.editForm.items[id] = Math.max(0, cur - 1);
      render();
    };
  });

  $("#prodAmt").oninput = (e)=>{ state.editForm.productAmount = Number(e.target.value||0); render(); };
  $("#prodBonus").oninput = (e)=>{ state.editForm.productBonus = Number(e.target.value||0); render(); };
  $("#rawNote").oninput = (e)=>{ state.editForm.note = e.target.value; };

  $("#saveMasterBtn").onclick = ()=>{
    const mId = state.editingMasterId;
    const form = state.editForm;
    const pv = calcEditPreview(db, form);
    const payload = {
      amount: pv.total,
      masterCommission: pv.comm,
      items: form.items,
      productAmount: Number(form.productAmount||0),
      productBonus: Number(form.productBonus||0),
      rawNote: (form.note||""),
      note: buildAutoNote(db, form),
    };
    upsertRevenue(db, storeId, mId, state.selectedDate, payload);
    saveDB();
    state.editingMasterId = null;
    render();
  };

  $("#clearMasterBtn").onclick = ()=>{
    const mId = state.editingMasterId;
    upsertRevenue(db, storeId, mId, state.selectedDate, { amount:0, masterCommission:0, items:{}, productAmount:0, productBonus:0, note:"", rawNote:"" });
    saveDB();
    state.editingMasterId = null;
    render();
  };
}

function renderBoss(){
  const db = state.db;
  const ym = state.selectedMonth;
  const k = computeMonth(db, ym);

  root.innerHTML = `
    <div class="topbar noPrint">
      <div class="toprow">
        <button id="backBtn" class="btn">←</button>
        <div style="flex:1; min-width:0;">
          <div class="title">老闆總表</div>
          <div class="subtitle">月份：${escapeHTML(ym)}</div>
        </div>
        <button id="openSettings" class="btn">設定</button>
        <button id="printMonth" class="btn">PDF</button>
        <button id="exportMonth" class="btn">Excel</button>
      </div>

      <div style="height:10px"></div>
      <div class="rowBetween">
        <div class="chip">📅 <input id="monthInput" type="month" value="${ym}" style="border:0;background:transparent;color:#fff;font-weight:900;outline:none"/></div>
        <div class="chip">本月淨利（扣固定成本）：$${money(k.net)}</div>
      </div>
    </div>

    <div class="container">
      <div class="grid grid3">
        <div class="kpi">
          <div class="kpiSub">總營收</div>
          <div class="kpiNum">$${money(k.totalRevenue)}</div>
        </div>
        <div class="kpi">
          <div class="kpiSub">總支出</div>
          <div class="kpiNum">$${money(k.totalExpense)}</div>
        </div>
        <div class="kpi">
          <div class="kpiSub">師傅抽成</div>
          <div class="kpiNum">$${money(k.totalCommission)}</div>
        </div>
      </div>

      <div class="footspace"></div>

      <div class="h2 muted">分店表現</div>
      <div class="footspace"></div>

      <div class="list">
        ${k.storePerf.map(st=>`
          <div class="itemBtn" style="cursor:default;">
            <div class="rowBetween">
              <div>
                <div style="font-weight:1000;">${escapeHTML(st.name)}</div>
                <div class="small muted">房租 $${money(st.rent)}　|　水電 $${money(st.utilities||0)}　|　固定雜支 $${money(st.fixedMisc||0)}　|　支出 $${money(st.expense)}　|　抽成 $${money(st.commission)}</div>
              </div>
              <div style="text-align:right;">
                <div class="money">$${money(st.revenue)}</div>
                <div class="small ${st.profit>=0?'moneyGreen':'moneyRed'}" style="font-weight:1000;">淨利 $${money(st.profit)}</div>
              </div>
            </div>
            <div style="height:10px"></div>
            <div class="rowBetween">
              <div class="small muted" style="font-weight:900;">點擊查看薪資明細</div>
              <button class="miniBtn miniBtnDark" data-salary="${st.id}">查看薪資</button>
            </div>
          </div>
        `).join("")}
      </div>

      <div class="footspace"></div>

      <div class="card cardPad">
        <div class="h2">日結 / 月結匯出說明</div>
        <div style="height:8px"></div>
        <div class="note">
          Excel：會下載兩個 CSV（師傅明細 + 支出明細）。<br>
          PDF：會開新頁面，按「列印 / 存成 PDF」即可（手機也可用）。
        </div>
      </div>

      <div class="footspace"></div>
    </div>

    ${state.boss.showSettings ? renderBossSettingsModal() : ""}
    ${state.boss.showSalary ? renderSalaryModal() : ""}
  `;

  $("#backBtn").onclick = ()=>{
    state.view = "login";
    render();
  };
  $("#monthInput").onchange = (e)=>{
    state.selectedMonth = e.target.value;
    render();
  };

  $("#openSettings").onclick = ()=>{
    state.boss.showSettings = true;
    render();
  };

  $("#exportMonth").onclick = ()=>{
    // 兩份：師傅明細 + 支出明細（全分店）
    const rows1 = buildMasterDetailRows(db, {mode:"monthly", ym, storeId: 0});
    const rows2 = buildExpenseDetailRows(db, {mode:"monthly", ym, storeId: 0});
    downloadCSV(`月結_師傅明細_全部分店_${ym}.csv`, rows1);
    downloadCSV(`月結_支出明細_全部分店_${ym}.csv`, rows2);
  };

  $("#printMonth").onclick = ()=>{
    openPrintReport(db, {mode:"monthly", ym, storeId: 0});
  };

  $$("[data-salary]").forEach(b=>{
    b.onclick = ()=>{
      state.boss.salaryStoreId = Number(b.dataset.salary);
      state.boss.showSalary = true;
      render();
    };
  });
}

function renderSalaryModal(){
  const db = state.db;
  const ym = state.selectedMonth;
  const storeId = state.boss.salaryStoreId;
  const store = db.stores.find(s=>s.id===storeId);

  const tx = db.transactions.filter(t=>t.type==="revenue" && t.storeId===storeId && t.date.startsWith(ym));
  const byMaster = {};
  for(const t of tx){
    const mid = t.masterId;
    byMaster[mid] ||= { masterId: mid, revenue:0, salary:0, counts:{} };
    byMaster[mid].revenue += Number(t.amount||0);
    byMaster[mid].salary  += Number(t.masterCommission||0);
    const items = t.items||{};
    for(const [sid,cnt] of Object.entries(items)){
      const sname = db.services.find(s=>s.id===sid)?.name || sid;
      byMaster[mid].counts[sname] = (byMaster[mid].counts[sname]||0) + Number(cnt||0);
    }
  }
  const rows = Object.values(byMaster).sort((a,b)=>b.salary-a.salary);
  const totalSalary = rows.reduce((s,x)=>s+x.salary,0);

  return `
    <div class="modalMask">
      <div class="modal">
        <div class="modalHead">
          <div style="font-weight:1000;">薪資明細：${escapeHTML(store?.name||"分店")}（${escapeHTML(ym)}）</div>
          <button class="xbtn" id="closeSalary">✕</button>
        </div>
        <div class="modalBody">
          <div class="okBox">本月應發薪資：$${money(totalSalary)}</div>
          <div style="height:10px"></div>
          ${rows.length===0 ? `<div class="note">尚無資料</div>` : `
            <div class="list">
              ${rows.map(r=>{
                const mName = getMasterName(db, r.masterId);
                const tags = Object.entries(r.counts).map(([n,c])=>`<span class="tag">${escapeHTML(n)} x${c}</span>`).join(" ");
                return `
                  <div class="itemBtn" style="cursor:default;">
                    <div class="rowBetween">
                      <div>
                        <div style="font-weight:1000;">${escapeHTML(mName)}</div>
                        <div class="small muted">業績 $${money(r.revenue)}</div>
                      </div>
                      <div class="money">$${money(r.salary)}</div>
                    </div>
                    <div style="height:8px"></div>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">${tags}</div>
                  </div>
                `;
              }).join("")}
            </div>
          `}
        </div>
      </div>
    </div>
  `;
}

function renderBossSettingsModal(){
  const db = state.db;

  // tabs: stores | masters | services | exports | backup
  state.boss.settingsTab ||= "stores";
  const tab = state.boss.settingsTab;

  return `
    <div class="modalMask">
      <div class="modal">
        <div class="modalHead">
          <div style="font-weight:1000;">設定中心</div>
          <button class="xbtn" id="closeSettings">✕</button>
        </div>

        <div class="modalBody">
          <div class="tabs noPrint">
            ${tabBtn("stores","分店/房租")}
            ${tabBtn("masters","師傅名單")}
            ${tabBtn("services","服務價格")}
            ${tabBtn("exports","匯出")}
            ${tabBtn("backup","備份")}
          </div>

          <div style="height:12px"></div>

          ${tab==="stores" ? settingsStoresHTML(db) : ""}
          ${tab==="masters" ? settingsMastersHTML(db) : ""}
          ${tab==="services" ? settingsServicesHTML(db) : ""}
          ${tab==="exports" ? settingsExportsHTML(db) : ""}
          ${tab==="backup" ? settingsBackupHTML(db) : ""}

          <div style="height:12px"></div>
          <button class="btn2 btnLight" id="closeSettings2" style="width:100%;">關閉</button>
        </div>
      </div>
    </div>
  `;
}
function tabBtn(id, label){
  const active = state.boss.settingsTab===id;
  return `<button class="pill ${active?'pillActive':''}" data-tab="${id}">${escapeHTML(label)}</button>`;
}

function settingsStoresHTML(db){
  return `
    <div class="warnBox">你可以改分店名稱、登入代碼、每月固定成本（房租/水電/雜支），也可以新增分店。</div>
    <div style="height:10px"></div>
    <div class="list">
      ${db.stores.map(st=>`
        <div class="card cardPad">
          <div class="h2">${escapeHTML(st.name)}</div>
          <div style="height:10px"></div>
          <div class="grid grid2">
            <div>
              <div class="label">分店名稱</div>
              <input class="input" data-store-name="${st.id}" value="${escapeHTML(st.name)}">
            </div>
            <div>
              <div class="label">員工登入代碼</div>
              <input class="input" inputmode="numeric" data-store-code="${st.id}" value="${escapeHTML(st.code)}">
            </div>
            <div>
              <div class="label">每月房租</div>
              <input class="input" inputmode="numeric" data-store-rent="${st.id}" value="${Number(st.rent||0)}">
            </div>
            <div>
              <div class="label">每月水電（固定）</div>
              <input class="input" inputmode="numeric" data-store-utilities="${st.id}" value="${Number(st.utilities||0)}">
            </div>
            <div>
              <div class="label">每月雜支（固定）</div>
              <input class="input" inputmode="numeric" data-store-fixedmisc="${st.id}" value="${Number(st.fixedMisc||0)}">
            </div>
            <div>
              <div class="label">操作</div>
              <button class="miniBtn miniBtnDanger" data-del-store="${st.id}">刪除此分店（不建議）</button>
              <div class="note" style="margin-top:6px;">刪分店會影響舊資料查詢。建議只改名/改代碼。</div>
            </div>
          </div>
        </div>
      `).join("")}
    </div>

    <div style="height:12px"></div>
    <div class="card cardPad">
      <div class="h2">新增分店</div>
      <div style="height:10px"></div>
      <div class="grid grid2">
        <div>
          <div class="label">分店名稱</div>
          <input id="newStoreName" class="input" placeholder="例如：四店">
        </div>
        <div>
          <div class="label">登入代碼</div>
          <input id="newStoreCode" class="input" inputmode="numeric" placeholder="例如：4">
        </div>
        <div>
          <div class="label">每月房租</div>
          <input id="newStoreRent" class="input" inputmode="numeric" placeholder="例如：20000">
        </div>
        <div>
          <div class="label">每月水電（固定）</div>
          <input id="newStoreUtilities" class="input" inputmode="numeric" placeholder="例如：5000">
        </div>
        <div>
          <div class="label">每月雜支（固定）</div>
          <input id="newStoreFixedMisc" class="input" inputmode="numeric" placeholder="例如：2000">
        </div>
        <div style="display:flex; align-items:flex-end;">
          <button id="addStoreBtn" class="btn2 btnGreen" style="width:100%;">新增分店</button>
        </div>
      </div>
    </div>
  `;
}

function settingsMastersHTML(db){
  const storeOptions = db.stores.map(s=>`<option value="${s.id}">${escapeHTML(s.name)}</option>`).join("");
  state.boss.mastersStoreId ||= db.stores[0]?.id || 1;
  const sid = Number(state.boss.mastersStoreId);
  const masters = db.masters.filter(m=>m.storeId===sid).sort((a,b)=> (b.active?1:0) - (a.active?1:0) || a.name.localeCompare(b.name));

  return `
    <div class="warnBox">師傅「停用」後：不會出現在每日輸入，但舊月份/舊報表仍會保留與可查。</div>
    <div style="height:10px"></div>

    <div class="card cardPad">
      <div class="label">選擇分店</div>
      <select id="mastersStoreSel" class="input">${storeOptions}</select>
    </div>

    <div style="height:10px"></div>
    <div class="list">
      ${masters.map(m=>`
        <div class="itemBtn" style="cursor:default;">
          <div class="rowBetween">
            <div class="row">
              <div class="avatar ${m.active?'avatarOn':''}">${escapeHTML(m.name[0]||"M")}</div>
              <div>
                <div style="font-weight:1000;">${escapeHTML(m.name)}</div>
                <div class="small muted">${m.active ? "狀態：啟用" : "狀態：停用"}</div>
              </div>
            </div>
            <div class="row">
              <button class="miniBtn" data-toggle-master="${m.id}">${m.active ? "停用" : "啟用"}</button>
              <button class="miniBtn miniBtnDanger" data-del-master="${m.id}">刪除</button>
            </div>
          </div>
          <div style="height:10px"></div>
          <div class="label">改名</div>
          <input class="input" data-master-name="${m.id}" value="${escapeHTML(m.name)}">
        </div>
      `).join("")}
    </div>

    <div style="height:12px"></div>
    <div class="card cardPad">
      <div class="h2">新增師傅</div>
      <div style="height:10px"></div>
      <div class="grid grid2">
        <div>
          <div class="label">姓名</div>
          <input id="newMasterName" class="input" placeholder="例如：小美">
        </div>
        <div style="display:flex; align-items:flex-end;">
          <button id="addMasterBtn" class="btn2 btnGreen" style="width:100%;">新增</button>
        </div>
      </div>
    </div>
  `;
}

function settingsServicesHTML(db){
  return `
    <div class="warnBox">可自行調整服務「客價」與「師傅抽成」，也可新增服務。</div>
    <div style="height:10px"></div>
    <div class="list">
      ${db.services.map(s=>`
        <div class="card cardPad">
          <div class="h2">${escapeHTML(s.name)}</div>
          <div style="height:10px"></div>
          <div class="grid grid2">
            <div>
              <div class="label">名稱</div>
              <input class="input" data-svc-name="${escapeHTML(s.id)}" value="${escapeHTML(s.name)}">
            </div>
            <div>
              <div class="label">客價</div>
              <input class="input" inputmode="numeric" data-svc-price="${escapeHTML(s.id)}" value="${Number(s.price||0)}">
            </div>
            <div>
              <div class="label">師傅抽成</div>
              <input class="input" inputmode="numeric" data-svc-comm="${escapeHTML(s.id)}" value="${Number(s.commission||0)}">
            </div>
            <div>
              <div class="label">操作</div>
              <button class="miniBtn miniBtnDanger" data-del-svc="${escapeHTML(s.id)}">刪除服務</button>
              <div class="note" style="margin-top:6px;">刪服務會影響舊資料顯示。建議改名即可。</div>
            </div>
          </div>
        </div>
      `).join("")}
    </div>

    <div style="height:12px"></div>
    <div class="card cardPad">
      <div class="h2">新增服務</div>
      <div style="height:10px"></div>
      <div class="grid grid2">
        <div>
          <div class="label">服務名稱</div>
          <input id="newSvcName" class="input" placeholder="例如：足部溫罐">
        </div>
        <div>
          <div class="label">客價</div>
          <input id="newSvcPrice" class="input" inputmode="numeric" placeholder="例如：600">
        </div>
        <div>
          <div class="label">抽成</div>
          <input id="newSvcComm" class="input" inputmode="numeric" placeholder="例如：300">
        </div>
        <div style="display:flex; align-items:flex-end;">
          <button id="addSvcBtn" class="btn2 btnGreen" style="width:100%;">新增服務</button>
        </div>
      </div>
    </div>
  `;
}

function settingsExportsHTML(db){
  const storeOptions = [`<option value="0">全部分店</option>`].concat(db.stores.map(s=>`<option value="${s.id}">${escapeHTML(s.name)}</option>`)).join("");
  const date = state.boss.exportDate || todayISO();
  const ym = state.selectedMonth;

  return `
    <div class="warnBox">這裡可匯出「師傅明細 + 支出明細」兩份 Excel（CSV），也可開啟 PDF（列印）。</div>
    <div style="height:10px"></div>

    <div class="card cardPad">
      <div class="grid grid2">
        <div>
          <div class="label">選擇分店</div>
          <select id="exportStoreSel" class="input">${storeOptions}</select>
        </div>
        <div>
          <div class="label">選擇日期（日結）</div>
          <input id="exportDate" type="date" class="input" value="${escapeHTML(date)}">
        </div>
      </div>

      <div style="height:10px"></div>

      <div class="grid grid2">
        <button id="exportDailyBtn" class="btn2">下載日結 Excel（兩份）</button>
        <button id="printDailyBtn" class="btn2 btnLight">開啟日結 PDF</button>
        <button id="exportMonthlyBtn" class="btn2">下載月結 Excel（兩份）</button>
        <button id="printMonthlyBtn" class="btn2 btnLight">開啟月結 PDF</button>
      </div>

      <div style="height:10px"></div>
      <div class="note">月結月份：${escapeHTML(ym)}（可在上方月份切換）</div>
    </div>
  `;
}

function settingsBackupHTML(db){
  const cloud = loadCloudCfg();
  return `
    <div class="warnBox">
      強烈建議：每週或每月做一次備份（下載 JSON）。換手機/清除資料後，可以匯入還原。
    </div>

    <div style="height:10px"></div>

    <div class="card cardPad">
      <div class="h2">老闆 PIN</div>
      <div style="height:10px"></div>
      <div class="grid grid2">
        <div>
          <div class="label">目前 PIN</div>
          <input id="pinNow" class="input" inputmode="numeric" placeholder="輸入目前 PIN">
        </div>
        <div>
          <div class="label">新 PIN</div>
          <input id="pinNew" class="input" inputmode="numeric" placeholder="例如：1234">
        </div>
      </div>
      <div style="height:10px"></div>
      <button id="changePinBtn" class="btn2 btnGreen" style="width:100%;">更新 PIN</button>
      <div class="note" style="margin-top:8px;">建議設定 4~6 位數。不要用太容易猜的（例如 0000）。</div>
    </div>

    <div style="height:12px"></div>

    <div class="card cardPad">
      <div class="h2">備份 / 還原</div>
      <div style="height:10px"></div>
      <div class="grid grid2">
        <button id="backupBtn" class="btn2">下載備份（JSON）</button>
        <label class="btn2 btnLight" style="display:flex; align-items:center; justify-content:center; cursor:pointer;">
          匯入還原（JSON）
          <input id="restoreFile" type="file" accept="application/json" style="display:none;">
        </label>
      </div>

      <div style="height:12px"></div>
      <button id="resetBtn" class="miniBtn miniBtnDanger" style="width:100%;">清空所有資料（危險）</button>
      <div class="note" style="margin-top:8px;">清空後無法復原，除非你有備份檔。</div>
    </div>

    <div style="height:12px"></div>

    <div class="card cardPad">
      <div class="h2">雲端同步（Google Sheets）</div>
      <div class="note" style="margin-top:6px;">這能讓多支手機共用同一份資料。老闆先設定一次，其他手機填同樣 Sheet ID + Token 即可。</div>
      <div style="height:10px"></div>
      <div>
        <div class="label">Google Sheet ID</div>
        <input id="cloudSheetId" class="input" placeholder="貼上你的 Sheet ID" value="${escapeHTML(cloud.sheetId)}">
        <div class="note" style="margin-top:6px;">Sheet ID 是網址中 /d/ 後面那串，例如：https://docs.google.com/spreadsheets/d/<b>這一串</b>/edit</div>
      </div>
      <div style="height:10px"></div>
      <div>
        <div class="label">同步密碼（Token）</div>
        <input id="cloudToken" class="input" placeholder="輸入同步密碼" value="${escapeHTML(cloud.token)}">
      </div>
      <div style="height:10px"></div>
      <div class="grid grid2">
        <button id="cloudPullBtn" class="btn2 btnLight">從雲端拉回</button>
        <button id="cloudPushBtn" class="btn2">推送到雲端</button>
      </div>
      <div style="height:10px"></div>
      <div id="cloudStatus" class="note">尚未同步</div>
    </div>
  `;
}

// --- Settings bindings ---
document.addEventListener("click", (e)=>{
  const t = e.target;

  // settings tab
  if(t?.dataset?.tab){
    state.boss.settingsTab = t.dataset.tab;
    render();
    // after render, bind settings controls
    bindSettingsControls();
  }
});

function bindSettingsControls(){
  if(!state.boss.showSettings) return;
  const db = state.db;

  $("#closeSettings")?.addEventListener("click", ()=>{
    state.boss.showSettings = false;
    render();
  });
  $("#closeSettings2")?.addEventListener("click", ()=>{
    state.boss.showSettings = false;
    render();
  });

  // stores tab
  $$("[data-store-name]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = Number(inp.dataset.storeName);
      const st = db.stores.find(s=>s.id===id); if(!st) return;
      st.name = inp.value;
      saveDB();
    };
  });
  $$("[data-store-code]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = Number(inp.dataset.storeCode);
      const st = db.stores.find(s=>s.id===id); if(!st) return;
      st.code = inp.value.trim();
      saveDB();
    };
  });
  $$("[data-store-rent]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = Number(inp.dataset.storeRent);
      const st = db.stores.find(s=>s.id===id); if(!st) return;
      st.rent = Number(inp.value||0);
      saveDB();
    };
  });

  $$("[data-store-utilities]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = Number(inp.dataset.storeUtilities);
      const st = db.stores.find(s=>s.id===id); if(!st) return;
      st.utilities = Number(inp.value||0);
      saveDB();
    };
  });
  $$("[data-store-fixedmisc]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = Number(inp.dataset.storeFixedmisc);
      const st = db.stores.find(s=>s.id===id); if(!st) return;
      st.fixedMisc = Number(inp.value||0);
      saveDB();
    };
  });

  $$("[data-del-store]").forEach(btn=>{
    btn.onclick = ()=>{
      const id = Number(btn.dataset.delStore);
      if(!confirm("真的要刪除分店嗎？建議只改名/改代碼。")) return;
      // 刪除 store + 其 masters（保留 transactions 但會變成 Store#id）
      state.db.stores = state.db.stores.filter(s=>s.id!==id);
      state.db.masters = state.db.masters.filter(m=>m.storeId!==id);
      saveDB();
      toast("已刪除分店（舊資料仍存在，但分店名稱可能顯示 Store#）");
      render();
      bindSettingsControls();
    };
  });

  $("#addStoreBtn")?.addEventListener("click", ()=>{
    const name = $("#newStoreName").value.trim();
    const code = $("#newStoreCode").value.trim();
    const rent = Number($("#newStoreRent").value||0);
    const utilities = Number($("#newStoreUtilities").value||0);
    const fixedMisc = Number($("#newStoreFixedMisc").value||0);
    if(!name || !code) return toast("請輸入分店名稱與代碼");
    if(db.stores.some(s=>s.code===code)) return toast("代碼已存在，請換一個");
    const id = Math.max(0, ...db.stores.map(s=>s.id)) + 1;
    db.stores.push({ id, name, code, rent, utilities, fixedMisc });
    saveDB();
    toast("已新增分店");
    render();
    bindSettingsControls();
  });

  // masters tab
  $("#mastersStoreSel")?.addEventListener("change", (e)=>{
    state.boss.mastersStoreId = Number(e.target.value);
    render();
    bindSettingsControls();
  });
  $("#mastersStoreSel") && ($("#mastersStoreSel").value = String(state.boss.mastersStoreId));

  $$("[data-toggle-master]").forEach(btn=>{
    btn.onclick = ()=>{
      const id = Number(btn.dataset.toggleMaster);
      const m = db.masters.find(x=>x.id===id); if(!m) return;
      m.active = !m.active;
      saveDB();
      render(); bindSettingsControls();
    };
  });
  $$("[data-del-master]").forEach(btn=>{
    btn.onclick = ()=>{
      const id = Number(btn.dataset.delMaster);
      if(!confirm("確定刪除師傅？刪除會影響舊報表顯示。建議用『停用』。")) return;
      db.masters = db.masters.filter(m=>m.id!==id);
      saveDB();
      render(); bindSettingsControls();
    };
  });
  $$("[data-master-name]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = Number(inp.dataset.masterName);
      const m = db.masters.find(x=>x.id===id); if(!m) return;
      m.name = inp.value;
      saveDB();
    };
  });
  $("#addMasterBtn")?.addEventListener("click", ()=>{
    const name = $("#newMasterName").value.trim();
    const sid = Number(state.boss.mastersStoreId);
    if(!name) return toast("請輸入姓名");
    const id = Math.max(0, ...db.masters.map(m=>m.id)) + 1;
    db.masters.push({ id, name, storeId: sid, active:true });
    saveDB();
    toast("已新增師傅");
    render(); bindSettingsControls();
  });

  // services tab
  $$("[data-svc-name]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = inp.dataset.svcName;
      const s = db.services.find(x=>x.id===id); if(!s) return;
      s.name = inp.value;
      saveDB();
    };
  });
  $$("[data-svc-price]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = inp.dataset.svcPrice;
      const s = db.services.find(x=>x.id===id); if(!s) return;
      s.price = Number(inp.value||0);
      saveDB();
    };
  });
  $$("[data-svc-comm]").forEach(inp=>{
    inp.oninput = ()=>{
      const id = inp.dataset.svcComm;
      const s = db.services.find(x=>x.id===id); if(!s) return;
      s.commission = Number(inp.value||0);
      saveDB();
    };
  });
  $$("[data-del-svc]").forEach(btn=>{
    btn.onclick = ()=>{
      const id = btn.dataset.delSvc;
      if(!confirm("確定刪除服務？刪除會影響舊資料顯示。建議改名即可。")) return;
      db.services = db.services.filter(s=>s.id!==id);
      saveDB();
      render(); bindSettingsControls();
    };
  });
  $("#addSvcBtn")?.addEventListener("click", ()=>{
    const name = $("#newSvcName").value.trim();
    const price = Number($("#newSvcPrice").value||0);
    const comm  = Number($("#newSvcComm").value||0);
    if(!name) return toast("請輸入服務名稱");
    const id = `item_${uid()}`;
    db.services.push({ id, name, price, commission: comm });
    saveDB();
    toast("已新增服務");
    render(); bindSettingsControls();
  });

  // exports tab
  $("#exportStoreSel") && ($("#exportStoreSel").value = String(state.boss.exportStoreId || 0));
  $("#exportStoreSel")?.addEventListener("change",(e)=>{
    state.boss.exportStoreId = Number(e.target.value);
  });
  $("#exportDate")?.addEventListener("change",(e)=>{
    state.boss.exportDate = e.target.value;
  });
  $("#exportDailyBtn")?.addEventListener("click", ()=>{
    const storeId = Number(state.boss.exportStoreId||0);
    const date = (state.boss.exportDate || todayISO());
    const rows1 = buildMasterDetailRows(db, {mode:"daily", date, storeId});
    const rows2 = buildExpenseDetailRows(db, {mode:"daily", date, storeId});
    const stName = storeId ? safeName(getStoreName(db, storeId)) : "全部分店";
    downloadCSV(`日結_師傅明細_${stName}_${date}.csv`, rows1);
    downloadCSV(`日結_支出明細_${stName}_${date}.csv`, rows2);
  });
  $("#printDailyBtn")?.addEventListener("click", ()=>{
    const storeId = Number(state.boss.exportStoreId||0);
    const date = (state.boss.exportDate || todayISO());
    openPrintReport(db, {mode:"daily", date, storeId});
  });
  $("#exportMonthlyBtn")?.addEventListener("click", ()=>{
    const storeId = Number(state.boss.exportStoreId||0);
    const ym = state.selectedMonth;
    const rows1 = buildMasterDetailRows(db, {mode:"monthly", ym, storeId});
    const rows2 = buildExpenseDetailRows(db, {mode:"monthly", ym, storeId});
    const stName = storeId ? safeName(getStoreName(db, storeId)) : "全部分店";
    downloadCSV(`月結_師傅明細_${stName}_${ym}.csv`, rows1);
    downloadCSV(`月結_支出明細_${stName}_${ym}.csv`, rows2);
  });
  $("#printMonthlyBtn")?.addEventListener("click", ()=>{
    const storeId = Number(state.boss.exportStoreId||0);
    const ym = state.selectedMonth;
    openPrintReport(db, {mode:"monthly", ym, storeId});
  });

  // backup tab
  $("#changePinBtn")?.addEventListener("click", ()=>{
    const now = $("#pinNow").value.trim();
    const nw = $("#pinNew").value.trim();
    if(now !== db.bossPin) return toast("目前 PIN 不正確");
    if(!nw || nw.length < 4) return toast("新 PIN 建議至少 4 位數");
    db.bossPin = nw;
    saveDB();
    toast("PIN 已更新");
  });
  $("#backupBtn")?.addEventListener("click", ()=>{
    downloadJSON(`備份_revenue_${todayISO()}.json`, db);
  });
  $("#restoreFile")?.addEventListener("change", async (e)=>{
    const f = e.target.files?.[0];
    if(!f) return;
    try{
      const text = await f.text();
      const obj = JSON.parse(text);
      // 最基本驗證
      if(!obj || !obj.stores || !obj.masters || !obj.services || !obj.transactions){
        return toast("備份檔格式不正確");
      }
      state.db = obj;
      saveDB();
      toast("已還原備份");
      render();
    }catch(err){
      console.error(err);
      toast("匯入失敗，請確認檔案正確");
    }
  });
  $("#resetBtn")?.addEventListener("click", ()=>{
    if(!confirm("確定要清空所有資料？此動作無法復原（除非你有備份）。")) return;
    state.db = DEFAULT_DB();
    saveDB();
    toast("已清空");
    render();
  });

  // cloud sync (Google Sheets)
  const cloudStatus = $("#cloudStatus");
  function setCloudStatus(msg){ if(cloudStatus) cloudStatus.textContent = msg; }
  $("#cloudSheetId")?.addEventListener("input", ()=>{
    saveCloudCfg({ sheetId: $("#cloudSheetId").value, token: $("#cloudToken")?.value });
  });
  $("#cloudToken")?.addEventListener("input", ()=>{
    saveCloudCfg({ sheetId: $("#cloudSheetId")?.value, token: $("#cloudToken").value });
  });
  $("#cloudPullBtn")?.addEventListener("click", async ()=>{
    try{
      const cfg = loadCloudCfg();
      if(!cfg.sheetId) return toast("請先填 Google Sheet ID");
      if(!cfg.token) return toast("請先填同步密碼（Token）");
      setCloudStatus("同步中...（從雲端拉回）");
      const data = await cloudPull(cfg.sheetId, cfg.token);
      if(!data?.db) throw new Error("雲端沒有資料或格式錯誤");
      state.db = data.db;
      saveDB();
      render();
      toast("已從雲端同步完成");
      setCloudStatus(`上次雲端更新：${data.updatedAt || "未知"}`);
    }catch(err){
      console.error(err);
      toast(err.message || "同步失敗");
      setCloudStatus("同步失敗");
    }
  });
  $("#cloudPushBtn")?.addEventListener("click", async ()=>{
    try{
      const cfg = loadCloudCfg();
      if(!cfg.sheetId) return toast("請先填 Google Sheet ID");
      if(!cfg.token) return toast("請先填同步密碼（Token）");
      setCloudStatus("同步中...（推送到雲端）");
      const data = await cloudPush(cfg.sheetId, cfg.token, db);
      toast("已推送到雲端");
      setCloudStatus(`已推送：${data.updatedAt || "完成"}`);
    }catch(err){
      console.error(err);
      toast(err.message || "同步失敗");
      setCloudStatus("同步失敗");
    }
  });

  // salary modal close
  $("#closeSalary")?.addEventListener("click", ()=>{
    state.boss.showSalary = false;
    render();
  });
}

// After each boss render, if settings open, bind
const origRenderBoss = renderBoss;
renderBoss = function(){
  origRenderBoss();
  if(state.boss.showSettings) bindSettingsControls();
  if(state.boss.showSalary){
    $("#closeSalary")?.addEventListener("click", ()=>{
      state.boss.showSalary = false;
      render();
    });
  }
};

// Initial render
render();

// Service worker
if("serviceWorker" in navigator){
  window.addEventListener("load", ()=>{
    navigator.serviceWorker.register("./sw.js").catch(()=>{});
  });
}
