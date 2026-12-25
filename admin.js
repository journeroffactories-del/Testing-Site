import {$,demo,connect,DEFAULT_SETTINGS,row,btn,badge,toast,exportCsv,fmtTime} from './shared.js';
import {connectDemo} from './demo.js';

document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());

let api, currentAuthUser=null, me=null, people={}, downloads={}, promos={}, tickets={}, auditLogs={}, settings={...DEFAULT_SETTINGS};
let gateSubs=[], panelSubs=[], subscribed=false, settingsLoaded=false, modalUid=null;
let userPage=1, logPage=1, tab='overview';
const selected = new Set();
const USER_PAGE=15, LOG_PAGE=25;

function clearSubs() {
  gateSubs.splice(0).forEach(stop=>{ try{stop();}catch{} });
  panelSubs.splice(0).forEach(stop=>{ try{stop();}catch{} });
  subscribed=false;
}
function showGate(message, isDenied=false) {
  gateSubs.splice(0).forEach(stop=>{ try{stop();}catch{} });
  panelSubs.splice(0).forEach(stop=>{ try{stop();}catch{} });
  subscribed=false;
  $('panel').hidden=true;
  $('gateBox').hidden=false;
  $('notice').textContent=message;
  $('notice').parentElement.classList.toggle('error',isDenied);
  $('demoGateBtn').hidden=!demo;
  $('demoGateBtn').textContent = currentAuthUser ? 'Switch to Demo Admin' : 'Sign in as Demo Admin';
}
function showPanel() {
  $('gateBox').hidden=true;
  $('panel').hidden=false;
  $('sideAdminEmail').textContent = (me?.email || currentAuthUser?.email || '') + (me?.uid ? ` (${me.uid.slice(0,6)}…)` : '');
  $('sideModeNote').textContent = demo ? 'Local demo sandbox · changes stay in this browser' : 'Live Firebase Realtime Database connection';
  if (subscribed) return;
  subscribed=true;
  const denied=e=>{
    if (e?.code==='permission-denied') showGate('Access denied. An active administrator account is required.',true);
    else toast(e?.message || 'Database read error');
  };
  panelSubs.push(api.watch('users',d=>{people=d||{};renderUsers();renderOverview();},denied),
    api.watch('downloads',d=>{downloads=d||{};renderDownloads();renderOverview();renderUsers();renderUserModal();},denied),
    api.watch('promoCodes',d=>{promos=d||{};renderPromos();renderOverview();},denied),
    api.watch('tickets',d=>{tickets=d||{};renderTickets();renderOverview();},denied),
    api.watch('auditLogs',d=>{auditLogs=d||{};renderAudit();},denied),
    api.watch('settings/public',d=>{settings={...DEFAULT_SETTINGS,...(d||{})};if(!settingsLoaded)fillSettings();},denied));
}

$('adminOut').onclick=()=>{
  selected.clear();
  if (demo) { api.signOut(); }
  else api.a.signOut(api.auth);
};
$('demoGateBtn').onclick=()=>{ sessionStorage.setItem('mamdrop_signed_out','1'); api.switchUser('admin'); };

// ---------- Tabs ----------
function setTab(next, push=true) {
  const target = $('tab-'+next) ? next : 'overview';
  tab = target;
  document.querySelectorAll('#sideNav button[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  document.querySelectorAll('.admin-tab').forEach(s=>s.hidden = s.id !== 'tab-'+tab);
  if (push && location.hash !== '#'+tab) history.replaceState(null,'','#'+tab);
}
document.querySelectorAll('#sideNav button[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
setTab(location.hash.slice(1) || 'overview', false);

// ---------- Overview ----------
function allDownloadsFlat() {
  return Object.entries(downloads).flatMap(([uid,items])=>
    Object.values(items || {}).map(item=>({...item,uid,email:people[item.uid || uid]?.email || people[uid]?.email || uid})));
}
function renderOverview() {
  const users=Object.values(people);
  const all=allDownloadsFlat();
  const dayStart=new Date(); dayStart.setHours(0,0,0,0);
  const today=all.filter(e=>e.timestamp>=dayStart.getTime() && e.status!=='Refunded').length;
  const allTickets=Object.values(tickets).flatMap(t=>Object.values(t||{}));
  const openTickets=allTickets.filter(t=>t.status==='open').length;
  const credits=users.reduce((sum,u)=>sum+(u.banned?0:(u.credits||0)),0);
  $('openTicketBadge').textContent = openTickets + ' open';
  const cards=[
    ['Total users',users.length,''],
    ['Credits in circulation',credits,'lime'],
    ['Total downloads',all.filter(e=>e.status!=='Refunded').length,'dark'],
    ['Downloads today',today,''],
    ['Banned accounts',users.filter(u=>u.banned).length,''],
    ['Active promo codes',Object.values(promos).filter(p=>p.active!==false).length,''],
    ['Open tickets',openTickets,'lime'],
    ['Admins',users.filter(u=>u.role==='admin').length,'']
  ];
  $('stats').replaceChildren();
  for (const [label,val,style] of cards) {
    const el=document.createElement('div'); el.className='kpi '+style;
    const s=document.createElement('small'); s.textContent=label;
    const h=document.createElement('h2'); h.textContent=val;
    el.append(s,h); $('stats').append(el);
  }
  // 7-day chart
  $('chart').replaceChildren(); $('chartLabels').replaceChildren();
  const buckets=[];
  for (let i=6;i>=0;i--) {
    const d=new Date(dayStart.getTime()-i*86400000);
    const end=d.getTime()+86400000;
    buckets.push({label:d.toLocaleDateString(undefined,{weekday:'short'}), count:all.filter(e=>e.timestamp>=d.getTime()&&e.timestamp<end&&e.status!=='Refunded').length});
  }
  const max=Math.max(1,...buckets.map(b=>b.count));
  for (const b of buckets) {
    const col=document.createElement('div'); col.className='chart-col';
    const val=document.createElement('span'); val.textContent=b.count;
    const bar=document.createElement('i'); bar.style.height=Math.max(6,(b.count/max)*100)+'%';
    const lbl=document.createElement('span'); lbl.textContent=b.label;
    col.append(val,bar); $('chart').append(col); $('chartLabels').append(lbl);
  }
  // Top downloaders
  const counts={};
  for (const d of all) if (d.status!=='Refunded') counts[d.uid]=(counts[d.uid]||0)+1;
  const top=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,8);
  $('topUsers').replaceChildren();
  if (!top.length) row($('topUsers'),'No downloads yet','0','0');
  for (const [uid,n] of top) row($('topUsers'),people[uid]?.email || uid,n,people[uid]?.credits ?? 0);
}

// ---------- Users ----------
function downloadCountFor(uid) {
  return Object.values(downloads[uid]||{}).filter(e=>e.status!=='Refunded').length;
}
function controls(uid,u) {
  const wrap=document.createElement('div'); wrap.className='table-actions';
  const detailBtn=btn('Details',()=>openUserModal(uid),'mini-btn');
  if (u.role==='admin') {
    wrap.append(badge('Admin','dark'));
    if (uid!==currentAuthUser?.uid) wrap.append(detailBtn);
    return wrap;
  }
  const form=document.createElement('form');
  form.className='table-actions';
  const select=document.createElement('select');
  select.setAttribute('aria-label','Account action');
  const actions={add:'+ Credits',deduct:'− Credits',reset:'Reset 0',
    ...(u.usedOneTimeTrial?{unlock:'Grant trial'}:{lock:'Lock trial'}),
    ...(u.banned?{restore:'Unban'}:{ban:'Ban'})};
  for (const [value,label] of Object.entries(actions)) select.add(new Option(label,value));
  const amount=document.createElement('input');
  Object.assign(amount,{type:'number',min:1,max:1000000,value:1,required:true});
  amount.setAttribute('aria-label','Credits');
  select.onchange=()=>{ amount.hidden=amount.disabled=!['add','deduct'].includes(select.value); };
  const apply=btn('Apply',null,'mini-btn');
  apply.type='submit';
  form.append(select,amount,apply);
  form.onsubmit=async e=>{
    e.preventDefault();
    const action=select.value, count=amount.disabled?0:Number(amount.value);
    if (!confirm(`${actions[action]}${count?' ('+count+')':''} for ${u.email}?`)) return;
    apply.disabled=true;
    try { await api.call('adjust',{uid,action,amount:count}); toast('Updated '+u.email); }
    catch(err){ toast(err.message || String(err)); }
    finally { apply.disabled=false; }
  };
  wrap.append(form,detailBtn);
  return wrap;
}
function filteredUsers() {
  const term=$('search').value.trim().toLowerCase();
  const filter=$('userFilter').value, sort=$('userSort').value;
  const list=Object.entries(people).filter(([uid,u])=>{
    if (!(`${u.email} ${uid}`.toLowerCase().includes(term))) return false;
    if (filter==='active') return !u.banned && u.role!=='admin';
    if (filter==='admins') return u.role==='admin';
    if (filter==='banned') return !!u.banned;
    if (filter==='withCredits') return (u.credits||0)>0;
    if (filter==='zeroCredits') return !(u.credits>0);
    if (filter==='trial') return !u.usedOneTimeTrial;
    return true;
  });
  list.sort(([aUid,a],[bUid,b])=>{
    if (sort==='credits') return (b.credits||0)-(a.credits||0);
    if (sort==='downloads') return downloadCountFor(bUid)-downloadCountFor(aUid);
    return (b.createdAt||0)-(a.createdAt||0);
  });
  return list;
}
function renderUsers() {
  for (const uid of [...selected]) if (!people[uid]) selected.delete(uid);
  const list=filteredUsers();
  const totalPages=Math.max(1,Math.ceil(list.length/USER_PAGE));
  if (userPage>totalPages) userPage=totalPages;
  const slice=list.slice((userPage-1)*USER_PAGE,userPage*USER_PAGE);
  $('users').replaceChildren();
  if (!slice.length) {
    const tr=$('users').insertRow(), td=tr.insertCell(); td.colSpan=7; td.textContent='No users match this filter.';
  }
  for (const [uid,u] of slice) {
    const check=document.createElement('input');
    check.type='checkbox'; check.checked=selected.has(uid);
    check.disabled=u.role==='admin' || uid===currentAuthUser?.uid;
    check.setAttribute('aria-label','Select '+u.email);
    check.onchange=()=>{ if (check.checked) selected.add(uid); else selected.delete(uid); renderUserPageMeta(slice); };
    const tr=row($('users'),check,`${u.email}\n${uid}`,u.credits??0,u.usedOneTimeTrial?'Used / locked':'Available',downloadCountFor(uid),
      u.banned?badge('Banned','bad'):(u.role==='admin'?badge('Admin','dark'):badge('Active','ok')),controls(uid,u));
    tr.classList.toggle('selected',check.checked);
    if (tr.cells[1]) tr.cells[1].style.whiteSpace='pre-line';
  }
  renderUserPageMeta(slice,totalPages,list.length);
}
function renderUserPageMeta(slice,totalPages=Math.max(1,Math.ceil(filteredUsers().length/USER_PAGE)),totalCount=filteredUsers().length) {
  $('selectedCount').textContent=`${selected.size} selected`;
  const visibleIds=slice.map(([uid])=>uid);
  $('selectAllPage').checked=visibleIds.length>0 && visibleIds.every(id=>selected.has(id));
  const pager=$('userPager'); pager.replaceChildren();
  const info=document.createElement('span'); info.textContent=`Showing ${totalCount?((userPage-1)*USER_PAGE+1):0}–${Math.min(userPage*USER_PAGE,totalCount)} of ${totalCount} · Page ${userPage}/${totalPages}`;
  const links=document.createElement('div'); links.className='links';
  const prev=btn('← Prev',()=>{userPage--;renderUsers();},'mini-btn'); prev.disabled=userPage<=1;
  const next=btn('Next →',()=>{userPage++;renderUsers();},'mini-btn'); next.disabled=userPage>=totalPages;
  links.append(prev,next); pager.append(info,links);
}
for (const id of ['search','userFilter','userSort']) {
  $(id).addEventListener('input',()=>{userPage=1;renderUsers();});
  $(id).addEventListener('change',()=>{userPage=1;renderUsers();});
}
$('selectAllPage').onchange=()=>{
  const list=filteredUsers().slice((userPage-1)*USER_PAGE,userPage*USER_PAGE);
  for (const [uid,u] of list) {
    if (u.role==='admin'||uid===currentAuthUser?.uid) continue;
    if ($('selectAllPage').checked) selected.add(uid); else selected.delete(uid);
  }
  renderUsers();
};
$('exportUsers').onclick=()=>{
  const list=filteredUsers();
  if (!list.length) return toast('No users to export');
  exportCsv('mamdrop-users.csv',['UID','Email','Role','Credits','Trial used','Banned','Created','Downloads'],
    list.map(([uid,u])=>[uid,u.email,u.role,u.credits,u.usedOneTimeTrial,u.banned,u.createdAt?new Date(u.createdAt).toISOString():'',downloadCountFor(uid)]));
  toast(`Exported ${list.length} users`);
};
async function runBulk(kind) {
  const uids=[...selected];
  if (!uids.length) return toast('Select at least one user first');
  const amount=Number($('bulkAmount').value);
  if (kind==='add' && (!Number.isSafeInteger(amount)||amount<1)) return toast('Enter a valid credit amount');
  const label=kind==='add'?`Add ${amount} credits to ${uids.length} users`:(kind==='ban'?`Ban ${uids.length} users`:`Unban ${uids.length} users`);
  if (!confirm(label+'?')) return;
  try {
    const res=await api.call('adminOps',{action:'bulkAdjust',uids,kind,amount});
    selected.clear();
    toast(`Bulk action completed on ${res?.done ?? uids.length} users`);
  } catch(e){ toast(e.message || 'Bulk action failed'); }
}
$('bulkAdd').onclick=()=>runBulk('add');
$('bulkBan').onclick=()=>runBulk('ban');
$('bulkRestore').onclick=()=>runBulk('restore');

// User detail modal
function openUserModal(uid) {
  modalUid=uid;
  renderUserModal();
  if (!$('userModal').open) $('userModal').showModal();
}
$('userModal').addEventListener('close',()=>{ modalUid=null; });
function renderUserModal() {
  if (!modalUid) return;
  const u=people[modalUid];
  if (!u) { $('userModal').close(); return; }
  $('umTitle').textContent=u.email || modalUid;
  $('umMeta').replaceChildren();
  for (const [k,v] of [['UID',modalUid],['Credits',u.credits??0],['Trial',u.usedOneTimeTrial?'Used / locked':'Available'],['Status',u.banned?'Banned':'Active'],['Role',u.role||'user'],['Joined',fmtTime(u.createdAt)]]) {
    const box=document.createElement('div'), s=document.createElement('small'), strong=document.createElement('strong');
    s.textContent=k; strong.textContent=v; box.append(s,strong); $('umMeta').append(box);
  }
  const isSelf=modalUid===currentAuthUser?.uid;
  $('umRoleBtn').textContent=u.role==='admin'?'Demote to user':'Promote to admin';
  $('umRoleBtn').disabled=isSelf;
  $('umCopyUid').onclick=async()=>{ try{await navigator.clipboard.writeText(modalUid);toast('UID copied');}catch{} };
  $('umHistory').replaceChildren();
  const items=Object.values(downloads[modalUid]||{}).sort((a,b)=>b.timestamp-a.timestamp);
  if (!items.length) { const tr=$('umHistory').insertRow(), td=tr.insertCell(); td.colSpan=4; td.textContent='No downloads for this user.'; }
  for (const d of items) {
    const ref=btn(d.status==='Refunded'?'Refunded':'Refund 1 credit',async()=>{
      if (!confirm('Refund 1 credit and unlock this link for '+u.email+'?')) return;
      try { await api.call('adminOps',{action:'refund',uid:modalUid,downloadId:d.id}); toast('Credit refunded'); }
      catch(e){ toast(e.message||'Refund failed'); }
    },'mini-btn '+(d.status==='Refunded'?'':'lime'));
    ref.disabled=d.status==='Refunded';
    row($('umHistory'),fmtTime(d.timestamp),d.url,d.status==='Refunded'?badge('Refunded','warn'):badge(d.status||'Completed','ok'),ref);
  }
}
$('umRoleBtn').onclick=async()=>{
  const u=people[modalUid]; if(!u) return;
  const role=u.role==='admin'?'user':'admin';
  if (!confirm(`${role==='admin'?'Promote':'Demote'} ${u.email} ${role==='admin'?'to':'from'} administrator?`)) return;
  try { await api.call('adminOps',{action:'setRole',uid:modalUid,role}); toast('Role updated'); }
  catch(e){ toast(e.message||'Role change failed'); }
};

// ---------- Downloads ledger ----------
function filteredDownloads() {
  const term=$('logSearch').value.trim().toLowerCase(), st=$('logStatus').value, date=$('logDate').value;
  return allDownloadsFlat().filter(d=>{
    if (st!=='all' && (d.status||'Completed')!==st) return false;
    if (term && !(`${d.url} ${d.email} ${d.uid}`.toLowerCase().includes(term))) return false;
    if (date) {
      const dt=new Date(d.timestamp);
      const iso=`${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
      if (iso!==date) return false;
    }
    return true;
  }).sort((a,b)=>b.timestamp-a.timestamp);
}
function renderDownloads() {
  const list=filteredDownloads();
  const totalPages=Math.max(1,Math.ceil(list.length/LOG_PAGE));
  if (logPage>totalPages) logPage=totalPages;
  const slice=list.slice((logPage-1)*LOG_PAGE,logPage*LOG_PAGE);
  $('logs').replaceChildren();
  if (!slice.length) { const tr=$('logs').insertRow(), td=tr.insertCell(); td.colSpan=5; td.textContent='No download records match.'; }
  for (const item of slice) {
    const actions=document.createElement('div'); actions.className='table-actions';
    const copy=btn('Copy',async()=>{try{await navigator.clipboard.writeText(item.url);toast('Link copied');}catch{}},'mini-btn');
    const ref=btn(item.status==='Refunded'?'Refunded':'Refund',async()=>{
      if (!confirm(`Refund 1 credit to ${item.email} for this link?`)) return;
      try { await api.call('adminOps',{action:'refund',uid:item.uid,downloadId:item.id}); toast('Refunded 1 credit'); }
      catch(e){ toast(e.message||'Refund failed'); }
    },'mini-btn '+(item.status==='Refunded'?'':'lime'));
    ref.disabled=item.status==='Refunded';
    actions.append(copy,ref);
    row($('logs'),item.email,item.url,fmtTime(item.timestamp),item.status==='Refunded'?badge('Refunded','warn'):badge(item.status||'Completed','ok'),actions);
  }
  const pager=$('logPager'); pager.replaceChildren();
  const info=document.createElement('span'); info.textContent=`${list.length} records · Page ${logPage}/${totalPages}`;
  const links=document.createElement('div'); links.className='links';
  const prev=btn('← Prev',()=>{logPage--;renderDownloads();},'mini-btn'); prev.disabled=logPage<=1;
  const next=btn('Next →',()=>{logPage++;renderDownloads();},'mini-btn'); next.disabled=logPage>=totalPages;
  links.append(prev,next); pager.append(info,links);
}
for (const id of ['logSearch','logStatus','logDate']) {
  $(id).addEventListener('input',()=>{logPage=1;renderDownloads();});
  $(id).addEventListener('change',()=>{logPage=1;renderDownloads();});
}
$('clearLogDate').onclick=()=>{ $('logDate').value=''; logPage=1; renderDownloads(); };
$('exportLogs').onclick=()=>{
  const list=filteredDownloads();
  if (!list.length) return toast('Nothing to export');
  exportCsv('mamdrop-downloads.csv',['Date','User email','UID','Link','Status'],
    list.map(d=>[new Date(d.timestamp).toISOString(),d.email,d.uid,d.url,d.status||'Completed']));
  toast(`Exported ${list.length} records`);
};

// ---------- Promo codes ----------
$('promoForm').onsubmit=async e=>{
  e.preventDefault();
  const code=$('pCode').value.trim().toUpperCase();
  const expiresAt=$('pExpiry').value ? new Date($('pExpiry').value+'T23:59:59').getTime() : 0;
  try {
    await api.call('adminOps',{action:'savePromo',code,credits:Number($('pCredits').value),maxUses:Number($('pMaxUses').value),
      expiresAt,note:$('pNote').value.trim(),active:$('pActive').checked});
    $('pCode').value=''; $('pNote').value=''; $('pExpiry').value='';
    toast('Promo code saved: '+code);
  } catch(err){ toast(err.message||'Could not save code'); }
};
function renderPromos() {
  const list=Object.values(promos).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  $('promos').replaceChildren();
  if (!list.length) { const tr=$('promos').insertRow(), td=tr.insertCell(); td.colSpan=7; td.textContent='No promo codes yet. Create your first one above.'; }
  for (const p of list) {
    const expired=p.expiresAt && p.expiresAt<Date.now();
    const full=p.maxUses && p.used>=p.maxUses;
    const stateLabel=p.active===false?'Paused':expired?'Expired':full?'Full':'Active';
    const stateKind=stateLabel==='Active'?'ok':stateLabel==='Paused'?'muted':'bad';
    const codeBox=document.createElement('div'); codeBox.className='table-actions';
    const codeStrong=document.createElement('strong'); codeStrong.textContent=p.code;
    const cp=btn('Copy',async()=>{try{await navigator.clipboard.writeText(p.code);toast('Code copied');}catch{}},'mini-btn');
    codeBox.append(codeStrong,cp);
    const actions=document.createElement('div'); actions.className='table-actions';
    actions.append(
      btn(p.active===false?'Activate':'Pause',async()=>{
        try { await api.call('adminOps',{action:'savePromo',code:p.code,credits:p.credits,maxUses:p.maxUses,expiresAt:p.expiresAt||0,note:p.note||'',active:p.active===false}); }
        catch(e){ toast(e.message||'Failed'); }
      },'mini-btn'),
      btn('Delete',async()=>{
        if (!confirm('Delete promo code '+p.code+'? Users can no longer redeem it.')) return;
        try { await api.call('adminOps',{action:'deletePromo',code:p.code}); toast('Deleted '+p.code); }
        catch(e){ toast(e.message||'Failed'); }
      },'mini-btn danger')
    );
    row($('promos'),codeBox,p.credits,`${p.used||0} / ${p.maxUses||'∞'}`,p.expiresAt?new Date(p.expiresAt).toLocaleDateString():'Never',p.note||'—',badge(stateLabel,stateKind),actions);
  }
}

// ---------- Support tickets ----------
function renderTickets() {
  const drafts={};
  document.querySelectorAll('textarea[data-draft]').forEach(t=>drafts[t.dataset.draft]=t.value);
  const filter=$('ticketFilter').value;
  const all=Object.entries(tickets).flatMap(([uid,items])=>Object.values(items||{}).map(t=>({...t,uid: t.uid || uid})));
  const prio=s=>s==='open'?0:s==='replied'?1:2;
  const list=all.filter(t=>filter==='all'||t.status===filter).sort((a,b)=>prio(a.status)-prio(b.status)||b.updatedAt-a.updatedAt);
  $('ticketList').replaceChildren();
  if (!list.length) { const p=document.createElement('p'); p.className='empty-note'; p.textContent='No tickets in this view. Inbox zero! 🎉'; $('ticketList').append(p); return; }
  for (const t of list) {
    const card=document.createElement('div'); card.className='ticket-card';
    const head=document.createElement('div'); head.style.cssText='display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center';
    const title=document.createElement('strong'); title.textContent=`${t.subject} — ${t.email || t.uid}`;
    head.append(title,badge(t.status==='closed'?'Closed':t.status==='replied'?'Replied':'Open',t.status==='closed'?'muted':t.status==='replied'?'ok':'warn'));
    const time=document.createElement('small'); time.textContent=fmtTime(t.timestamp);
    const msg=document.createElement('p'); msg.textContent=t.message; msg.style.opacity='1';
    card.append(head,time,msg);
    if (t.url) { const u=document.createElement('p'); u.style.cssText='font:12px monospace;margin:6px 0'; u.textContent=t.url; card.append(u); }
    if (t.reply) {
      const r=document.createElement('div'); r.className='ticket-reply';
      const b=document.createElement('b'); b.textContent='Your last reply: ';
      r.append(b,document.createTextNode(t.reply)); card.append(r);
    }
    const ta=document.createElement('textarea'); ta.dataset.draft=t.id; ta.rows=2; ta.placeholder='Write a reply to '+(t.email||'user')+'…';
    ta.value=drafts[t.id] ?? '';
    const send=btn('Send reply',async()=>{
      const text=ta.value.trim();
      if (!text) return toast('Write a reply first');
      send.disabled=true;
      try { await api.call('adminOps',{action:'replyTicket',uid:t.uid,ticketId:t.id,reply:text}); toast('Reply sent to user'); }
      catch(e){ toast(e.message||'Reply failed'); }
      finally { send.disabled=false; }
    },'mini-btn lime');
    const toggle=btn(t.status==='closed'?'Reopen':'Close ticket',async()=>{
      try { await api.call('support',{action:'close',uid:t.uid,ticketId:t.id,close:t.status!=='closed'}); toast('Ticket updated'); }
      catch(e){ toast(e.message||'Failed'); }
    },'mini-btn');
    const rowBox=document.createElement('div'); rowBox.className='table-actions'; rowBox.append(send,toggle);
    card.append(ta,rowBox);
    $('ticketList').append(card);
  }
}
$('ticketFilter').onchange=renderTickets;

// ---------- Site settings ----------
function fillSettings() {
  settingsLoaded=true;
  $('sAnnouncementOn').checked=!!settings.announcementOn;
  $('sAnnouncement').value=settings.announcement||'';
  $('sMaintenance').checked=!!settings.maintenance;
  $('sSignupBonus').checked=settings.signupBonus!==false;
  $('sSignupCredits').value=settings.signupCredits??1;
  $('sProCredits').value=settings.proCredits??10;
  $('sProPriceText').value=settings.proPriceText||'';
  $('sCustomPriceText').value=settings.customPriceText||'';
  $('sTelegram').value=settings.telegram||'';
  $('sSupportEmail').value=settings.supportEmail||'';
}
$('reloadSettings').onclick=()=>{ fillSettings(); toast('Form reloaded from database'); };
$('settingsForm').onsubmit=async e=>{
  e.preventDefault();
  const payload={
    announcement:$('sAnnouncement').value, announcementOn:$('sAnnouncementOn').checked,
    maintenance:$('sMaintenance').checked, telegram:$('sTelegram').value.trim(),
    supportEmail:$('sSupportEmail').value.trim(), signupBonus:$('sSignupBonus').checked,
    signupCredits:Number($('sSignupCredits').value), proCredits:Number($('sProCredits').value),
    proPriceText:$('sProPriceText').value.trim(), customPriceText:$('sCustomPriceText').value.trim()
  };
  if (payload.telegram && !/^https:\/\/t\.me\//.test(payload.telegram)) return toast('Telegram URL must start with https://t.me/');
  try { await api.call('adminOps',{action:'setSettings',settings:payload}); toast('Site settings saved — live on homepage now!'); }
  catch(err){ toast(err.message||'Could not save settings'); }
};

// ---------- Audit log ----------
function filteredAudit() {
  const term=$('auditFilter').value.trim().toLowerCase();
  return Object.values(auditLogs).filter(a=>!term||`${a.actorEmail} ${a.action} ${a.target} ${a.details}`.toLowerCase().includes(term))
    .sort((a,b)=>b.timestamp-a.timestamp);
}
function renderAudit() {
  const list=filteredAudit().slice(0,300);
  $('auditLogs').replaceChildren();
  if (!list.length) { const tr=$('auditLogs').insertRow(), td=tr.insertCell(); td.colSpan=5; td.textContent='No admin activity recorded yet.'; }
  for (const a of list) row($('auditLogs'),fmtTime(a.timestamp),a.actorEmail||a.actorUid,a.action,a.target,a.details||'—');
}
$('auditFilter').oninput=renderAudit;
$('exportAudit').onclick=()=>{
  const list=filteredAudit();
  if (!list.length) return toast('No audit records');
  exportCsv('mamdrop-audit-log.csv',['Time','Admin','Action','Target','Details'],
    list.map(a=>[new Date(a.timestamp).toISOString(),a.actorEmail||a.actorUid,a.action,a.target,a.details||'']));
};

async function boot() {
  if (demo) {
    api = await connectDemo();
    api.observe(user => {
      clearSubs();
      currentAuthUser = user; me = null;
      if (!user) return showGate('Sign in as the Demo Admin to explore the admin console.');
      const meData = api; // watch current profile through shared sandbox
      gateSubs.push(api.watch('users/'+user.uid, u => {
        if (u?.role==='admin' && !u.banned) { me=u; showPanel(); renderUsers(); renderOverview(); }
        else showGate(`Signed in as ${user.email} (regular user). Switch to Demo Admin to continue.`);
      }));
      void meData;
    });
    return;
  }
  api = await connect();
  api.observe(user => {
    clearSubs();
    currentAuthUser = user; me = null;
    if (!user) return showGate('Please sign in on the home page with an administrator account.');
    showGate('Checking administrator permissions…');
    gateSubs.push(api.watch('users/'+user.uid, profile => {
      if (profile?.role !== 'admin' || profile.banned) return showGate('Access denied. An active administrator account is required.',true);
      me = profile;
      showPanel();
    }, err => showGate('Could not verify admin role: '+(err.message||''),true)));
  });
}
boot().catch(()=>showGate('Unable to connect to Firebase. Check public/config.js and network.',true));
