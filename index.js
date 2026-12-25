const {onCall,HttpsError} = require('firebase-functions/v2/https');
const {onValueCreated} = require('firebase-functions/v2/database');
const {initializeApp} = require('firebase-admin/app');
const {getDatabase} = require('firebase-admin/database');
const {createHash} = require('node:crypto');
const {valid,check,spend,manage,normalizeCode,redeemPromo,refund,sanitizeSettings,DEFAULT_SETTINGS} = require('./policy');
initializeApp();
const db = getDatabase();
const account = uid => db.ref('users/'+uid);
const read = async ref => (await ref.get()).val();
const fail = message => {throw new HttpsError('failed-precondition',message)};
function identify(req) {
  if (!req.auth?.token.email) throw new HttpsError('unauthenticated','Sign in first');
  return req.auth.uid;
}
function isAdminProfile(u) {
  return u?.role === 'admin' && !u.banned;
}
async function requireAdmin(req) {
  const uid = identify(req);
  const me = await read(account(uid));
  if (!isAdminProfile(me)) throw new HttpsError('permission-denied','Admin only');
  return {uid,email:me.email || req.auth.token.email};
}
async function audit(actor, action, target, details = '') {
  await db.ref('auditLogs').push({
    actorUid:actor.uid, actorEmail:actor.email || actor.uid,
    action, target:String(target || '').slice(0,300), details:String(details || '').slice(0,500),
    timestamp:Date.now()
  });
}

exports.profile = onCall(async req => {
  const uid = identify(req), email = req.auth.token.email;
  const settings = {...DEFAULT_SETTINGS, ...((await read(db.ref('settings/public'))) || {})};
  await account(uid).transaction(old => old ? {...old,email} :
    {email,role:'user',credits:settings.signupBonus ? settings.signupCredits : 0,
      usedOneTimeTrial:!settings.signupBonus || settings.signupCredits === 0,banned:false,createdAt:Date.now()});
  return true;
});

// Set these only in functions/.env. The provider must authorize the asset,
// enforce an allowlist and return a private, short-lived HTTPS ticket.
async function processDownloadLink(url) {
  const {ASSET_API,ASSET_HOST} = process.env;
  if (!ASSET_API?.startsWith('https://') || !ASSET_HOST) fail('Download service is not configured');
  try {
    const response = await fetch(ASSET_API,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.ASSET_TOKEN},
      body:JSON.stringify({url})
    });
    if (!response.ok) throw Error();
    const {downloadUrl} = await response.json();
    const ticket = new URL(downloadUrl);
    if (ticket.protocol !== 'https:' || ticket.host !== ASSET_HOST || ticket.username || ticket.password) throw Error();
    return ticket.href;
  } catch {fail('Could not prepare this file. No credit spent.')}
}

exports.download = onCall({secrets:['ASSET_TOKEN']}, async req => {
  const uid = identify(req);
  if (!req.auth.token.email_verified) fail('Verify your email and sign in again');
  const settings = await read(db.ref('settings/public'));
  if (settings?.maintenance) fail('MAM drop is in maintenance mode. Please try again shortly.');
  const url = req.data?.url?.trim?.();
  if (!valid(url)) fail('Enter a valid HTTP or HTTPS link');
  const urlHash = createHash('sha256').update(url).digest('hex');
  const ref = account(uid);
  const reason = check(await read(ref),urlHash);
  if (reason) fail(reason);
  // Prepare first. Only a transaction winner receives the ticket.
  const downloadUrl = await processDownloadLink(url);
  const id = db.ref('downloads/'+uid).push().key;
  const entry = {id,uid,url,urlHash,timestamp:Date.now(),status:'Completed'};
  const result = await ref.transaction(user => user === null ? null : spend(user,entry));
  if (!result.committed || !result.snapshot.exists()) fail(check(result.snapshot.val(),urlHash) || 'Retry this request');
  return {downloadUrl,id};
});

// Durable, idempotent projection. A lost browser connection cannot undo a debit.
exports.history = onValueCreated({ref:'/users/{uid}/ledger/{hash}',retry:true}, async event => {
  const {id,...entry} = event.data.val();
  await db.ref('downloads/'+event.params.uid+'/'+id).set(entry);
});

exports.adjust = onCall(async req => {
  const actor = await requireAdmin(req);
  const {uid,action,amount} = req.data || {};
  if (typeof uid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid) || uid===actor.uid) fail('Invalid user');
  const result = await account(uid).transaction(user => user === null ? null : manage(user,action,amount));
  if (!result.committed || !result.snapshot.exists()) fail('Check the amount and user role');
  await audit(actor,'user.'+action,result.snapshot.val().email || uid,amount ? 'Amount: '+amount : '');
  return true;
});

exports.redeem = onCall(async req => {
  const uid = identify(req);
  if (!req.auth.token.email_verified) fail('Verify your email and sign in again');
  const code = normalizeCode(req.data?.code);
  if (!code) fail('Enter a valid promo code');
  const now = Date.now();
  const ref = db.ref('promoCodes/'+code);
  const claim = await ref.transaction(promo => redeemPromo(promo,uid,now));
  if (!claim.committed) fail('Invalid, expired or already used promo code');
  const credits = claim.snapshot.val().credits;
  const result = await account(uid).transaction(user => {
    if (!user || user.banned) return;
    return {...user,credits:Math.min(1000000,(user.credits || 0) + credits)};
  });
  if (!result.committed) {
    await ref.transaction(p => {
      if (!p) return p;
      const redeemedBy = {...p.redeemedBy};
      delete redeemedBy[uid];
      return {...p,used:Math.max(0,(p.used || 1) - 1),redeemedBy};
    });
    fail('Could not credit this account');
  }
  return {creditsAdded:credits,balance:result.snapshot.val().credits};
});

exports.support = onCall(async req => {
  const uid = identify(req);
  const {action} = req.data || {};
  if (action === 'create') {
    const me = await read(account(uid));
    if (me?.banned) fail('Account unavailable');
    const subject = String(req.data.subject || '').trim().slice(0,120);
    const message = String(req.data.message || '').trim().slice(0,2000);
    const url = String(req.data.url || '').trim().slice(0,2048);
    if (!subject || !message) fail('Enter a subject and message');
    if (url && !valid(url)) fail('Enter a valid link or leave the link field empty');
    const existing = await read(db.ref('tickets/'+uid));
    const openCount = Object.values(existing || {}).filter(t => t.status !== 'closed').length;
    if (openCount >= 10) fail('You have too many open tickets. Close one or contact Telegram.');
    const ref = db.ref('tickets/'+uid).push();
    const ticket = {id:ref.key,uid,email:req.auth.token.email,subject,message,url,
      status:'open',reply:'',timestamp:Date.now(),updatedAt:Date.now()};
    await ref.set(ticket);
    return {id:ref.key};
  }
  if (action === 'close') {
    const targetUid = String(req.data.uid || uid);
    if (targetUid !== uid) await requireAdmin(req);
    const ref = db.ref(`tickets/${targetUid}/${req.data.ticketId}`);
    const ticket = await read(ref);
    if (!ticket) fail('Ticket not found');
    await ref.update({status:req.data.close === false ? 'open' : 'closed',updatedAt:Date.now()});
    return true;
  }
  throw new HttpsError('invalid-argument','Unknown support action');
});

exports.adminOps = onCall(async req => {
  const actor = await requireAdmin(req);
  const {action} = req.data || {};
  const now = Date.now();

  if (action === 'setSettings') {
    const current = (await read(db.ref('settings/public'))) || {};
    const clean = sanitizeSettings(req.data.settings,current);
    await db.ref('settings/public').set(clean);
    await audit(actor,'settings.save','site',`Maintenance: ${clean.maintenance}, Signup credits: ${clean.signupCredits}`);
    return clean;
  }

  if (action === 'savePromo') {
    const code = normalizeCode(req.data.code);
    if (!code) fail('Code must be 3–32 letters, numbers, - or _');
    const credits = Number(req.data.credits);
    const maxUses = Number(req.data.maxUses);
    const expiresAt = Number(req.data.expiresAt || 0);
    if (!Number.isSafeInteger(credits) || credits < 1 || credits > 100000) fail('Invalid credit amount');
    if (!Number.isSafeInteger(maxUses) || maxUses < 1 || maxUses > 1000000) fail('Invalid max redemptions');
    if (!Number.isSafeInteger(expiresAt) || expiresAt < 0) fail('Invalid expiry');
    const existing = await read(db.ref('promoCodes/'+code));
    const promo = {code,credits,maxUses,expiresAt,note:String(req.data.note || '').slice(0,200),
      active:req.data.active !== false,used:existing?.used || 0,
      redeemedBy:existing?.redeemedBy || {},createdAt:existing?.createdAt || now,updatedAt:now};
    await db.ref('promoCodes/'+code).set(promo);
    await audit(actor,'promo.save',code,`${credits} credits · max ${maxUses}`);
    return true;
  }

  if (action === 'deletePromo') {
    const code = normalizeCode(req.data.code);
    if (!code) fail('Invalid code');
    await db.ref('promoCodes/'+code).remove();
    await audit(actor,'promo.delete',code,'');
    return true;
  }

  if (action === 'refund') {
    const {uid,downloadId} = req.data || {};
    const downloadRef = db.ref(`downloads/${uid}/${downloadId}`);
    const entry = await read(downloadRef);
    if (!entry) fail('Download entry not found');
    if (entry.status === 'Refunded') fail('Already refunded');
    const result = await account(uid).transaction(user => refund(user,entry));
    if (!result.committed) fail('Could not refund this user');
    await downloadRef.update({status:'Refunded',refundedAt:now});
    await audit(actor,'download.refund',entry.email || uid,entry.url);
    return true;
  }

  if (action === 'setRole') {
    const {uid,role} = req.data || {};
    if (uid === actor.uid) fail('You cannot change your own role');
    if (!['admin','user'].includes(role)) fail('Invalid role');
    const target = await read(account(uid));
    if (!target) fail('User not found');
    if (target.role === 'admin' && role === 'user') {
      const snap = await db.ref('users').orderByChild('role').equalTo('admin').once('value');
      if ((snap.numChildren?.() || Object.keys(snap.val() || {}).length) <= 1) fail('At least one administrator is required');
    }
    await account(uid).update({role});
    await audit(actor,'user.role',target.email || uid,'New role: '+role);
    return true;
  }

  if (action === 'bulkAdjust') {
    const uids = Array.isArray(req.data.uids) ? req.data.uids.slice(0,50) : [];
    const kind = req.data.kind, amount = Number(req.data.amount || 0);
    if (!uids.length || !['add','ban','restore'].includes(kind)) fail('Invalid bulk action');
    let done = 0;
    for (const uid of uids) {
      if (typeof uid !== 'string' || uid === actor.uid) continue;
      const result = await account(uid).transaction(user => {
        if (!user || user.role === 'admin') return;
        return kind === 'add' ? manage(user,'add',amount) : manage(user,kind);
      });
      if (result.committed) done++;
    }
    await audit(actor,'user.bulk_'+kind,done+' users',kind === 'add' ? '+'+amount+' credits' : kind);
    return {done};
  }

  if (action === 'replyTicket') {
    const {uid,ticketId} = req.data || {};
    const reply = String(req.data.reply || '').trim().slice(0,2000);
    if (!reply) fail('Enter a reply');
    const ref = db.ref(`tickets/${uid}/${ticketId}`);
    if (!await read(ref)) fail('Ticket not found');
    await ref.update({reply,status:'replied',updatedAt:now,repliedBy:actor.email});
    await audit(actor,'ticket.reply',uid,reply.slice(0,80));
    return true;
  }

  throw new HttpsError('invalid-argument','Unknown admin action');
});
