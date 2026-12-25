// Credits include one unused trial when usedOneTimeTrial is false.
function valid(url) {
  try {
    const u = new URL(url);
    return typeof url === 'string' && url.length <= 2048 && /^https?:\/\//i.test(url)
      && !/[\s\\]/.test(url) && !!u.hostname && !u.username && !u.password;
  } catch { return false; }
}

function check(user, hash) {
  if (!user || user.banned) return 'Account unavailable';
  if (user.ledger?.[hash]) return 'You have already used this link';
  if (!(user.credits > 0)) return 'Insufficient credits';
}

// Pure transitions are safe to retry inside RTDB transactions.
function spend(user, entry) {
  if (check(user, entry.urlHash)) return;
  return {...user, credits:user.credits-1, usedOneTimeTrial:true,
    ledger:{...user.ledger, [entry.urlHash]:entry}};
}

function manage(user, action, amount) {
  if (!user || user.role !== 'user') return;
  let {credits,usedOneTimeTrial,banned} = user;
  switch(action) {
    case 'add':
    case 'deduct':
      if (!Number.isSafeInteger(amount) || amount < 1) return;
      credits += action === 'add' ? amount : -amount;
      if (!credits) usedOneTimeTrial = true;
      break;
    case 'reset': credits=0; usedOneTimeTrial=true; break;
    case 'lock': if (!usedOneTimeTrial) credits--; usedOneTimeTrial=true; break;
    case 'unlock': if (usedOneTimeTrial) credits++; usedOneTimeTrial=false; break;
    case 'ban': banned=true; break;
    case 'restore': banned=false; break;
    default: return;
  }
  if (credits < 0 || credits > 1000000) return;
  return {...user, credits, usedOneTimeTrial, banned};
}

function normalizeCode(code) {
  const value = String(code || '').trim().toUpperCase();
  return /^[A-Z0-9_-]{3,32}$/.test(value) ? value : null;
}

// maxUses: integer >= 1. expiresAt: 0 for never, or future epoch ms.
function redeemPromo(promo, uid, now) {
  if (!promo || promo.active === false) return;
  if (!Number.isSafeInteger(promo.credits) || promo.credits < 1) return;
  if (promo.expiresAt && promo.expiresAt < now) return;
  const used = promo.used || 0;
  if (promo.maxUses && used >= promo.maxUses) return;
  if (promo.redeemedBy?.[uid]) return;
  return {...promo, used:used + 1, redeemedBy:{...promo.redeemedBy, [uid]:now}};
}

// Refund a completed download: +1 credit and clear the duplicate-lock hash.
function refund(user, entry) {
  if (!user || !entry || entry.status === 'Refunded') return;
  const ledger = {...user.ledger};
  if (entry.urlHash) delete ledger[entry.urlHash];
  return {...user, credits:Math.min(1000000, (user.credits || 0) + 1), ledger};
}

const DEFAULT_SETTINGS = {
  announcement:'', announcementOn:false, maintenance:false,
  telegram:'', supportEmail:'', signupBonus:true, signupCredits:1,
  proCredits:10, proPriceText:'Ask for current pricing', customPriceText:'Let’s talk'
};

function cleanInt(value, fallback, min, max) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback;
}

function cleanText(value, fallback, max) {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, max);
}

function sanitizeSettings(input, current = DEFAULT_SETTINGS) {
  const base = {...DEFAULT_SETTINGS, ...current};
  const data = input || {};
  const email = cleanText(data.supportEmail, base.supportEmail, 160);
  const telegram = cleanText(data.telegram, base.telegram, 200);
  return {
    announcement: cleanText(data.announcement, base.announcement, 200),
    announcementOn: typeof data.announcementOn === 'boolean' ? data.announcementOn : base.announcementOn,
    maintenance: typeof data.maintenance === 'boolean' ? data.maintenance : base.maintenance,
    telegram: /^https:\/\/t\.me\//.test(telegram) ? telegram : (telegram === '' ? '' : base.telegram),
    supportEmail: !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : base.supportEmail,
    signupBonus: typeof data.signupBonus === 'boolean' ? data.signupBonus : base.signupBonus,
    signupCredits: cleanInt(data.signupCredits, base.signupCredits, 0, 50),
    proCredits: cleanInt(data.proCredits, base.proCredits, 1, 10000),
    proPriceText: cleanText(data.proPriceText, base.proPriceText, 80) || base.proPriceText,
    customPriceText: cleanText(data.customPriceText, base.customPriceText, 80) || base.customPriceText
  };
}

module.exports={valid,check,spend,manage,normalizeCode,redeemPromo,refund,sanitizeSettings,DEFAULT_SETTINGS};
