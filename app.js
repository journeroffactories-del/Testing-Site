import {telegram as configTelegram, supportEmail as configEmail} from './config.js';
import {$,demo,connect,DEFAULT_SETTINGS,row,btn,badge,toast,exportCsv,fmtTime} from './shared.js';
import {connectDemo} from './demo.js';

const icons = {
  link:'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a9 8 0 0 1 18 0',
  download:'M12 3v12m-5-5 5 5 5-5M3 15v6h18v-6',
  paste:'M8 5H4v17h16V5h-4M8 2h8v5H8zM8 12h8m-8 5h5'
};
document.querySelectorAll('[data-icon]').forEach(el=>{
  el.innerHTML = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[el.dataset.icon]+'"/></svg>';
});
document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('menu').onclick=()=>$('menu').setAttribute('aria-expanded',$('nav').classList.toggle('open'));
$('nav').onclick=()=>{ $('nav').classList.remove('open'); $('menu').setAttribute('aria-expanded',false); };

let api, user, profile, settings={...DEFAULT_SETTINGS}, creating=false, busy=false, subscriptions=[], session=0;
let mode='single', historyData={}, tickets={}, bulkRunning=false;
const status=text=>{$('status').textContent=text;};
const sampleUrl='https://example.org/assets/mam-drop-starter-pack.zip';

function info(title,body) {
  $('heading').textContent=title;
  $('detail').textContent=body;
  $('info').showModal();
}
$('terms').onclick=()=>info('MAM drop · Terms of use',
  '1. Use MAM drop only with links to assets you own or are authorized to download.\n\n'
  +'2. One credit is used when a download ticket is issued. Tickets can be time-limited, so save your file promptly.\n\n'
  +'3. Never submit links containing private tokens, passwords or session cookies. Exact submitted URLs are stored in your history for duplicate protection.\n\n'
  +'4. If a transfer fails, open a support ticket from your Account so our team can verify or refund the credit.');
$('privacy').onclick=()=>info('MAM drop · Privacy',
  'MAM drop stores your account email, credit balance, submitted URLs and timestamps to operate the service. Administrators can view download history and support tickets to assist you.\n\n'
  +'The asset provider receives the URL you submit in order to prepare your file. Avoid sensitive or private links. To request data deletion, contact the MAM drop support desk.');

function tgUrl() {
  const raw = settings.telegram || configTelegram;
  return /^https:\/\/t\.me\//.test(raw) ? raw : '';
}
function supportEmailValue() {
  return settings.supportEmail || configEmail || '';
}
function openBuy(presetCode='') {
  const label = mode==='bulk' ? 'MAM drop credit packs' : (profile ? `You have ${profile.credits} credit${profile.credits===1?'':'s'}` : 'MAM drop credit packs');
  $('buySummary').textContent = label + '. Redeem a code instantly or order a pack from the MAM drop team.';
  $('promoMsg').textContent = '';
  if (presetCode) $('promoCode').value = presetCode;
  const tg = tgUrl();
  if (tg) { $('tgBuy').href = tg; $('tgBuy').style.display = ''; }
  else $('tgBuy').style.display = 'none';
  const email = supportEmailValue();
  $('supportEmailText').textContent = email ? 'Support email: ' + email : (tg ? '' : 'Tip: use “Open support ticket” below — your request goes straight to the MAM drop admin inbox.');
  $('buy').showModal();
}
$('tgFooter').onclick=()=>{
  const tg = tgUrl();
  if (tg) window.open(tg,'_blank','noopener,noreferrer');
  else openBuy();
};

function applySettings(raw) {
  settings = {...DEFAULT_SETTINGS, ...(raw || {})};
  const showAnn = settings.announcementOn && settings.announcement.trim() && sessionStorage.getItem('mamdrop_ann_hide') !== '1';
  $('announce').hidden = !showAnn;
  $('announceText').textContent = settings.announcement;
  $('starterCreditsLabel').textContent = settings.signupBonus && settings.signupCredits > 0
    ? `${settings.signupCredits} free trial credit${settings.signupCredits===1?'':'s'} on sign-up`
    : 'Starter credits via promo codes';
  $('proCreditsLabel').textContent = settings.proCredits + ' credits';
  $('proPackLinks').textContent = settings.proCredits + ' unique asset links';
  $('proPriceText').textContent = settings.proPriceText;
  $('customPriceText').textContent = settings.customPriceText;
  $('maintenanceNote').hidden = !settings.maintenance;
  if (!busy) validate();
}
$('announceClose').onclick=()=>{ sessionStorage.setItem('mamdrop_ann_hide','1'); $('announce').hidden=true; };

function login() {
  if (user) return $('account').showModal();
  $('title').textContent = creating ? 'Create account' : 'Sign in';
  $('auth').showModal();
}
$('start').onclick=$('login').onclick=login;
$('toggle').onclick=()=>{
  creating=!creating;
  $('title').textContent=$('submit').textContent=creating?'Create account':'Sign in';
  $('toggle').textContent=creating?'Sign in instead':'Create an account';
  $('password').autocomplete=creating?'new-password':'current-password';
  $('message').textContent='';
};
async function authenticate(task) {
  $('message').textContent='Please wait…';
  try { await task(); $('message').textContent=''; $('auth').close(); }
  catch(e){$('message').textContent=errorText(e);}
}
function errorText(e) {
  if (e.code?.startsWith('auth/')) return e.code.slice(5).replaceAll('-',' ')+'. Please try again.';
  return (e.message || 'Connection failed. Please try again.').replace(/^Firebase:\s*/i,'');
}
$('credentials').onsubmit=e=>{
  e.preventDefault();
  if (!api || demo) return;
  const method=creating?api.a.createUserWithEmailAndPassword:api.a.signInWithEmailAndPassword;
  authenticate(async()=>{
    const result=await method(api.auth,$('email').value.trim(),$('password').value);
    if (!result.user.emailVerified) {
      try {await api.a.sendEmailVerification(result.user);} catch {status('Use Account to request a verification email.');}
    }
  });
};
$('google').onclick=()=>api && !demo && authenticate(()=>api.a.signInWithPopup(api.auth,new api.a.GoogleAuthProvider()));
$('reset').onclick=async()=>{
  if (!api || demo) return;
  try {
    await api.a.sendPasswordResetEmail(api.auth,$('email').value.trim());
    $('message').textContent='Check your inbox for reset instructions.';
  } catch(e){$('message').textContent=errorText(e);}
};
$('verify').onclick=async()=>{
  if (!api || demo || !user) return;
  try {await api.a.sendEmailVerification(user); $('note').textContent='Check your inbox, then sign out and sign in again.'; toast('Verification email sent');}
  catch(e){$('note').textContent=errorText(e);}
};
$('out').onclick=()=>{
  if (!user) return;
  if (demo) api.signOut();
  else api.a.signOut(api.auth);
  toast('Signed out');
};
$('demoUserBtn').onclick=()=>{ api.switchUser('user'); $('auth').close(); toast('Signed in as Demo User'); };
$('demoAdminBtn').onclick=()=>{ api.switchUser('admin'); $('auth').close(); toast('Demo Admin active — Admin panel unlocked!'); };
$('demoSwitchBtn').onclick=()=>{
  const isAdmin = profile?.role === 'admin';
  api.switchUser(isAdmin ? 'user' : 'admin');
  $('account').close();
  toast(isAdmin ? 'Switched to Demo User' : 'Switched to Demo Admin');
};

function statusBadge(text) {
  const kind = text === 'Completed' ? 'ok' : text === 'Refunded' ? 'warn' : 'muted';
  return badge(text || 'Completed', kind);
}
function renderHistory() {
  $('history').replaceChildren();
  const term = $('historySearch').value.trim().toLowerCase();
  const entries = Object.values(historyData || {}).filter(e => !term || (e.url + ' ' + e.status).toLowerCase().includes(term)).sort((a,b)=>b.timestamp-a.timestamp);
  if (!entries.length) {
    const tr = $('history').insertRow(), td = tr.insertCell();
    td.colSpan = 4; td.textContent = term ? 'No links match your filter.' : 'No downloads yet. Your saved files appear here.';
    return;
  }
  for(const entry of entries) {
    const copy = btn('Copy URL', async()=>{
      try {await navigator.clipboard.writeText(entry.url); toast('Link copied');}
      catch {$('note').textContent='Select the URL to copy it manually.';}
    }, 'mini-btn');
    row($('history'), fmtTime(entry.timestamp), entry.url, statusBadge(entry.status), copy);
  }
}
$('historySearch').oninput = renderHistory;
$('exportHistory').onclick=()=>{
  const entries = Object.values(historyData || {}).sort((a,b)=>b.timestamp-a.timestamp);
  if (!entries.length) return toast('No downloads to export yet');
  exportCsv('mamdrop-download-history.csv', ['Date','Link','Status'],
    entries.map(e => [new Date(e.timestamp).toISOString(), e.url, e.status]));
  toast('History exported as CSV');
};

$('acctTabDl').onclick=()=>{ $('acctTabDl').classList.add('active'); $('acctTabSupport').classList.remove('active'); $('acctPanelDl').hidden=false; $('acctPanelSupport').hidden=true; };
$('acctTabSupport').onclick=()=>{ $('acctTabSupport').classList.add('active'); $('acctTabDl').classList.remove('active'); $('acctPanelSupport').hidden=false; $('acctPanelDl').hidden=true; };
$('supportFooter').onclick=async()=>{
  if (!user) login();
  if (user || demo) { $('account').showModal(); $('acctTabSupport').click(); }
  else info('Support desk','Sign in to open a support ticket so our team can track and reply to your request.');
};
$('ticketForm').onsubmit=async e=>{
  e.preventDefault();
  if (!user) return login();
  const btnSubmit = $('ticketForm').querySelector('button[type=submit]');
  btnSubmit.disabled = true;
  try {
    await api.call('support',{action:'create',subject:$('ticketSubject').value,message:$('ticketMessage').value,url:$('ticketUrl').value.trim()});
    $('ticketForm').reset();
    toast('Ticket sent to MAM drop support!');
  } catch(err){ toast(errorText(err)); }
  finally { btnSubmit.disabled=false; }
};
function renderTickets() {
  const host = $('myTickets');
  host.replaceChildren();
  const list = Object.values(tickets || {}).sort((a,b)=>b.updatedAt-a.updatedAt);
  if (!list.length) { const p=document.createElement('p'); p.className='empty-note'; p.textContent='No tickets yet. Questions about packs or a link? Send one above.'; host.append(p); return; }
  for (const t of list) {
    const card = document.createElement('div'); card.className = 'ticket-card';
    const head = document.createElement('div'); head.style.display='flex'; head.style.justifyContent='space-between'; head.style.gap='8px'; head.style.flexWrap='wrap';
    const b = document.createElement('strong'); b.textContent = t.subject;
    const st = badge(t.status === 'closed' ? 'Closed' : t.status === 'replied' ? 'Replied ✓' : 'Open',
      t.status === 'closed' ? 'muted' : t.status === 'replied' ? 'ok' : 'warn');
    head.append(b, st);
    const msg = document.createElement('p'); msg.textContent = t.message;
    card.append(head, msg);
    if (t.url) { const u = document.createElement('div'); u.style.font='12px monospace'; u.textContent = t.url; card.append(u); }
    if (t.reply) {
      const r = document.createElement('div'); r.className = 'ticket-reply';
      const rb = document.createElement('b'); rb.textContent = 'MAM drop reply: ';
      r.append(rb, document.createTextNode(t.reply));
      card.append(r);
    }
    const close = btn(t.status === 'closed' ? 'Reopen' : 'Close ticket', async()=>{
      try { await api.call('support',{action:'close',uid:user.uid,ticketId:t.id,close:t.status!=='closed'}); }
      catch(e){ toast(errorText(e)); }
    }, 'mini-btn');
    card.append(close);
    host.append(card);
  }
}

function render(data) {
  profile=data;
  $('balance').hidden=!profile;
  $('admin').hidden=profile?.role!=='admin'||profile.banned;
  if (!profile) {
    $('summary').textContent='';
  } else {
    const label=profile.credits+' credit'+(profile.credits===1?'':'s');
    $('balance').textContent=label;
    $('summary').textContent=label+' · '+(profile.banned?'Banned':user.emailVerified?'Active':'Verify email, then sign out and back in')
      +' · Trial '+(profile.usedOneTimeTrial?'used or locked':'available');
  }
  $('demoSwitchBtn').textContent = profile?.role === 'admin' ? 'Switch to Demo User' : 'Switch to Demo Admin';
  if (!busy && $('ready').hidden && mode==='single') validate();
}

async function changeUser(next) {
  const prevUid = user?.uid;
  const version=++session;
  subscriptions.forEach(stop=>stop());
  subscriptions=[];
  user=next;
  $('auth').close();
  if (prevUid !== next?.uid) $('account').close();
  $('password').value=''; $('note').textContent='';
  $('login').textContent=user?'Account':'Sign in';
  $('identity').textContent=user?.email||'';
  $('verify').hidden=!user||user.emailVerified||demo;
  clearTicket(); historyData={}; tickets={}; renderHistory(); renderTickets(); render(null);
  if (!user) return;
  const failed=e=>{if(version===session){$('summary').textContent=errorText(e);status(errorText(e));}};
  try {
    await api.call('profile');
    if(version!==session) return;
    subscriptions.push(api.watch('users/'+user.uid,render,failed),
      api.watch('downloads/'+user.uid,data=>{historyData=data||{};renderHistory();},failed),
      api.watch('tickets/'+user.uid,data=>{tickets=data||{};renderTickets();},()=>{}));
  } catch(e){failed(e);}
}

// Fast local feedback. The callable function independently checks every request.
function urlProblem(url) {
  try {
    const u=new URL(url);
    if (!/^https?:\/\//i.test(url)||u.username||u.password||/[\s\\]/.test(url)||url.length>2048) throw Error();
  } catch {return 'Enter a valid HTTP or HTTPS link.';}
}
function issue(url) {
  const bad = urlProblem(url);
  if (bad) return bad;
  if (!user) return 'Sign in to download.';
  if (!profile) return 'Waiting for your account…';
  if (profile.banned) return 'This account is banned.';
  if (!user.emailVerified) return 'Verify your email, then sign out and sign in again.';
  if (settings.maintenance) return 'Maintenance mode is ON. Downloads are temporarily paused.';
  if (Object.values(profile.ledger||{}).some(item=>item.url===url)) return 'You have already used this link.';
  if (profile.credits<=0) return 'Insufficient credits. Redeem a promo code or grab a pack.';
}
function activeValue() { return mode==='single' ? $('url').value.trim() : $('bulkUrls').value.trim(); }
function validate() {
  const url=activeValue();
  if (mode==='bulk') {
    const lines = parseBulkLines(url);
    status(lines.length ? `${lines.length} link${lines.length===1?'':'s'} queued · 1 credit per link · You have ${profile?profile.credits:0} credit${profile?.credits===1?'':'s'}` : (user?'Paste links below (one per line).':'Sign in to download.'));
    $('downloadLabel').textContent = `Download ${lines.length? '('+Math.min(lines.length, profile?.credits||0)+')' : 'Bulk'}`;
    return;
  }
  const problem = url ? issue(url) : '';
  $('downloadLabel').textContent = 'Download';
  status(url ? (problem || 'Valid link · 1 credit required') :
    !user?'Sign in to get your first credit free.':!user.emailVerified?'Verify your email, then sign out and sign in again.':'Paste an authorized link above.');
  try {
    const host = url ? new URL(url).hostname.replace(/^www\./,'') : '';
    $('urlMeta').textContent = host ? `Source: ${host} · Cost: 1 credit · Encrypted ticket delivery` : '';
  } catch { $('urlMeta').textContent = ''; }
}
function parseBulkLines(text) {
  return [...new Set(String(text||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean))].slice(0,25);
}
function clearTicket() {
  $('ready').hidden=true; $('ready').removeAttribute('href'); $('copyReady').hidden=true;
}
$('url').oninput=()=>{clearTicket();validate();};
$('bulkUrls').oninput=()=>{validate();};
$('clearUrl').onclick=()=>{ $('url').value=''; $('bulkUrls').value=''; clearTicket(); $('queue').replaceChildren(); validate(); $('url').focus(); };
$('paste').onclick=async()=>{
  try {
    const text = await navigator.clipboard.readText();
    if (mode==='bulk') { $('bulkUrls').value = text; validate(); }
    else { $('url').value = text; clearTicket(); validate(); }
  } catch {status('Clipboard blocked by browser — press Ctrl+V / long-press to paste.');}
  (mode==='single'?$('url'):$('bulkUrls')).focus();
};
function setMode(next) {
  mode = next;
  $('modeSingle').classList.toggle('active', mode==='single');
  $('modeBulk').classList.toggle('active', mode==='bulk');
  $('singleField').hidden = mode !== 'single';
  $('bulkUrls').hidden = mode !== 'bulk';
  $('urlMeta').textContent = '';
  if (mode==='bulk') clearTicket();
  validate();
}
$('modeSingle').onclick=()=>setMode('single');
$('modeBulk').onclick=()=>setMode('bulk');

// Drag & drop text or .txt files containing links onto the form.
$('tool').addEventListener('dragover',e=>{ e.preventDefault(); $('tool').classList.add('dropover'); });
$('tool').addEventListener('dragleave',()=>$('tool').classList.remove('dropover'));
$('tool').addEventListener('drop',async e=>{
  e.preventDefault(); $('tool').classList.remove('dropover');
  const file = e.dataTransfer.files?.[0];
  const text = file ? await file.text() : e.dataTransfer.getData('text');
  if (!text) return;
  const lines = text.split(/\r?\n/).filter(s=>s.trim());
  if (lines.length > 1 || mode==='bulk') { setMode('bulk'); $('bulkUrls').value=text.trim(); }
  else { setMode('single'); $('url').value=text.trim(); clearTicket(); }
  validate();
});

$('sample').onclick=async()=>{
  setMode('single');
  if (demo && !user) api.switchUser('user');
  $('url').value=sampleUrl;
  clearTicket();
  validate();
};

async function requestLink(url) {
  const res = await api.call('download',{url});
  return res.downloadUrl;
}
async function processSingle(url) {
  const href = await requestLink(url);
  if (!demo && new URL(href).protocol!=='https:') throw Error('Invalid file response');
  $('ready').href=href;
  if (demo) $('ready').download='MAM-drop-download-pass.svg';
  else $('ready').removeAttribute('download');
  $('ready').hidden=false;
  $('copyReady').hidden=false;
  status('1 credit used · Your file is ready!');
  toast('File ready — hit “Ready to download”!');
}
$('copyReady').onclick=async()=>{
  try { await navigator.clipboard.writeText($('ready').href); toast('Ticket link copied'); }
  catch { toast('Could not copy automatically'); }
};

$('tool').onsubmit=async e=>{
  e.preventDefault();
  if (busy) return;
  if (!user) { status('Sign in to download.'); login(); return; }
  if (mode==='single') {
    const url=$('url').value.trim(), problem=issue(url);
    if (problem) {status(problem);if(problem.startsWith('Insufficient')||problem.startsWith('Maintenance')) return; toast(problem); return;}
    const version=session;
    busy=true;
    $('url').disabled=$('download').disabled=$('paste').disabled=true;
    status('Preparing your file…');
    try { await processSingle(url); }
    catch(err){if(version===session) status(errorText(err));}
    finally {busy=false;$('url').disabled=$('download').disabled=$('paste').disabled=false; validateButtonOnly();}
  } else {
    const lines = parseBulkLines($('bulkUrls').value);
    if (!lines.length) return status('Paste at least one link per line for Bulk drop.');
    bulkRunning = true; busy = true;
    $('bulkUrls').disabled=$('download').disabled=$('paste').disabled=true;
    $('queue').replaceChildren();
    let ok = 0, failed = 0;
    for (const line of lines) {
      const item = document.createElement('div'); item.className='queue-item';
      const u = document.createElement('span'); u.className='q-url'; u.textContent = line;
      const stateBox = document.createElement('span');
      stateBox.append(badge('Waiting…','muted'));
      item.append(u, stateBox);
      $('queue').append(item);
      const prob = issue(line);
      if (prob) {
        stateBox.replaceChildren(badge(prob.length > 34 ? 'Skipped' : prob, 'bad'));
        const why = document.createElement('small'); why.textContent = prob; why.style.fontSize='11px'; why.style.display='block';
        stateBox.append(why);
        failed++;
        continue;
      }
      stateBox.replaceChildren(badge('Preparing…','warn'));
      try {
        const href = await requestLink(line);
        if (demo) {
          const a = document.createElement('a'); a.href = href; a.download = 'MAM-drop-file-'+ok+'.svg'; a.className = 'button green mini-btn'; a.textContent = 'Save ↓';
          stateBox.replaceChildren(a);
        } else {
          const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.className = 'button green mini-btn'; a.textContent = 'Open ↗';
          stateBox.replaceChildren(a);
        }
        ok++;
      } catch(err) {
        stateBox.replaceChildren(badge('Failed','bad'));
        const why = document.createElement('small'); why.textContent = errorText(err); why.style.fontSize='11px'; why.style.display='block';
        stateBox.append(why);
        failed++;
      }
    }
    bulkRunning = false; busy = false;
    $('bulkUrls').disabled=$('download').disabled=$('paste').disabled=false;
    status(`Bulk drop complete: ${ok} ready, ${failed} skipped/failed. Credits charged: ${ok}.`);
    toast(`Bulk drop finished — ${ok} file${ok===1?'':'s'} ready`);
    validate();
  }
};
function validateButtonOnly() {
  if (settings.maintenance) $('download').disabled = true;
  else $('download').disabled = false;
}

function doRedeem(codeInput, msgEl) {
  if (!user) { login(); return; }
  const code = codeInput.value.trim();
  if (!code) { if (msgEl) msgEl.textContent = 'Enter a promo code first.'; return toast('Enter a promo code'); }
  if (msgEl) msgEl.textContent = 'Checking code…';
  api.call('redeem',{code}).then(res=>{
    if (msgEl) msgEl.textContent = `🎉 Added ${res.creditsAdded} credits! New balance: ${res.balance} credits.`;
    toast(`+${res.creditsAdded} credits added!`);
    codeInput.value = '';
    validate();
  }).catch(err=>{ if (msgEl) msgEl.textContent = errorText(err); toast(errorText(err)); });
}
$('redeemBtn').onclick=()=>doRedeem($('promoCode'),$('promoMsg'));
$('promoCode').onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); doRedeem($('promoCode'),$('promoMsg')); } };
$('homeRedeem').onclick=()=>{
  const code = $('homePromo').value.trim();
  if (!code) return $('buy').showModal();
  openBuy(code);
  doRedeem($('promoCode'),$('promoMsg'));
};
$('openCreditsFromAccount').onclick=()=>openBuy();
$('buyPro').onclick=()=>openBuy();
$('customPlan').onclick=()=>openBuy();
$('copyOrderBtn').onclick=async()=>{
  const msg = `Hi MAM drop team! I want to buy the Pro pack (${settings.proCredits} credits) or a custom credit pack. My account email: ${user?.email || 'my email'}`;
  try { await navigator.clipboard.writeText(msg); toast('Order message copied — paste it in Telegram or a ticket'); }
  catch { toast(msg); }
};
$('buySupportBtn').onclick=()=>{
  $('buy').close();
  if (!user) return login();
  $('account').showModal();
  $('acctTabSupport').click();
  $('ticketSubject').value = 'Credit pack purchase';
};

(async function boot() {
  if (demo) {
    api = await connectDemo();
    $('liveAuth').hidden = true;
    $('demoAuthBox').hidden = false;
    $('demoPill').hidden = false;
    $('sample').hidden = false;
    $('demoSwitchBtn').hidden = false;
    $('resetDemo').onclick = () => { if (confirm('Reset demo users, credits and logs to defaults?')) { api.reset(); toast('Demo sandbox reset'); } };
    api.watch('settings/public',applySettings,()=>{});
    api.observe(next => {
      // Auto sign in demo user on first load so all tools are immediately clickable.
      if (!next && !sessionStorage.getItem('mamdrop_signed_out')) { api.switchUser('user'); return; }
      changeUser(next);
    });
    const origOut = $('out').onclick;
    $('out').onclick = () => { sessionStorage.setItem('mamdrop_signed_out','1'); origOut(); };
    return;
  }
  try {
    api = await connect();
    api.watch('settings/public',applySettings,()=>{});
    api.observe(changeUser);
  } catch { status('Cannot connect to Firebase. Check configuration and network.'); }
})();
