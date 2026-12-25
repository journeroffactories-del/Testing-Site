import {firebaseConfig} from './config.js';
export const $ = id => document.getElementById(id);
export const demo = firebaseConfig.apiKey === 'YOUR_API_KEY';
export const DEFAULT_SETTINGS = {
  announcement:'', announcementOn:false, maintenance:false,
  telegram:'', supportEmail:'', signupBonus:true, signupCredits:1,
  proCredits:10, proPriceText:'Ask for current pricing', customPriceText:'Let’s talk'
};
export function row(body, ...values) {
  const tr = body.insertRow();
  for (const value of values) {
    const td = tr.insertCell();
    if (value instanceof Node) td.append(value);
    else td.textContent = value ?? '';
  }
  return tr;
}
export function btn(text, onClick, className = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (className) b.className = className;
  b.onclick = onClick;
  return b;
}
export function toast(message) {
  let host = $('toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    document.body.append(host);
  }
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = message;
  host.append(item);
  setTimeout(() => item.classList.add('show'), 20);
  setTimeout(() => { item.classList.remove('show'); setTimeout(() => item.remove(), 250); }, 3400);
}
export function exportCsv(filename, headers, rows) {
  const esc = v => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  };
  const csv = '﻿' + [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function fmtTime(ts) {
  return ts ? new Date(ts).toLocaleString() : '—';
}
export function badge(text, kind = '') {
  const span = document.createElement('span');
  span.className = 'badge ' + kind;
  span.textContent = text;
  return span;
}
export async function connect() {
  const base = 'https://www.gstatic.com/firebasejs/11.10.0/firebase-';
  const [core,a,d,f] = await Promise.all(['app','auth','database','functions'].map(name=>import(base+name+'.js')));
  const app = core.initializeApp(firebaseConfig);
  const auth = a.getAuth(app), db = d.getDatabase(app), functions = f.getFunctions(app);
  return {auth,a,
    observe:callback=>a.onAuthStateChanged(auth,callback),
    watch:(path,callback,error)=>d.onValue(d.ref(db,path),snap=>callback(snap.val()),error),
    call:async(name,data)=>(await f.httpsCallable(functions,name)(data)).data};
}
