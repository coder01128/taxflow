// Generates the SYNTHETIC demo statements in samples/demo/ (made-up people, banks, merchants and amounts).
//
//   node tools/make-demo-statements.js [outdir]        default: samples/demo
//   node tools/make-demo-statements.js --embed         also rewrite the DEMO_STATEMENTS block in index.html
//
// Three fictional banks, six months each (Jan-Jun 2026), one account per bank. Every layout is modelled on
// a real South African bank statement style so the extractor meets different column sets, date formats and
// number formats:
//   Fynbos Bank   Fees + Amount columns, signed amounts, dd/mm/yy, two dates, space thousands, wrapped lines
//   Lowveld Bank  Debits / Credits columns, dd/mm/yyyy, comma thousands, summary page, "*" bank-fee marker
//   Highveld Bank single Amount column printed with Cr / Dr, "05 Jan" dates (year only in the header)
// Seeded, so the output is the same on every run. No real statement data is read or needed.
const fs = require('fs'), path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const ARGS = process.argv.slice(2), EMBED = ARGS.includes('--embed');
const OUT = path.resolve(ARGS.find(a => !a.startsWith('--')) || path.join(__dirname, '..', 'samples', 'demo'));
const YEAR = 2026, MONTHS = 6;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const daysIn = m => new Date(YEAR, m + 1, 0).getDate();
const p2 = n => String(n).padStart(2, '0');

/* ---------- seeded random ---------- */
function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const cents = (r, lo, hi) => Math.round((lo + (hi - lo) * r()) * 100);
const digits = (r, n) => Array.from({ length: n }, () => Math.floor(r() * 10)).join('');

/* ---------- number formats (cents -> text) ---------- */
const group = (n, sep) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
const money = (c, sep) => { const a = Math.abs(c); return group(Math.floor(a / 100), sep) + '.' + p2(a % 100); };
const NB = '\u00a0';

/* ---------- the story: a made-up customer, three accounts ---------- */
const PLACES = ['JOHANNESBURG ZA', 'SANDTON ZA', 'RANDBURG ZA', 'CENTURION ZA', 'CAPE TOWN ZA', 'PRETORIA ZA', 'MIDRAND ZA'];
const GROCER = ['CHECKERS SANDTON', 'WOOLWORTHS FOOD ROSEBANK', 'PICK N PAY RANDBURG', 'SPAR MELVILLE', 'SHOPRITE MIDRAND', 'CHECKERS HYPER CENTURION'];
const FUEL = ['ENGEN 1 STOP SANDTON', 'SHELL ULTRA CITY RIVONIA', 'BP EXPRESS RANDBURG', 'ASTRON ENERGY MIDRAND', 'SASOL ROSEBANK'];
const EATS = ['NANDOS SANDTON', 'STEERS MELROSE', 'WIMPY RANDBURG', 'OCEAN BASKET ROSEBANK', 'THE COPPER KETTLE', 'BLUE CRANE CAFE', 'PROTEA BAKEHOUSE', 'MAPLE STREET COFFEE'];
const SHOPS = ['CLICKS RANDBURG', 'DISCHEM PHARMACY', 'TAKEALOT.COM', 'MR PRICE CLOTHING', 'KAROO BUTCHERY', 'BUILDERS EXPRESS', 'EDGARS SANDTON', 'IRONWOOD GARDEN CENTRE', 'PAPER TREE STATIONERS'];
const RIDES = ['UBER *TRIP HELP.UBER.COM', 'BOLT.EU/O/'];
const PEOPLE = ['J MOKOENA', 'A VAN WYK', 'P NAIDOO', 'S DLAMINI'];

/* A transaction: d = day, kind, party, amt = signed cents (+ in, - out), fee = cents charged on that row. */
function buildAccount(acct) {
  const months = [];
  let bal = acct.opening;
  for (let m = 0; m < MONTHS; m++) {
    const r = rng(acct.seed * 100 + m);
    const dim = daysIn(m);
    const tx = acct.month(m, r, dim);
    tx.sort((a, b) => a.d - b.d);
    const rows = [], open = bal;
    for (const t of tx) {
      // never let the running balance dip below the floor: drop discretionary spends instead
      if (t.optional && bal + t.amt - (t.fee || 0) < acct.floor) continue;
      bal += t.amt - (t.fee || 0);
      rows.push(Object.assign({}, t, { fee: t.fee || 0, bal }));
    }
    months.push({ m, open, rows, close: bal });
  }
  return months;
}

const card = (d, party, lo, hi, r, extra) => Object.assign({ d, kind: 'pos', party, amt: -cents(r, lo, hi), optional: true, place: pick(r, PLACES), ref: digits(r, 6) }, extra);

function monthFynbos(m, r, dim) {   // everyday account: salary in, card spend out
  const t = [];
  t.push({ d: 25, kind: 'eft_in', party: 'SALARY NORTHWIND DEMO PTY LTD', amt: cents(r, 42350, 42350) + (m === 3 ? 150000 : 0), ref: 'Salary' });
  t.push({ d: 26, kind: 'eft_out', party: 'LOWVELD BANK 5100', amt: -1850000, fee: 250, ref: 'Household' });
  t.push({ d: 1, kind: 'do', party: 'OUTSURANCE PREMIUM', amt: -cents(r, 1180, 1180), ref: '' });
  t.push({ d: 2, kind: 'do', party: 'VODACOM CONTRACT', amt: -69900, ref: '' });
  t.push({ d: 3, kind: 'do', party: 'IRONWORKS GYM MEMBERSHIP', amt: -54900, ref: '' });
  t.push({ d: 4, kind: 'pos', party: 'NETFLIX.COM', amt: -19900, place: 'LOS GATOS NL', ref: digits(r, 6) });
  t.push({ d: 4, kind: 'pos', party: 'SPOTIFY P1A2B3C4', amt: -5999, place: 'STOCKHOLM SE', ref: digits(r, 6) });
  for (let i = 0; i < 6; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, GROCER), 180, 1450, r));
  for (let i = 0; i < 3; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, FUEL), 650, 1100, r));
  for (let i = 0; i < 6; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, EATS), 85, 640, r));
  for (let i = 0; i < 4; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, SHOPS), 120, 1650, r));
  for (let i = 0; i < 3; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, RIDES), 55, 310, r));
  for (let i = 0; i < 2; i++) t.push({ d: 3 + Math.floor(r() * (dim - 5)), kind: 'atm', party: 'ATM CASH WITHDRAWAL', amt: -50000 * (1 + Math.floor(r() * 3)), fee: 1100, optional: true, place: pick(r, PLACES), ref: digits(r, 6) });
  if (r() < 0.8) t.push({ d: 8 + Math.floor(r() * 14), kind: 'eft_in', party: 'PAYMENT RECEIVED ' + pick(r, PEOPLE), amt: cents(r, 250, 1800), ref: 'Dinner' });
  t.push({ d: dim, kind: 'fee', party: 'Monthly Service Fee', amt: 0, fee: 1000 });
  t.push({ d: dim, kind: 'fee', party: 'SMS Notification Fee', amt: 0, fee: 480 });
  return t;
}

function monthLowveld(m, r, dim) {   // current account: bond, medical aid, utilities, freelance income
  const t = [];
  t.push({ d: 1, kind: 'do', party: 'BLUEGUM PROPERTIES RENT', amt: -1450000, ref: '' });
  t.push({ d: 3, kind: 'do', party: 'DISCOVERY HEALTH MEDICAL SCHEME', amt: -389000, ref: '' });
  t.push({ d: 5, kind: 'do', party: 'OLD MUTUAL LIFE POLICY', amt: -64500, ref: '' });
  t.push({ d: 6, kind: 'do', party: 'DSTV SUBSCRIPTION', amt: -89900, ref: '' });
  t.push({ d: 7, kind: 'eft_out', party: 'CITY POWER PREPAID', amt: -cents(r, 900, 1750), optional: true, ref: 'Electricity' });
  t.push({ d: 9, kind: 'do', party: 'TELKOM FIBRE', amt: -89900, ref: '' });
  t.push({ d: 26, kind: 'eft_in', party: 'FYNBOS BANK 4101', amt: 1850000, ref: 'Household' });
  t.push({ d: 10 + Math.floor(r() * 6), kind: 'eft_in', party: 'LIGHTHOUSE DESIGN STUDIO', amt: cents(r, 8000, 14500), ref: 'INV ' + (1030 + m * 2) });
  t.push({ d: 18 + Math.floor(r() * 8), kind: 'eft_in', party: 'GREENFIELD LOGISTICS', amt: cents(r, 6000, 11000), ref: 'INV ' + (1031 + m * 2) });
  for (let i = 0; i < 6; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, GROCER), 220, 1700, r));
  for (let i = 0; i < 3; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, EATS), 90, 560, r));
  for (let i = 0; i < 2; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, FUEL), 700, 1200, r));
  for (let i = 0; i < 3; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, SHOPS), 150, 1900, r));
  t.push({ d: 12 + Math.floor(r() * 8), kind: 'eft_out', party: 'SUNBIRD HOME REPAIRS', amt: -cents(r, 900, 3200), optional: true, ref: 'Repairs' });
  t.push({ d: dim, kind: 'fee', party: 'MONTHLY MANAGEMENT FEE', amt: -6900, star: true });
  t.push({ d: dim, kind: 'fee', party: 'ELECTRONIC TRANSACTION FEES', amt: -(800 + 150 * Math.floor(r() * 6)), star: true });
  return t;
}

function monthHighveld(m, r, dim) {   // side-business cheque account: client income, software, provisional tax
  const t = [];
  const clients = ['ORCHARD ANALYTICS', 'DELTA FREIGHT SOLUTIONS', 'MERIDIAN LEARNING', 'COASTLINE RETAIL'];
  for (let i = 0; i < 2 + (r() < 0.5 ? 1 : 0); i++) t.push({ d: 2 + Math.floor(r() * (dim - 4)), kind: 'eft_in', party: pick(r, clients), amt: cents(r, 3500, 9500), ref: 'INV ' + (2100 + m * 3 + i) });
  t.push({ d: 4, kind: 'do', party: 'MICROSOFT 365 BUSINESS', amt: -cents(r, 1480, 1480), ref: '' });
  t.push({ d: 6, kind: 'pos', party: 'ADOBE CREATIVE CLOUD', amt: -cents(r, 1190, 1190), place: 'DUBLIN IE', ref: '' });
  t.push({ d: 9, kind: 'pos', party: 'VERCEL INC', amt: -cents(r, 360, 360), place: 'SAN FRANCISCO US', ref: '' });
  t.push({ d: 10, kind: 'pos', party: 'GITHUB COPILOT', amt: -cents(r, 180, 180), place: 'SAN FRANCISCO US', ref: '' });
  t.push({ d: 14, kind: 'do', party: 'KAROO BOOKKEEPING SERVICES', amt: -245000, ref: '' });
  t.push({ d: 15, kind: 'do', party: 'MTN BUSINESS DATA', amt: -cents(r, 799, 799), ref: '' });
  if (m === 1) t.push({ d: 27, kind: 'eft_out', party: 'SARS EFILING PROVISIONAL TAX', amt: -2150000, ref: 'PT 2026' });
  for (let i = 0; i < 2; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, FUEL), 650, 1100, r));
  for (let i = 0; i < 3; i++) t.push(card(1 + Math.floor(r() * dim), pick(r, EATS), 90, 520, r));
  t.push(card(1 + Math.floor(r() * dim), pick(r, RIDES), 70, 280, r));
  t.push({ d: 20, kind: 'eft_out', party: 'TRANSFER TO SAVINGS 7788', amt: -500000, ref: 'Tax reserve' });
  t.push({ d: dim, kind: 'fee', party: 'MONTHLY ACCOUNT FEE', amt: -9900 });
  t.push({ d: dim, kind: 'fee', party: 'ELECTRONIC PAYMENT FEE', amt: -(450 + 150 * Math.floor(r() * 4)) });
  t.push({ d: dim, kind: 'int', party: 'CREDIT INTEREST', amt: cents(r, 18, 46) });
  return t;
}

const ACCOUNTS = [
  { id: 'fynbos', bank: 'Fynbos Bank Limited', short: 'Fynbos', title: 'Everyday Account', number: '1000004101', seed: 11, opening: 842035, floor: 150000, month: monthFynbos, style: 'A' },
  { id: 'lowveld', bank: 'Lowveld Bank Limited', short: 'Lowveld', title: 'Current account', number: '2000005100', seed: 22, opening: 3200000, floor: 250000, month: monthLowveld, style: 'B' },
  { id: 'highveld', bank: 'Highveld Bank Limited', short: 'Highveld', title: 'Gold Business Cheque Account', number: '6200006303', seed: 33, opening: 3211875, floor: 400000, month: monthHighveld, style: 'C' },
];

/* ---------- drawing helpers ---------- */
const INK = rgb(0.12, 0.12, 0.14), GREY = rgb(0.4, 0.4, 0.43);
function pen(page, font, bold) {
  return {
    L: (s, x, y, sz = 9, f = font, col = INK) => page.drawText(s, { x, y, size: sz, font: f, color: col }),
    R: (s, xr, y, sz = 9, f = font, col = INK) => page.drawText(s, { x: xr - f.widthOfTextAtSize(s, sz), y, size: sz, font: f, color: col }),
    rule: (x0, x1, y, w = 0.5) => page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness: w, color: GREY }),
    box: (x, y, w, h, c) => page.drawRectangle({ x, y, width: w, height: h, color: c }),
    bold, font,
  };
}
const FOOT = 'SYNTHETIC SAMPLE - fictional bank and customer, made-up data. Not a real statement.';
async function newDoc(title) {
  const doc = await PDFDocument.create();
  doc.setTitle(title); doc.setAuthor('TaxFlow demo generator'); doc.setProducer('TaxFlow demo generator (synthetic)'); doc.setCreator('tools/make-demo-statements.js');
  const STAMP = new Date('2026-07-01T00:00:00Z'); doc.setCreationDate(STAMP); doc.setModificationDate(STAMP);   // same bytes on every run
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, font, bold };
}
function footer(P, xMid, y = 22) { const w = P.font.widthOfTextAtSize(FOOT, 6.5); P.L(FOOT, xMid - w / 2, y, 6.5, P.font, GREY); }
function paginate(items, capFirst, capOther) {   // items: [{h}]; returns arrays of items per page
  const pages = [[]]; let used = 0, cap = capFirst;
  for (const it of items) {
    if (used + it.h > cap && pages[pages.length - 1].length) { pages.push([]); used = 0; cap = capOther; }
    pages[pages.length - 1].push(it); used += it.h;
  }
  return pages;
}

/* ---------- Style A: Fynbos (fees + amount, signed, dd/mm/yy, wrapped descriptions) ---------- */
const A_TYPE = { pos: 'POS Local Purchase', atm: 'Cash Withdrawal', eft_in: 'EFT Credit', eft_out: 'Immediate Payment', do: 'Debit Order', int: 'Interest', fee: '' };
async function renderA(acct, mo, stmtNo) {
  const { doc, font, bold } = await newDoc(`SYNTHETIC SAMPLE - ${acct.short} statement ${YEAR}-${p2(mo.m + 1)}`);
  const sgn = (c, plus) => (c < 0 ? '-' : plus ? '+' : '') + money(c, NB).replace(/,/g, NB);
  const dd = d => `${p2(d)}/${p2(mo.m + 1)}/${String(YEAR).slice(2)}`;
  const items = mo.rows.map(t => {
    const lines = [];
    const first = t.kind === 'fee' ? '' : t.party;
    if (t.kind === 'pos' || t.kind === 'atm') { lines.push(first); lines.push(`${t.place}`); lines.push(`Card ref ${t.ref}`); }
    else if (t.kind === 'eft_out' || t.kind === 'eft_in') { lines.push(first); if (t.ref) lines.push(`Ref: ${t.ref}`); }
    else if (t.kind === 'do') lines.push(first);
    else lines.push('');
    return { t, lines, h: Math.max(1, lines.length) * 12 };
  });
  const feeTotal = mo.rows.reduce((s, t) => s + t.fee, 0), vat = Math.round(feeTotal * 15 / 115);
  const tail = [{ tail: 'fee', h: 12 }, { tail: 'vat', h: 12 }, { tail: 'close', h: 24 }];
  const pages = paginate(items.concat(tail), 515 - 120, 640 - 120);
  const total = pages.length;
  pages.forEach((its, pi) => {
    const page = doc.addPage([595.28, 841.89]), P = pen(page, font, bold);
    P.L(acct.bank, 37, pi ? 833 : 815, 9, bold);
    P.L('Date', pi ? 280 : 332, 749, 9); P.L(`${p2(daysIn(mo.m))}/${p2(mo.m + 1)}/${YEAR}`, pi ? 395 : 426, 749);
    P.L('Account No.', pi ? 280 : 332, 724 - (pi ? 0 : 26), 9); P.L(acct.number, pi ? 395 : 426, 724 - (pi ? 0 : 26));
    P.L('Statement No.', pi ? 280 : 332, pi ? 698 : 569); P.L(String(stmtNo), pi ? 395 : 426, pi ? 698 : 569);
    P.L(`Page: ${pi + 1}`, 524, pi ? 698 : 569);
    let y;
    if (pi === 0) {
      P.L('Account Statement', 52, 702, 12, bold);
      P.L(acct.title, 52, 672, 12);
      ['MR A SAMPLE', '14 EXAMPLE ROAD', 'ILLOVO', '2196'].forEach((s, i) => P.L(s, 52, 658 - i * 12, 11));
      P.L('Account Type', 332, 672, 9); P.L(acct.title, 426, 672);
      P.L(`Statement period ${p2(1)}/${p2(mo.m + 1)}/${YEAR} to ${p2(daysIn(mo.m))}/${p2(mo.m + 1)}/${YEAR}`, 332, 622, 9);
      y = 538;
    } else y = 662;
    // column headings, repeated on every page
    P.L('Trans.', 47, y, 9); P.L('Post.', 86, y, 9); P.L('Description', 142, y, 9); P.L('Reference', 265, y, 9);
    P.L('Fees', 372, y, 9); P.L('Amount', 426, y, 9); P.L('Balance', 503, y, 9);
    P.L('Date', 47, y - 10, 9); P.L('Date', 86, y - 10, 9);
    y -= 23;
    if (pi === 0) { P.L('Balance brought forward', 116, y, 9); P.R(sgn(mo.open), 557, y); y -= 12; }
    for (const it of its) {
      if (it.t) {
        const t = it.t;
        P.L(dd(t.d), 38, y); P.L(dd(t.d) + (A_TYPE[t.kind] ? ' ' + A_TYPE[t.kind] : ' ' + t.party), 77, y);
        if (t.kind !== 'fee') it.lines.forEach((s, i) => { if (s) P.L(s, 216, y - i * 12); });
        if (t.fee) P.R(sgn(-t.fee), 404, y);
        if (t.amt) P.R(sgn(t.amt, true), 474, y);
        P.R(sgn(t.bal), 557, y);
      } else if (it.tail === 'fee') { P.L('Fee Total:', 212, y); P.R(sgn(-feeTotal), 403, y); }
      else if (it.tail === 'vat') { P.L('VAT @ 15.00% VAT Total:', 212, y); P.R(sgn(-vat), 403, y); }
      else if (it.tail === 'close') { y -= 6; P.L('Closing Balance', 116, y, 9, bold); P.R(sgn(mo.close), 557, y, 9, bold); }
      y -= it.h;
    }
    if (pi === total - 1) P.L('All fees include VAT. Fees are shown in the Fees column.', 212, 130, 7, font, GREY);
    P.L(`Fynbos Bank is a fictional authorised financial services provider. Page ${pi + 1} of ${total}`, 227, 59, 7, font, GREY);
    footer(P, 297, 36);
  });
  return { bytes: await doc.save(), feeTotal };
}

/* ---------- Style B: Lowveld (debits / credits columns, summary page, "*" fee marker) ---------- */
const B_TYPE = { pos: 'POS PURCHASE', atm: 'ATM CASH WITHDRAWAL', eft_in: 'INWARD EFT CREDIT', eft_out: 'OUTWARD EFT', do: 'DEBIT ORDER', int: 'CREDIT INTEREST' };
async function renderB(acct, mo, stmtNo) {
  const { doc, font, bold } = await newDoc(`SYNTHETIC SAMPLE - ${acct.short} statement ${YEAR}-${p2(mo.m + 1)}`);
  const c = n => money(n, ',');
  const dd = d => `${p2(d)}/${p2(mo.m + 1)}/${YEAR}`;
  const credits = mo.rows.filter(t => t.amt > 0).reduce((s, t) => s + t.amt, 0);
  const debits = -mo.rows.filter(t => t.amt < 0).reduce((s, t) => s + t.amt, 0);
  const starFees = -mo.rows.filter(t => t.star).reduce((s, t) => s + t.amt, 0);
  const mgmt = -mo.rows.filter(t => t.star && /MANAGEMENT/.test(t.party)).reduce((s, t) => s + t.amt, 0);
  const items = mo.rows.map((t, i) => ({ t, h: 13, chq: (t.kind === 'pos' || t.kind === 'do') && (i * 7 + mo.m) % 5 < 2 ? digits(rng(i * 13 + mo.m), 6) : '' }));
  const pages = paginate(items, 602 - 40 - 120, 700 - 40 - 120);   // table starts on page 2
  const total = pages.length + 1;
  // page 1: summary
  {
    const page = doc.addPage([595, 842]), P = pen(page, font, bold);
    P.L(acct.bank, 55, 735, 12, bold); P.L('MR A SAMPLE', 55, 710, 9); P.L('14 EXAMPLE ROAD', 55, 698, 9); P.L('ILLOVO', 55, 686, 9); P.L('2196', 55, 673, 9);
    P.L('Account summary', 34, 517, 14, bold);
    P.L('Account type', 34, 493, 10); P.L('Account number', 304, 493, 10);
    P.L(acct.title, 34, 474, 12); P.L(acct.number, 304, 474, 12);
    P.L('Statement date:', 34, 454, 9); P.L(`${p2(daysIn(mo.m))}/${p2(mo.m + 1)}/${YEAR}`, 239, 454, 9);
    P.L('Statement period:', 34, 441, 9); P.L(`${p2(1)}/${p2(mo.m + 1)}/${YEAR} - ${p2(daysIn(mo.m))}/${p2(mo.m + 1)}/${YEAR}`, 183, 441, 9);
    P.L('Statement number:', 34, 430, 9); P.L(String(stmtNo), 252, 430, 9);
    P.L(`Page 1 of ${total}`, 520, 454, 9);
    P.L('Bank charges summary', 34, 406, 12, bold); P.L('Balance summary', 303, 406, 12, bold);
    const left = [['Account fees', mgmt], ['Transaction service fees', starFees - mgmt]];
    left.forEach(([l, v], i) => { P.L(l, 34, 389 - i * 15, 8); P.R('R' + c(v), 295, 389 - i * 15, 8); });
    P.L('Bank charge(s) (total)', 34, 389 - 2 * 15, 8, bold); P.R('R' + c(starFees), 295, 389 - 2 * 15, 8, bold);
    const right = [['Opening balance', mo.open], ['Funds received/Credits', credits], ['Funds used/Debits', debits], ['Closing balance', mo.close]];
    right.forEach(([l, v], i) => { P.L(l, 303, 389 - i * 15, 8); P.R('R' + c(v), 565, 389 - i * 15, 8); });
    P.rule(28, 570, 252);
    P.L('Total funds received/credits', 31, 238, 9); P.R('R' + c(credits), 275, 238, 9);
    P.L('Total funds used/debits', 311, 238, 9); P.R('R' + c(debits), 555, 238, 9);
    P.L('Fees marked * are bank charges and are included in debits.', 34, 215, 8, font, GREY);
    P.L(`Page 1 of ${total}`, 532, 39, 7); footer(P, 297, 22);
  }
  pages.forEach((its, pi) => {
    const page = doc.addPage([595, 842]), P = pen(page, font, bold);
    P.L(`Statement ${YEAR}-${p2(mo.m + 1)}`, 37, 770, 9, bold);
    let y = 716;
    P.L('Cheque no', 37, y, 9); P.L('Date', 96, y, 9); P.L('Description', 142, y, 9);
    P.L('Fees (R)', 298, y, 9); P.L('Debits (R)', 371, y, 9); P.L('Credits (R)', 440, y, 9); P.L('Balance (R)', 514, y, 9);
    P.rule(37, 565, y - 5); y -= 18;
    if (pi === 0) { P.L(dd(1), 96, y, 8); P.L('Opening balance', 142, y, 8); P.R(c(mo.open), 564, y, 8); y -= 13; }
    for (const it of its) {
      const t = it.t;
      if (it.chq) P.L(it.chq, 37, y, 8);
      P.L(dd(t.d), 96, y, 8);
      let desc = t.kind === 'fee' ? t.party : `${B_TYPE[t.kind]} ${t.party}`;
      while (font.widthOfTextAtSize(desc, 8) > 138) desc = desc.slice(0, -1).trimEnd();   // the column ends before the Fees column
      P.L(desc, 142, y, 8);
      if (t.amt < 0) P.R(c(t.amt) + (t.star ? '*' : ''), 414, y, 8);
      else if (t.amt > 0) P.R(c(t.amt), 487, y, 8);
      P.R(c(t.bal), 564, y, 8);
      y -= it.h;
    }
    P.L(`Page ${pi + 2} of ${total}`, 532, 39, 7);
    P.L('Lowveld Bank is a fictional authorised financial services provider.', 235, 60, 6, font, GREY);
    footer(P, 297, 22);
  });
  return { bytes: await doc.save(), feeTotal: starFees };
}

/* ---------- Style C: Highveld (single Amount column with Cr/Dr, "05 Jan" dates) ---------- */
const C_TYPE = { pos: 'POS PURCHASE', atm: 'ATM WITHDRAWAL', eft_in: 'EFT CREDIT', eft_out: 'ONLINE PAYMENT TO', do: 'DEBIT ORDER', int: '', fee: '' };
async function renderC(acct, mo, stmtNo) {
  const { doc, font, bold } = await newDoc(`SYNTHETIC SAMPLE - ${acct.short} statement ${YEAR}-${p2(mo.m + 1)}`);
  const c = n => money(n, ',');
  const cr = n => c(n) + ' ' + (n < 0 ? 'Dr' : 'Cr');
  const dd = d => `${p2(d)} ${MON[mo.m]}`;
  const credits = mo.rows.filter(t => t.amt > 0).reduce((s, t) => s + t.amt, 0);
  const debits = -mo.rows.filter(t => t.amt < 0).reduce((s, t) => s + t.amt, 0);
  const items = mo.rows.map(t => ({ t, h: 13 })).concat([{ tail: 'total', h: 30 }]);
  const pages = paginate(items, 560 - 120, 740 - 120);
  const total = pages.length;
  pages.forEach((its, pi) => {
    const page = doc.addPage([595, 842]), P = pen(page, font, bold);
    let y;
    if (pi === 0) {
      P.L(acct.bank, 40, 790, 15, bold); P.L(acct.title, 40, 770, 10);
      P.L('Statement Period', 40, 735, 9); P.L(`: ${p2(1)} ${MONTH_FULL[mo.m]} ${YEAR} to ${p2(daysIn(mo.m))} ${MONTH_FULL[mo.m]} ${YEAR}`, 140, 735, 9);
      P.L('Statement Number', 40, 722, 9); P.L(`: ${stmtNo}`, 140, 722, 9);
      P.L('Account Number', 40, 709, 9); P.L(`: ${acct.number}`, 140, 709, 9);
      P.L('MR A SAMPLE', 40, 680, 9); P.L('14 EXAMPLE ROAD, ILLOVO', 40, 668, 9); P.L('2196', 40, 656, 9);
      P.L(`Page ${pi + 1} of ${total}`, 500, 735, 9);
      y = 600;
    } else { P.L(`Page ${pi + 1} of ${total}`, 500, 790, 9); y = 760; }
    P.box(36, y - 6, 523, 18, rgb(0.9, 0.93, 0.97));
    P.L('Date', 40, y, 8.5, bold); P.L('Description', 95, y, 8.5, bold); P.R('Amount', 335, y, 8.5, bold); P.R('Balance', 430, y, 8.5, bold); P.R('Accrued Bank Charges', 556, y, 8.5, bold);
    y -= 20;
    if (pi === 0) { P.L('Opening Balance', 95, y, 8.5, bold); P.R(cr(mo.open), 430, y, 8.5, bold); y -= 13; }
    for (const it of its) {
      if (it.t) {
        const t = it.t;
        P.L(dd(t.d), 40, y, 8.5);
        const type = C_TYPE[t.kind];
        let desc = (type ? type + ' ' : '') + t.party + (t.kind === 'eft_in' && t.ref ? ' ' + t.ref : '');
        while (font.widthOfTextAtSize(desc, 8.5) > 165) desc = desc.slice(0, -1).trimEnd();   // stop before the Amount column
        P.L(desc, 95, y, 8.5);
        P.R(cr(t.amt), 335, y, 8.5); P.R(cr(t.bal), 430, y, 8.5);
      } else {
        P.rule(36, 559, y + 10);
        P.L('Total Credits', 95, y - 2, 8.5, bold); P.R(c(credits) + ' Cr', 335, y - 2, 8.5, bold);
        P.L('Total Debits', 95, y - 14, 8.5, bold); P.R(c(debits) + ' Dr', 335, y - 14, 8.5, bold);
        P.L('Closing Balance', 95, y - 26, 8.5, bold); P.R(cr(mo.close), 430, y - 26, 8.5, bold);
      }
      y -= it.h;
    }
    P.L('Highveld Bank is a fictional authorised financial services provider.', 40, 60, 6.5, font, GREY);
    footer(P, 297, 36);
  });
  return { bytes: await doc.save(), feeTotal: 0 };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const manifest = [];
  for (const acct of ACCOUNTS) {
    const months = buildAccount(acct);
    for (const mo of months) {
      const render = acct.style === 'A' ? renderA : acct.style === 'B' ? renderB : renderC;
      const { bytes } = await render(acct, mo, 100 + mo.m);
      const name = `${acct.id}-${YEAR}-${p2(mo.m + 1)}.pdf`;
      fs.writeFileSync(path.join(OUT, name), bytes);
      manifest.push({ name, bank: acct.short, month: `${YEAR}-${p2(mo.m + 1)}`, rows: mo.rows.length, open: mo.open / 100, close: mo.close / 100, bytes: bytes.length,
        minBal: Math.min(...mo.rows.map(t => t.bal)) / 100 });
    }
  }
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
  if (EMBED) {
    // index.html carries the PDFs as base64 so the demo works when it is opened from disk (file://)
    const file = path.join(__dirname, '..', 'index.html');
    const html = fs.readFileSync(file, 'utf8');
    const BEGIN = '/* DEMO-STATEMENTS:BEGIN', END = '/* DEMO-STATEMENTS:END */';
    const a = html.indexOf(BEGIN), b = html.indexOf(END);
    if (a < 0 || b < a) throw new Error('DEMO-STATEMENTS markers not found in index.html');
    const lines = manifest.map(m => `  ['${m.name}', '${fs.readFileSync(path.join(OUT, m.name)).toString('base64')}'],`);
    const block = BEGIN + ' (generated by tools/make-demo-statements.js --embed; synthetic, made-up data) */\n' +
      'const DEMO_STATEMENTS = [\n' + lines.join('\n') + '\n];\n' + END;
    fs.writeFileSync(file, html.slice(0, a) + block + html.slice(b + END.length));
    console.log(`embedded ${manifest.length} statements in index.html`);
  }
  const tot = manifest.reduce((s, m) => s + m.bytes, 0), rows = manifest.reduce((s, m) => s + m.rows, 0);
  console.log(`${manifest.length} statements, ${rows} rows, ${(tot / 1024).toFixed(0)} KB -> ${OUT}`);
  manifest.forEach(m => console.log(`${m.name.padEnd(24)} rows ${String(m.rows).padStart(3)}  ${String(m.bytes).padStart(6)} B  open ${m.open.toFixed(2).padStart(10)}  close ${m.close.toFixed(2).padStart(10)}  min ${m.minBal.toFixed(2).padStart(10)}`));
})();
