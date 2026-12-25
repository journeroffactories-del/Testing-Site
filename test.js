const test=require('node:test'), assert=require('node:assert/strict');
const {valid,spend,manage,check,normalizeCode,redeemPromo,refund,sanitizeSettings}=require('./policy');
const base={role:'user',credits:1,usedOneTimeTrial:false,banned:false};
const a={urlHash:'a'}, b={urlHash:'b'};
test('trial spent once, duplicate blocked on transaction retry',()=>{
  const u=spend(base,a);
  assert.equal(u.credits,0);
  assert.equal(u.usedOneTimeTrial,true);
  assert.equal(spend(u,b),undefined);
  const paid=manage(u,'add',2);
  assert.match(check(paid,'a'),/already/);
  assert.equal(spend(paid,a),undefined);
  assert.equal(spend(paid,b).credits,1);
});
test('lock only removes trial, unlock is idempotent',()=>{
  const u=manage(manage(base,'add',4),'lock');
  assert.equal(u.credits,4);
  assert.equal(manage(manage(u,'unlock'),'unlock').credits,5);
  assert.equal(manage(u,'reset').credits,0);
});
test('privileged accounts, ban and amount guards',()=>{
  assert.equal(manage({...base,role:'admin'},'reset'),undefined);
  assert.equal(spend(manage(base,'ban'),a),undefined);
  assert.equal(spend(manage(manage(base,'ban'),'restore'),a).credits,0);
  for(const n of [-1,0,2,3.5]) assert.equal(manage(base,'deduct',n),undefined);
});
test('url validation',()=>{
  for(const url of ['javascript:alert(1)','https://user:pass@a.co','http:','abc','https://x/a b']) assert.ok(!valid(url));
  assert.ok(valid('https://example.org/file?a=1'));
});
test('promo codes: normalize, single use per user, limits, expiry',()=>{
  assert.equal(normalizeCode(' mam10 '),'MAM10');
  assert.equal(normalizeCode('x'),null);
  assert.equal(normalizeCode('bad code!'),null);
  const promo={code:'MAM10',credits:5,maxUses:2,expiresAt:0,active:true,used:0,redeemedBy:{}};
  const once=redeemPromo(promo,'u1',1000);
  assert.equal(once.used,1);
  assert.equal(redeemPromo(once,'u1',1001),undefined);
  const twice=redeemPromo(once,'u2',1002);
  assert.equal(twice.used,2);
  assert.equal(redeemPromo(twice,'u3',1003),undefined);
  assert.equal(redeemPromo({...promo,expiresAt:500},'u4',1000),undefined);
  assert.equal(redeemPromo({...promo,active:false},'u4',1000),undefined);
});
test('refund restores one credit and clears url hash once',()=>{
  const u={...base,credits:0,ledger:{a:{urlHash:'a',timestamp:1}}};
  const r=refund(u,{urlHash:'a',status:'Completed'});
  assert.equal(r.credits,1);
  assert.equal(r.ledger.a,undefined);
  assert.equal(refund(r,{urlHash:'a',status:'Refunded'}),undefined);
});
test('settings sanitization rejects bad URLs and unsafe numbers',()=>{
  const s=sanitizeSettings({telegram:'javascript:alert(1)',supportEmail:'bad',signupCredits:999,proCredits:25,maintenance:true});
  assert.equal(s.telegram,'');
  assert.equal(s.supportEmail,'');
  assert.equal(s.signupCredits,1);
  assert.equal(s.proCredits,25);
  assert.equal(s.maintenance,true);
});
