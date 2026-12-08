// Browser flows for FuzzyMerge in headless Chromium with google.script.run wired to the real server
// code: choose sheets and columns, an algorithm and a threshold, try two values, find matches, review
// and override them, create the results sheet, merge, and undo. The generic ui.test.mjs only clicks
// through the sample data.
//
// Requires Playwright with Chromium: npx playwright install chromium
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';
import { loadPlaywright } from '../tools/ui-harness.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pw = loadPlaywright();
const UNDO_SHEET = '__FuzzyMerge_Undo';
const EVIL = '<img src=x onerror="window.__pwned=1"> Ltd';

const SHEETS = () => ({
  Orders: [['Client', 'Amount'], ['Jon Smith', 10], ['Smith, John', 20], ['José Álvarez', 30], [EVIL, 40], ['Zzz', 50]],
  Customers: [['Name', 'City'], ['John Smith', 'Rome'], ['Joan Smith', 'Oslo'], ['Jose Alvarez', 'Lima'], [EVIL + ' ', 'Graz']],
});

function runtime(sheets = SHEETS()) {
  return createAddonRuntime(SRC, { timeZone: 'Asia/Tokyo', spreadsheet: { name: 'Flows', sheets } });
}

async function openUi(browser, rt, ui, { viewport = { width: 300, height: 1600 }, beforeCall = null } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  const host = [];
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  page.on('console', m => m.type() === 'error' && errors.push(`console.error: ${m.text()}`));
  page.on('dialog', d => {
    errors.push(`unexpected browser dialog: ${d.message()}`);
    d.dismiss();
  });
  let inflight = 0;
  await page.exposeBinding('__gasCall', async (_source, name, argsJson) => {
    inflight++;
    try {
      if (beforeCall) await beforeCall(name);
      const value = rt.callFromClient(name, ...JSON.parse(argsJson));
      for (const p of rt.state.clientProblems.splice(0)) errors.push(`unsendable: ${p.problems.join('; ')}`);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      if (/TypeError|ReferenceError|is not a function|is not defined/.test(`${e.name} ${e.message}`)) errors.push(`server bug: ${name}: ${e.message}`);
      return JSON.stringify({ ok: false, error: e.message });
    } finally {
      inflight--;
    }
  });
  await page.exposeBinding('__gasHost', async (_source, action) => {
    host.push(action);
  });
  const names = JSON.stringify(rt.functionNames().filter(n => !n.endsWith('_')));
  const bridge = `<script>(function () {
    function runner(onOk, onFail) {
      var r = { withSuccessHandler: function (f) { return runner(f, onFail); }, withFailureHandler: function (f) { return runner(onOk, f); } };
      ${names}.forEach(function (n) {
        r[n] = function () {
          window.__gasCall(n, JSON.stringify([].slice.call(arguments))).then(function (raw) {
            var res = JSON.parse(raw);
            setTimeout(function () { if (res.ok) { if (onOk) onOk(res.value); } else if (onFail) { onFail(new Error(res.error)); } }, 0);
          });
        };
      });
      return r;
    }
    window.google = { script: { run: runner(null, null), host: { close: function () { window.__gasHost('close'); } } } };
  })();</script>`;
  await page.setContent(ui.html.replace(/<head[^>]*>/i, m => m + bridge), { waitUntil: 'load' });
  const settle = async () => {
    await page.waitForTimeout(150);
    for (let i = 0; i < 200 && inflight > 0; i++) await page.waitForTimeout(50);
    await page.waitForTimeout(250);
  };
  await settle();
  return { page, errors, host, settle };
}

const userSheets = rt => rt.sheetNames().filter(name => name !== UNDO_SHEET);

async function choose(page, settle, sourceColumn = 'Client', targetColumn = 'Name') {
  await page.selectOption('#sourceSheet', 'Orders');
  await settle();
  await page.selectOption('#sourceColumn', { label: sourceColumn });
  await page.selectOption('#targetSheet', 'Customers');
  await settle();
  await page.selectOption('#targetColumn', { label: targetColumn });
}

test('the whole workflow: algorithm, comparison box, matches, overrides, results, merge and undo', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = runtime();
  rt.call('openSidebar');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors, settle } = await openUi(browser, rt, rt.lastUi());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 300), true, 'no horizontal scrolling at 300 px');
    assert.deepEqual(await page.$$eval('#sourceSheet option', options => options.map(option => option.textContent)), ['Select source sheet...', 'Orders', 'Customers'], 'the hidden undo sheet is not offered');
    assert.deepEqual(await page.$$eval('#fmAlgorithm option', options => options.map(option => option.value)), ['levenshtein', 'jaroWinkler', 'tokenSet', 'tokenSort']);
    assert.match(await page.textContent('#fmAlgorithmNote'), /Best for: SKUs, reference codes/);
    await page.selectOption('#fmAlgorithm', 'tokenSort');
    assert.match(await page.textContent('#fmAlgorithmNote'), /Reordered words/);

    // Nothing chosen yet
    await page.click('button:has-text("Find Matches")');
    assert.match(await page.textContent('#matchingResult'), /select a sheet and a column for both/);

    // The comparison box
    await page.click('button:has-text("Score with every algorithm")');
    await settle();
    assert.match(await page.textContent('#fmCompareResult'), /Enter two values to compare/);
    await page.fill('#fmSampleLeft', 'Smith, John');
    await page.fill('#fmSampleRight', 'John Smith');
    await page.click('button:has-text("Score with every algorithm")');
    await settle();
    const scores = await page.$$eval('#fmCompareResult .fm-row', rows => rows.map(row => row.textContent));
    assert.deepEqual(scores, ['Levenshtein (edit distance)0%', 'Jaro-Winkler53%', 'Token set100%', 'Token sort100%']);
    assert.match(await page.textContent('#fmCompareResult'), /Compared as: smith john \/ john smith/);

    // Same column twice
    await choose(page, settle, 'Client', 'Name');
    await page.selectOption('#targetSheet', 'Orders');
    await settle();
    await page.selectOption('#targetColumn', { label: 'Client' });
    await page.click('button:has-text("Find Matches")');
    assert.match(await page.textContent('#matchingResult'), /Choose two different columns/);
    await choose(page, settle);

    await page.fill('#threshold', '70');
    await page.click('button:has-text("Find Matches")');
    await settle();
    assert.match(await page.textContent('#matchingResult'), /Matching completed/);
    assert.equal(await page.evaluate(() => window.__pwned), undefined, 'values that look like tags ran no script');
    const summary = await page.textContent('#matchingSummary');
    assert.match(summary, /Source values: 5/);
    assert.match(summary, /Algorithm: Token sort/);
    assert.match(summary, /Matched: 4/);
    assert.equal(await page.locator('#previewContainer img').count(), 0, 'a value such as <img ...> is shown as text');
    assert.match(await page.textContent('#previewContainer'), /<img src=x onerror="window.__pwned=1"> Ltd/);

    // Manual override: pick the alternative for the first value, reject the second
    const selects = page.locator('#previewContainer select');
    assert.match(await selects.nth(0).locator('option').first().textContent(), /John Smith \(row 2, 90%\)/);
    await selects.nth(0).selectOption({ index: 1 });
    await selects.nth(1).selectOption('-1');
    const after = await page.textContent('#matchingSummary');
    assert.match(after, /Matched: 3/);
    assert.match(after, /Rejected by you: 1/);

    // Results sheet
    await page.click('button:has-text("Create Results Sheet")');
    await settle();
    assert.match(await page.textContent('#previewResult'), /Results created in sheet: FuzzyMerge_Results_/);
    const resultsName = rt.sheetNames().find(name => name.startsWith('FuzzyMerge_Results_'));
    const rows = rt.values(resultsName);
    assert.deepEqual(rows.slice(1, 3).map(row => `${row[0]}|${row[2]}|${row[5]}`), ['Jon Smith|Joan Smith|Matched', 'Smith, John||Rejected']);
    assert.equal(rows.find(row => row[0] === 'Algorithm Used:')[1], 'Token sort');
    assert.match(await page.textContent('#fmUndoList'), /Fuzzy match results/);

    // Merge
    await page.click('button:has-text("Setup Merge")');
    await settle();
    await page.check('#sourceColumnsList_1');
    await page.check('#targetColumnsList_1');
    await page.click('button:has-text("Execute Merge")');
    await settle();
    assert.match(await page.textContent('#mergeResult'), /Merged data created in sheet: FuzzyMerge_Data_.*\(3 matched rows, 2 without a match\)/);
    const mergedName = rt.sheetNames().find(name => name.startsWith('FuzzyMerge_Data_'));
    assert.deepEqual(rt.values(mergedName)[0], ['Match Score', 'Source_Amount', 'Target_City']);
    assert.equal(await page.locator('#fmUndoList button').count(), 2);

    // Undo: the first click arms, the second deletes the newest sheet only
    await page.locator('#fmUndoList button').first().click();
    assert.equal(userSheets(rt).includes(mergedName), true);
    await page.locator('#fmUndoList button').first().click();
    await settle();
    assert.equal(userSheets(rt).includes(mergedName), false);
    assert.equal(userSheets(rt).includes(resultsName), true);
    assert.match(await page.textContent('#fmUndoStatus'), new RegExp(`Removed the sheet\\(s\\) the operation had created: ${mergedName}`));
    assert.equal(await page.inputValue('#sourceSheet'), 'Orders', 'the chosen sheets stay selected');
    assert.equal(await page.locator('#fmUndoList button').count(), 1);
    await page.click('button:has-text("Undo last")');
    await page.click('button:has-text("Click again to undo")');
    await settle();
    assert.equal(userSheets(rt).includes(resultsName), false);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('a request that fails is explained, and the buttons stay disabled while it runs', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = runtime({ Orders: [['Client'], ['Jon Smith']], Customers: [['Name'], ['John Smith']] });
  rt.call('openSidebar');
  const browser = await pw.chromium.launch();
  try {
    let hold = false;
    const { page, errors, settle } = await openUi(browser, rt, rt.lastUi(), { beforeCall: async name => { if (hold && name === 'performFuzzyMatch') await new Promise(resolve => setTimeout(resolve, 600)); } });
    await choose(page, settle);
    hold = true;
    await page.click('button:has-text("Find Matches")');
    assert.equal(await page.isDisabled('button:has-text("Find Matches")'), true, 'a second run cannot be started');
    assert.match(await page.textContent('#matchingResult'), /Finding matches/);
    await settle();
    assert.equal(await page.isDisabled('button:has-text("Find Matches")'), false);
    assert.match(await page.textContent('#matchingResult'), /Matching completed/);
    // Sheet removed behind the sidebar's back: the server explains it
    rt.eval("SpreadsheetApp.getActiveSpreadsheet().deleteSheet(SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Customers'))");
    hold = false;
    await page.click('button:has-text("Find Matches")');
    await settle();
    assert.match(await page.textContent('#matchingResult'), /There is no sheet named "Customers"/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
