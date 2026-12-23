// Statements that print "05 Jan" (no year): the year comes from the header's statement period, a day+month
// before the period's start belongs to the next year, and an unlisted bank is named from the page header
// even when a transaction mentions a listed bank.
// Builds a tiny synthetic PDF with pdf-lib; no network.   node tests/yearless-dates.test.js
const fs = require('fs'), path = require('path'), url = require('url'), vm = require('vm');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const ROOT = path.resolve(__dirname, '..');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/<script id="tf-core">([\s\S]*?)<\/script>/)[1]);
let failures = 0;
const check = (label, ok, extra) => { if (!ok) failures++; console.log(`${ok ? 'pass' : 'FAIL'} ${label}${extra ? '  [' + extra + ']' : ''}`); };

async function makePdf(periodText) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]), t = (s, x, y) => page.drawText(s, { x, y, size: 9, font });
  const r = (s, xr, y) => t(s, xr - font.widthOfTextAtSize(s, 9), y);
  t('Sasfin Bank Limited', 40, 790);
  t('Statement Period', 40, 735); t(': ' + periodText, 140, 735);
  t('Account Number', 40, 709); t(': 6200001234', 140, 709);
  t('Date', 40, 600); t('Description', 95, 600); r('Amount', 335, 600); r('Balance', 430, 600);
  t('Opening Balance', 95, 580); r('1,000.00 Cr', 430, 580);
  t('28 Dec', 40, 567); t('POS PURCHASE EXAMPLE STORE', 95, 567); r('100.00 Dr', 335, 567); r('900.00 Cr', 430, 567);
  t('03 Jan', 40, 554); t('EFT CREDIT CAPITEC REFUND', 95, 554); r('250.00 Cr', 335, 554); r('1,150.00 Cr', 430, 554);
  t('Closing Balance', 95, 530); r('1,150.00 Cr', 430, 530);
  return new Uint8Array(await doc.save());
}

(async () => {
  const pdfjsLib = await import(url.pathToFileURL(path.join(ROOT, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
  const run = async (period) => TF.processFile({ name: 'x.pdf', bytes: await makePdf(period) }, { pdfjsLib, docOptions: { disableFontFace: true, verbosity: 0 } });

  const r = await run('15 December 2025 to 14 January 2026');
  check('December to January statement: December row is 2025, January row is 2026',
    r.rows.map(x => x.iso).join() === '2025-12-28,2026-01-03', r.rows.map(x => x.iso).join());
  check('period spans the year end', r.period && r.period.from === '2025-12-28' && r.period.to === '2026-01-03');
  check('rows still reconcile', r.status === 'reconciled', r.status);
  check('the page header names the bank, not a listed bank mentioned in a description', r.bank === 'Sasfin Bank', r.bank);
  check('account number written after a colon is found (continuity key)', r.accountKey === '1234', r.accountKey);

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL YEARLESS-DATE CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(2); });
