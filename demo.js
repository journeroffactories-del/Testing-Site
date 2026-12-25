// Local demo sandbox. Simulates Firebase Auth, Realtime Database and Cloud Functions
// in localStorage so every page and button can be tested before Firebase is connected.
import {DEFAULT_SETTINGS} from './shared.js';
import {telegram as configTelegram, supportEmail as configEmail} from './config.js';

const KEY = 'mamdrop_demo_v3';
const STORAGE_OK = (() => { try { localStorage.setItem(KEY + '_t', '1'); localStorage.removeItem(KEY + '_t'); return true; } catch { return false; } })();
let memory = null;
const watchers = new Set();
const authWatchers = new Set();

function hashText(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return 'h' + h.toString(16);
}
function uidKey(prefix = 'u') {
  return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
}

function seed() {
  const now = Date.now(), day = 86400000;
  const users = {
    'demo-user': {uid:'demo-user',email:'you@mamdrop.local',role:'user',credits:3,usedOneTimeTrial:true,banned:false,createdAt:now - 5*day,ledger:{}},
    'demo-admin': {uid:'demo-admin',email:'admin@mamdrop.local',role:'admin',credits:25,usedOneTimeTrial:true,banned:false,createdAt:now - 20*day,ledger:{}},
    u_kavin: {uid:'u_kavin',email:'kavin@example.com',role:'user',credits:7,usedOneTimeTrial:true,banned:false,createdAt:now - 4*day,ledger:{}},
    u_diya: {uid:'u_diya',email:'diya@example.com',role:'user',credits:0,usedOneTimeTrial:true,banned:false,createdAt:now - 3*day,ledger:{}},
    u_leo: {uid:'u_leo',email:'leo@example.com',role:'user',credits:12,usedOneTimeTrial:false,banned:false,createdAt:now - 2*day,ledger:{}},
    u_spam: {uid:'u_spam',email:'spam@example.com',role:'user',credits:0,usedOneTimeTrial:true,banned:true,createdAt:now - day,ledger:{}}
  };
  const downloads = {};
  const addDl = (uid, url, hoursAgo, status = 'Completed') => {
    const id = uidKey('dl');
    const urlHash = hashText(url);
    const entry = {id,url,urlHash,timestamp:now - hoursAgo*3600000,status};
    (downloads[uid] ||= {})[id] = entry;
    users[uid].ledger[urlHash] = {...entry};
  };
  addDl('demo-user','https://example.org/assets/brand-pack.zip',26);
  addDl('u_kavin','https://example.org/assets/ui-kit-v3.fig',30);
  addDl('u_kavin','https://example.org/assets/icons-bundle.zip',5);
  addDl('u_diya','https://example.org/assets/presets-collection.zip',9,'Refunded');
  addDl('u_diya','https://example.org/assets/motion-pack.zip',3);
  addDl('u_leo','https://example.org/assets/fonts-pro.zip',1);
  users.u_diya.credits = 0; // ledger kept consistent with refunded entry removed below
  delete users.u_diya.ledger[hashText('https://example.org/assets/presets-collection.zip')];

  return {
    currentUid:'demo-user',
    users, downloads,
    promoCodes: {
      MAM10: {code:'MAM10',credits:5,maxUses:50,used:1,expiresAt:0,active:true,note:'Welcome bonus pack',redeemedBy:{},createdAt:now - day},
      FESTIVE: {code:'FESTIVE',credits:3,maxUses:20,used:0,expiresAt:now + 14*day,active:true,note:'Festival special',redeemedBy:{},createdAt:now}
    },
    tickets: {
      u_kavin: {tk_demo1: {id:'tk_demo1',uid:'u_kavin',email:'kavin@example.com',subject:'Pro pack bulk pricing',
        message:'Hi, I need 50 credits every month for our design team. Do you have a monthly bundle?',
        url:'',status:'open',reply:'',timestamp:now - 6*3600000,updatedAt:now - 6*3600000}}
    },
    settings: { public: {...DEFAULT_SETTINGS, telegram:configTelegram || '', supportEmail:configEmail || ''} },
    auditLogs: {
      lg_seed1: {actorUid:'demo-admin',actorEmail:'admin@mamdrop.local',action:'promo.save',target:'MAM10',details:'5 credits · max 50',timestamp:now - 20*3600000},
      lg_seed2: {actorUid:'demo-admin',actorEmail:'admin@mamdrop.local',action:'user.ban',target:'spam@example.com',details:'',timestamp:now - 12*3600000}
    }
  };
}

function load() {
  try {
    const raw = STORAGE_OK ? localStorage.getItem(KEY) : null;
    if (raw) return JSON.parse(raw);
  } catch {}
  const fresh = seed();
  saveRaw(fresh);
  return fresh;
}
function saveRaw(data) {
  memory = data;
  if (STORAGE_OK) { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} }
}
let state = load();

function getPath(obj, path) {
  if (!path) return obj;
  return path.split('/').filter(Boolean).reduce((acc, key) => (acc && typeof acc === 'object') ? acc[key] : undefined, obj);
}
const clone = v => v === undefined ? null : JSON.parse(JSON.stringify(v));
function notify() {
  saveRaw(state);
  for (const w of watchers) {
    const value = getPath(state, w.path);
    if (w.lastJson !== JSON.stringify(value ?? null)) {
      w.lastJson = JSON.stringify(value ?? null);
      w.cb(clone(value ?? null));
    }
  }
}
function notifyAuth() {
  const u = state.users[state.currentUid];
  const authUser = u ? {uid:u.uid, email:u.email, emailVerified:true} : null;
  for (const cb of authWatchers) cb(authUser);
}
window.addEventListener('storage', e => {
  if (e.key === KEY && e.newValue) {
    try { state = JSON.parse(e.newValue); notify(); notifyAuth(); } catch {}
  }
});

function manage(user, action, amount) {
  if (!user || user.role !== 'user') return;
  let {credits, usedOneTimeTrial, banned} = user;
  switch(action) {
    case 'add':
    case 'deduct':
      if (!Number.isSafeInteger(amount) || amount < 1) return;
      credits += action === 'add' ? amount : -amount;
      if (!credits) usedOneTimeTrial = true;
      break;
    case 'reset': credits = 0; usedOneTimeTrial = true; break;
    case 'lock': if (!usedOneTimeTrial) credits--; usedOneTimeTrial = true; break;
    case 'unlock': if (usedOneTimeTrial) credits++; usedOneTimeTrial = false; break;
    case 'ban': banned = true; break;
    case 'restore': banned = false; break;
    default: return;
  }
  if (credits < 0 || credits > 1000000) return;
  return {...user, credits, usedOneTimeTrial, banned};
}
function addAudit(action, target, details = '') {
  const me = state.users[state.currentUid];
  const id = uidKey('lg');
  state.auditLogs[id] = {actorUid:me.uid, actorEmail:me.email, action, target:String(target || ''), details:String(details || ''), timestamp:Date.now()};
}
function requireAdmin() {
  const me = state.users[state.currentUid];
  if (me?.role !== 'admin' || me.banned) throw Error('Admin only');
  return me;
}
function makeTicketFile(url, entryId) {
  const host = new URL(url).hostname;
  const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="560" viewBox="0 0 900 560">
<rect width="900" height="560" fill="#141614"/>
<rect x="28" y="28" width="844" height="504" rx="22" fill="#ffffff" stroke="#3AE40F" stroke-width="8"/>
<rect x="60" y="60" width="210" height="42" rx="8" fill="#3AE40F"/>
<text x="165" y="89" text-anchor="middle" font-family="Arial,sans-serif" font-size="21" font-weight="bold" fill="#141614">MAM DROP PASS</text>
<text x="60" y="195" font-family="Arial,sans-serif" font-size="56" font-weight="800" fill="#141614">File ready ✓</text>
<text x="60" y="245" font-family="Arial,sans-serif" font-size="24" fill="#141614">Source host: ${esc(host)}</text>
<text x="60" y="285" font-family="Arial,sans-serif" font-size="20" fill="#444">Ticket: ${esc(entryId)} · Demo preview</text>
<text x="60" y="335" font-family="Arial,sans-serif" font-size="18" fill="#444">Connect Firebase + ASSET_API to deliver real files.</text>
<rect x="60" y="420" width="780" height="70" rx="12" fill="#3AE40F"/>
<text x="450" y="466" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="bold" fill="#141614">1 CREDIT USED · MAM DROP</text>
</svg>`;
  return URL.createObjectURL(new Blob([svg], {type:'image/svg+xml'}));
}

async function call(name, data = {}) {
  if (name === 'profile') {
    const uid = state.currentUid, me = state.users[uid];
    if (me) me.email = me.email;
    notify();
    return true;
  }
  if (name === 'download') {
    const uid = state.currentUid, user = state.users[uid];
    if (!user) throw Error('Sign in to download.');
    if (user.banned) throw Error('This account is banned.');
    if (state.settings.public.maintenance) throw Error('MAM drop is in maintenance mode. Please try again shortly.');
    const url = String(data.url || '').trim();
    try { const u = new URL(url); if (!/^https?:$/.test(u.protocol) || u.username || u.password || /\s/.test(url)) throw Error(); }
    catch { throw Error('Enter a valid HTTP or HTTPS link'); }
    if (Object.values(user.ledger || {}).some(e => e.url === url)) throw Error('You have already used this link');
    if (user.credits <= 0) throw Error('Insufficient credits. Grab a pack or redeem a code.');
    const id = uidKey('dl'), urlHash = hashText(url);
    const entry = {id, url, urlHash, timestamp:Date.now(), status:'Completed'};
    user.credits -= 1;
    user.usedOneTimeTrial = true;
    (user.ledger ||= {})[urlHash] = {...entry};
    (state.downloads[uid] ||= {})[id] = entry;
    notify();
    return {downloadUrl:makeTicketFile(url, id), id};
  }
  if (name === 'redeem') {
    const uid = state.currentUid, user = state.users[uid];
    if (!user) throw Error('Sign in first');
    if (user.banned) throw Error('Account unavailable');
    const code = String(data.code || '').trim().toUpperCase();
    const p = state.promoCodes[code];
    if (!p || p.active === false) throw Error('Invalid promo code');
    if (p.expiresAt && p.expiresAt < Date.now()) throw Error('This promo code has expired');
    if (p.maxUses && p.used >= p.maxUses) throw Error('This promo code is fully redeemed');
    if (p.redeemedBy?.[uid]) throw Error('You already redeemed this code');
    p.used = (p.used || 0) + 1;
    (p.redeemedBy ||= {})[uid] = Date.now();
    user.credits = Math.min(1000000, user.credits + p.credits);
    notify();
    return {creditsAdded:p.credits, balance:user.credits};
  }
  if (name === 'adjust') {
    requireAdmin();
    const {uid, action, amount} = data;
    const next = manage(state.users[uid], action, Number(amount));
    if (!next) throw Error('Check the amount and user role');
    state.users[uid] = next;
    addAudit('user.' + action, next.email, amount ? 'Amount: ' + amount : '');
    notify();
    return true;
  }
  if (name === 'support') {
    const {action} = data;
    if (action === 'create') {
      const me = state.users[state.currentUid];
      if (!me) throw Error('Sign in to contact support');
      const subject = String(data.subject || '').trim(), message = String(data.message || '').trim();
      if (!subject || !message) throw Error('Enter a subject and message');
      const id = uidKey('tk');
      ((state.tickets[me.uid] ||= {})[id]) = {id, uid:me.uid, email:me.email, subject, message,
        url:String(data.url || '').trim(), status:'open', reply:'', timestamp:Date.now(), updatedAt:Date.now()};
      notify();
      return {id};
    }
    if (action === 'close') {
      const targetUid = data.uid || state.currentUid;
      if (targetUid !== state.currentUid) requireAdmin();
      const t = state.tickets[targetUid]?.[data.ticketId];
      if (!t) throw Error('Ticket not found');
      t.status = data.close === false ? 'open' : 'closed';
      t.updatedAt = Date.now();
      notify();
      return true;
    }
  }
  if (name === 'adminOps') {
    requireAdmin();
    const {action} = data;
    const now = Date.now();
    if (action === 'setSettings') {
      state.settings.public = {...state.settings.public, ...data.settings};
      addAudit('settings.save', 'site', `Maintenance: ${state.settings.public.maintenance}`);
      notify();
      return state.settings.public;
    }
    if (action === 'savePromo') {
      const code = String(data.code || '').trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw Error('Code must be 3–32 letters, numbers, - or _');
      const existing = state.promoCodes[code];
      state.promoCodes[code] = {code, credits:Number(data.credits), maxUses:Number(data.maxUses),
        expiresAt:Number(data.expiresAt || 0), note:String(data.note || ''), active:data.active !== false,
        used:existing?.used || 0, redeemedBy:existing?.redeemedBy || {}, createdAt:existing?.createdAt || now, updatedAt:now};
      addAudit('promo.save', code, `${data.credits} credits · max ${data.maxUses}`);
      notify();
      return true;
    }
    if (action === 'deletePromo') {
      const code = String(data.code || '').toUpperCase();
      delete state.promoCodes[code];
      addAudit('promo.delete', code);
      notify();
      return true;
    }
    if (action === 'refund') {
      const {uid, downloadId} = data;
      const entry = state.downloads[uid]?.[downloadId];
      if (!entry) throw Error('Download entry not found');
      if (entry.status === 'Refunded') throw Error('Already refunded');
      entry.status = 'Refunded';
      entry.refundedAt = now;
      const u = state.users[uid];
      u.credits = Math.min(1000000, u.credits + 1);
      if (u.ledger) delete u.ledger[entry.urlHash];
      addAudit('download.refund', u.email, entry.url);
      notify();
      return true;
    }
    if (action === 'setRole') {
      const {uid, role} = data;
      if (uid === state.currentUid) throw Error('You cannot change your own role');
      state.users[uid].role = role;
      addAudit('user.role', state.users[uid].email, 'New role: ' + role);
      notify();
      return true;
    }
    if (action === 'bulkAdjust') {
      let done = 0;
      for (const uid of (data.uids || []).slice(0, 50)) {
        const u = state.users[uid];
        if (!u || u.role === 'admin' || uid === state.currentUid) continue;
        const next = data.kind === 'add' ? manage(u, 'add', Number(data.amount)) : manage(u, data.kind);
        if (next) { state.users[uid] = next; done++; }
      }
      addAudit('user.bulk_' + data.kind, done + ' users', '');
      notify();
      return {done};
    }
    if (action === 'replyTicket') {
      const t = state.tickets[data.uid]?.[data.ticketId];
      if (!t) throw Error('Ticket not found');
      t.reply = String(data.reply || '').trim();
      t.status = 'replied';
      t.repliedBy = state.users[state.currentUid].email;
      t.updatedAt = now;
      addAudit('ticket.reply', data.uid, t.reply.slice(0, 60));
      notify();
      return true;
    }
    throw Error('Unknown admin action');
  }
  throw Error('Unknown callable: ' + name);
}

export function connectDemo() {
  return Promise.resolve({
    demo: true,
    a: null,
    auth: null,
    observe(cb) { authWatchers.add(cb); queueMicrotask(notifyAuth); return () => authWatchers.delete(cb); },
    watch(path, cb) {
      const w = {path, cb, lastJson:undefined};
      watchers.add(w);
      w.lastJson = JSON.stringify(getPath(state, path) ?? null);
      queueMicrotask(() => cb(clone(getPath(state, path) ?? null)));
      return () => watchers.delete(w);
    },
    call,
    switchUser(kind) {
      const map = {user:'demo-user', admin:'demo-admin'};
      const next = map[kind] || kind;
      if (!state.users[next]) {
        state.users[next] = {uid:next, email:next + '@mamdrop.local', role:'user', credits:1,
          usedOneTimeTrial:false, banned:false, createdAt:Date.now(), ledger:{}};
      }
      state.currentUid = next;
      saveRaw(state);
      notifyAuth();
    },
    signOut() { state.currentUid = null; saveRaw(state); notifyAuth(); },
    reset() {
      state = seed();
      saveRaw(state);
      notify();
      notifyAuth();
    }
  });
}
