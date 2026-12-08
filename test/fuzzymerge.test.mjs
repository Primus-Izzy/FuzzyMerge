// Unit tests for FuzzyMerge, run against the mock Apps Script runtime (tools/gas-mock).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const plain = value => JSON.parse(JSON.stringify(value));
const ORDERS_CUSTOMERS = {
  Orders: [['Client', 'Amount'], ['Jon Smith', 10], ['Smith, John', 20], ['José Álvarez', 30], ['Zzz', 40]],
  Customers: [['Name', 'City', 'Since'], ['John Smith', 'Rome', new Date(Date.UTC(2020, 0, 2, 5))], ['Joan Smith', 'Oslo', ''], ['Jose Alvarez', 'Lima', '']],
};
// Token sort, because the fixture has reordered names ("Smith, John"); the default algorithm is Levenshtein.
const MATCH_CONFIG = { sourceSheet: 'Orders', sourceColumn: 0, targetSheet: 'Customers', targetColumn: 0, threshold: 70, algorithm: 'tokenSort' };

function runtime(sheets = ORDERS_CUSTOMERS, options = {}) {
  return createAddonRuntime(SRC, { spreadsheet: { name: 'Test', sheets }, ...options });
}

test('similarity is the Levenshtein ratio of the two values', () => {
  const rt = runtime();
  assert.equal(rt.call('calculateSimilarity', 'kitten', 'sitting'), 57);
  assert.equal(rt.call('calculateSimilarity', 'Jon Smith', 'John Smith'), 90);
  assert.equal(rt.call('calculateSimilarity', 'abc', 'ABC'), 100);
  assert.equal(rt.call('calculateSimilarity', 'ACME Corp.', 'Acme Corporation'), 56);
  assert.equal(rt.call('calculateSimilarity', '', 'x'), 0);
  assert.equal(rt.call('calculateSimilarity', '???', '!!!'), 0);
});

test('every algorithm ignores case, accents, punctuation and extra spaces, in any script', () => {
  const rt = runtime();
  const everywhere = (a, b, expected) => {
    for (const algorithm of ['levenshtein', 'jaroWinkler', 'tokenSet', 'tokenSort']) {
      assert.equal(rt.call('calculateSimilarity', a, b, algorithm), expected, `${algorithm}: ${a} / ${b}`);
    }
  };
  everywhere('José  Álvarez', 'jose alvarez', 100);
  everywhere('Москва', 'москва', 100);
  everywhere('O\u2019Brien', 'OBrien', 100);
  assert.equal(rt.call('calculateSimilarity', '北京', '北京市'), 67);
});

test('the four algorithms score known pairs as their definitions say', () => {
  const rt = runtime();
  const scores = (a, b) => ['levenshtein', 'jaroWinkler', 'tokenSet', 'tokenSort'].map(algorithm => rt.call('calculateSimilarity', a, b, algorithm));
  // Levenshtein is the default and punishes a word that moved; the two token algorithms do not.
  assert.deepEqual(scores('Smith, John', 'John Smith'), [0, 53, 100, 100]);
  assert.equal(rt.call('calculateSimilarity', 'Smith, John', 'John Smith'), 0);
  assert.deepEqual(scores('Ikeja Lagos Nigeria', 'Nigeria, Lagos, Ikeja'), [58, 72, 100, 100]);
  // Jaro-Winkler: the textbook values for MARTHA/MARHTA (0.961) and DWAYNE/DUANE (0.84).
  assert.equal(rt.call('calculateSimilarity', 'MARTHA', 'MARHTA', 'jaroWinkler'), 96);
  assert.equal(rt.call('calculateSimilarity', 'DWAYNE', 'DUANE', 'jaroWinkler'), 84);
  // An extra word costs token set (shared / distinct words) and token sort (edit distance) differently.
  assert.deepEqual(scores('Acme Corp', 'Acme Corp Ltd'), [69, 94, 67, 69]);
  assert.deepEqual(scores('Main St. 12', '12 main st'), [40, 70, 100, 100]);
  assert.equal(rt.call('calculateSimilarity', 'x', '', 'tokenSet'), 0);
  assert.equal(rt.call('calculateSimilarity', '???', '!!!', 'jaroWinkler'), 0);
  assert.throws(() => rt.call('calculateSimilarity', 'a', 'b', 'soundex'), /Unknown matching algorithm: soundex/);
});

test('the algorithms are offered with what each is good for, and compared side by side', () => {
  const rt = runtime();
  const options = rt.callFromClient('getMatchAlgorithms');
  assert.deepEqual(options.algorithms.map(a => a.id), ['levenshtein', 'jaroWinkler', 'tokenSet', 'tokenSort']);
  assert.equal(options.defaultAlgorithm, 'levenshtein');
  assert.ok(options.algorithms.every(a => a.name && a.bestFor));
  const compared = rt.callFromClient('compareAlgorithms', { left: 'Adeola Okonkwo Ltd', right: 'Ltd, Okonkwo Adeola' });
  assert.deepEqual(compared.scores.map(s => [s.id, s.score]), [['levenshtein', 33], ['jaroWinkler', 73], ['tokenSet', 100], ['tokenSort', 100]]);
  assert.deepEqual([compared.normalisedLeft, compared.normalisedRight], ['adeola okonkwo ltd', 'ltd okonkwo adeola']);
  assert.equal(rt.callFromClient('compareAlgorithms', { left: 'x', right: '  ' }).error, 'Enter two values to compare.');
  assert.equal(rt.callFromClient('compareAlgorithms', {}).success, false);
});

test('the chosen algorithm decides what matches; an unknown one is refused', () => {
  const rt = runtime();
  const matched = algorithm => plain(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, algorithm })).matches.map(m => m.targetValue);
  assert.deepEqual(matched('tokenSort'), ['John Smith', 'John Smith', 'Jose Alvarez', '']);
  assert.deepEqual(matched('levenshtein'), ['John Smith', '', 'Jose Alvarez', ''], '"Smith, John" is not matched by edit distance');
  assert.deepEqual(matched('tokenSet'), ['', 'John Smith', 'Jose Alvarez', ''], 'token set needs whole words in common');
  assert.deepEqual(matched('jaroWinkler'), ['John Smith', '', 'Jose Alvarez', ''], 'Jaro-Winkler scores "Smith, John" 53, below 70');
  assert.equal(plain(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, algorithm: undefined })).algorithm, 'levenshtein');
  assert.equal(plain(rt.call('performFuzzyMatch', MATCH_CONFIG)).algorithm, 'tokenSort');
  assert.match(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, algorithm: 'soundex' }).error, /Unknown matching algorithm "soundex"/);
});

test('skipping hopeless pairs never changes a result: pruned matching equals comparing every pair', () => {
  const rt = runtime();
  const mismatches = rt.eval(`(() => {
    let seed = 12345;
    const random = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const words = ['ab', 'abc', 'ba', 'cab', 'acme', 'corp', 'ltd', 'smith', 'jon', 'john', 'x1'];
    const make = () => Array.from({ length: 1 + random(3) }, () => words[random(words.length)]).join(random(4) === 0 ? ', ' : ' ');
    const values = Array.from({ length: 70 }, make);
    const items = values.map((value, i) => fuzzyPrepare_(value, i + 2));
    const bad = [];
    ['levenshtein', 'jaroWinkler', 'tokenSet', 'tokenSort'].forEach(algorithm => {
      [30, 50, 75, 90, 100].forEach(threshold => {
        items.forEach(a => items.forEach(b => {
          const full = fuzzyScorePrepared_(a, b, algorithm, 0);
          const pruned = fuzzyScorePrepared_(a, b, algorithm, threshold);
          if (full >= threshold ? pruned !== full : pruned >= threshold) bad.push([algorithm, threshold, a.value, b.value, full, pruned]);
        }));
      });
    });
    return JSON.stringify(bad.slice(0, 5));
  })()`);
  assert.equal(mismatches, '[]');
});

test('matching returns the best target for each source value, plain data the sidebar can receive', () => {
  const rt = runtime();
  const result = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);

  assert.notEqual(result, null, JSON.stringify(rt.state.clientProblems));
  assert.equal(result.success, true);
  assert.deepEqual([result.totalSourceRows, result.targetRows, result.matchedRows, result.partial], [4, 3, 3, false]);
  assert.deepEqual(result.matches.map(m => `${m.sourceValue}->${m.targetValue}@${m.targetRow}:${m.score}`), [
    'Jon Smith->John Smith@2:90',
    'Smith, John->John Smith@2:100',
    'José Álvarez->Jose Alvarez@4:100',
    'Zzz->@null:0',
  ]);
  assert.equal(result.matches[3].accepted, false);
  // Equal scores are listed in row order, so the sidebar can offer the alternative.
  assert.deepEqual(result.matches[0].candidates.map(c => `${c.value}:${c.score}`), ['John Smith:90', 'Joan Smith:90']);
});

test('every row is compared, not only the first 500', () => {
  const customers = [['Name']];
  for (let i = 1; i <= 700; i++) customers.push([`Customer number ${i}`]);
  customers.push(['Acme Corporation']);
  const rt = runtime({ Orders: [['Client'], ['ACME Corporation Ltd']], Customers: customers });
  const result = plain(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, threshold: 80 }));

  assert.equal(result.targetRows, 701);
  assert.deepEqual([result.matches[0].targetValue, result.matches[0].targetRow, result.matches[0].score], ['Acme Corporation', 702, 80]);
});

test('the threshold is respected at its boundary and validated', () => {
  const rt = runtime({ A: [['K'], ['kitten']], B: [['K'], ['sitting']] });
  const config = { sourceSheet: 'A', sourceColumn: 0, targetSheet: 'B', targetColumn: 0 };
  assert.equal(plain(rt.call('performFuzzyMatch', { ...config, threshold: 57 })).matches[0].score, 57);
  assert.equal(plain(rt.call('performFuzzyMatch', { ...config, threshold: 58 })).matches[0].accepted, false);
  assert.equal(plain(rt.call('performFuzzyMatch', { ...config, threshold: 0 })).matchedRows, 1);
  assert.match(rt.call('performFuzzyMatch', { ...config, threshold: 150 }).error, /between 0 and 100/);
});

test('exact duplicates in the target are offered as candidates, up to three', () => {
  const rt = runtime({ A: [['K'], ['Blue Ltd']], B: [['K'], ['BLUE LTD'], ['Blue Ltd.'], ['blue  ltd'], ['Blue, Ltd'], ['Red Ltd']] });
  const [match] = plain(rt.call('performFuzzyMatch', { sourceSheet: 'A', sourceColumn: 0, targetSheet: 'B', targetColumn: 0, threshold: 50 })).matches;
  assert.deepEqual(match.candidates.map(c => `${c.row}:${c.score}`), ['2:100', '3:100', '4:100']);
});

test('invalid selections and empty columns give friendly errors', () => {
  const rt = runtime({ ...ORDERS_CUSTOMERS, Empty: [], Headers: [['Only a header']] });
  assert.match(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, targetSheet: 'Orders', targetColumn: 0 }).error, /two different columns/);
  assert.match(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, targetSheet: 'Missing' }).error, /There is no sheet named "Missing"/);
  assert.match(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, targetSheet: 'Headers' }).error, /No data found in the selected target column/);
  assert.match(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, sourceColumn: 9 }).error, /Choose a column of "Orders"/);
  assert.deepEqual(plain(rt.call('getColumnHeaders', 'Empty')), []);
  assert.throws(() => rt.call('getColumnHeaders', 'Missing'), /There is no sheet named "Missing"/);
  assert.deepEqual(plain(rt.call('getColumnHeaders', 'Customers')).map(c => c.name), ['Name', 'City', 'Since']);
});

test('very large comparisons are refused with an explanation', () => {
  const big = [['Name']];
  for (let i = 0; i < 2001; i++) big.push([`Value ${i}`]);
  const rt = runtime({ A: big, B: big.map(row => [row[0]]) });
  const result = plain(rt.call('performFuzzyMatch', { sourceSheet: 'A', sourceColumn: 0, targetSheet: 'B', targetColumn: 0, threshold: 90 }));
  assert.equal(result.success, false);
  assert.match(result.error, /Comparing 2001 source values with 2001 target values is too much for one run \(4000000 comparisons at most\)/);
  // Jaro-Winkler skips fewer pairs, so its limit is lower: 1,500 x 1,500 is fine for the others.
  const medium = [['Name']];
  for (let i = 0; i < 1500; i++) medium.push([`Value ${i}`]);
  const rt2 = runtime({ A: medium, B: medium.map(row => [row[0]]) });
  const jaro = plain(rt2.call('performFuzzyMatch', { sourceSheet: 'A', sourceColumn: 0, targetSheet: 'B', targetColumn: 0, threshold: 90, algorithm: 'jaroWinkler' }));
  assert.match(jaro.error, /too much for one run \(2000000 comparisons at most with Jaro-Winkler\)/);
});

test('the results sheet lists every source value with its status, score and colors', () => {
  const rt = runtime();
  const { matches } = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);
  // Manual override in the sidebar: reject the second suggestion.
  Object.assign(matches[1], { accepted: false, targetValue: '', targetRow: null, score: 0 });
  matches.push({ sourceValue: '=SUM(A1)', sourceRow: 9, targetValue: '', targetRow: null, score: 0, accepted: false, candidates: [] });

  const result = rt.callFromClient('createResultsSheet', matches, MATCH_CONFIG);
  assert.equal(result.success, true);
  const rows = rt.values(result.sheetName);
  assert.deepEqual(rows[0], ['Source Value', 'Source Row', 'Target Value', 'Target Row', 'Similarity Score', 'Match Status']);
  assert.deepEqual(rows.slice(1, 6).map(row => `${row[0]}|${row[2]}|${row[4]}|${row[5]}`), [
    'Jon Smith|John Smith|0.9|Matched', 'Smith, John||0|Rejected', 'José Álvarez|Jose Alvarez|1|Matched', 'Zzz||0|No match', '=SUM(A1)||0|No match',
  ]);
  assert.equal(rt.formulas(result.sheetName).length, 0, 'source text is never written as a formula');
  const sheet = rt.spreadsheet.getSheetByName(result.sheetName);
  assert.equal(sheet.getRange('E2').getNumberFormat(), '0%');
  assert.deepEqual(plain(sheet.getRange('A2:A5').getBackgrounds()).map(row => row[0]), ['#d4edda', '#e2e3e5', '#d4edda', '#f8d7da']);
  const summary = rows.findIndex(row => row[0] === 'Summary:');
  assert.deepEqual(rows.slice(summary + 1, summary + 6).map(row => row[1]), [5, 2, 1, 2, 0.7]);
});

test('results sheets get unique names stamped in the spreadsheet time zone', () => {
  const rt = runtime(ORDERS_CUSTOMERS, { timeZone: 'Pacific/Kiritimati' });
  const { matches } = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);
  const first = rt.call('createResultsSheet', matches, MATCH_CONFIG).sheetName;
  const second = rt.call('createResultsSheet', matches, MATCH_CONFIG).sheetName;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Kiritimati' }).format(new Date());
  assert.ok(first.startsWith(`FuzzyMerge_Results_${today}_`), first);
  assert.notEqual(first, second);
  assert.match(rt.call('createResultsSheet', [], MATCH_CONFIG).error, /Click Find Matches first/);
});

test('the merge copies the chosen columns with their original types and can keep unmatched rows', () => {
  const rt = runtime();
  const { matches } = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);
  const config = { ...MATCH_CONFIG, includeSourceColumns: [0, 1], includeTargetColumns: [1, 2] };

  let result = rt.callFromClient('executeMerge', { ...config, keepUnmatched: true }, matches);
  assert.deepEqual([result.success, result.mergedRows, result.unmatchedRows], [true, 3, 1]);
  let rows = rt.values(result.sheetName);
  assert.deepEqual(rows[0], ['Match Score', 'Source_Client', 'Source_Amount', 'Target_City', 'Target_Since']);
  assert.deepEqual(rows.slice(1).map(row => row.slice(0, 4)), [
    [0.9, 'Jon Smith', 10, 'Rome'], [1, 'Smith, John', 20, 'Rome'], [1, 'José Álvarez', 30, 'Lima'], ['', 'Zzz', 40, ''],
  ]);
  assert.equal(rows[1][4].toISOString(), '2020-01-02T05:00:00.000Z', 'dates stay dates');

  result = rt.callFromClient('executeMerge', { ...config, keepUnmatched: false }, matches);
  rows = rt.values(result.sheetName);
  assert.equal(rows.length, 4);
  assert.match(rt.call('executeMerge', { ...config, includeSourceColumns: [], includeTargetColumns: [] }, matches).error, /at least one column/);
  assert.match(rt.call('executeMerge', { ...config, includeTargetColumns: [7] }, matches).error, /no longer exists/);
});

test('the merge refuses to run when the sheets changed after matching', () => {
  const rt = runtime();
  const { matches } = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);
  rt.setValues('Customers', [['Name', 'City'], ['Someone Else', 'Rome']]);
  const before = rt.sheetNames().length;

  const result = rt.call('executeMerge', { ...MATCH_CONFIG, includeSourceColumns: [0], includeTargetColumns: [1] }, matches);
  assert.equal(result.success, false);
  assert.match(result.error, /The data changed since the matches were found/);
  assert.equal(rt.sheetNames().length, before, 'no half-finished sheet is left behind');
});

test('the menu offers the sidebar and a help dialog', () => {
  const rt = runtime();
  assert.deepEqual(rt.open('NONE').map(item => item.functionName), ['openSidebar', 'showHelp']);
  rt.call('showHelp');
  assert.match(rt.state.alerts.at(-1).prompt, /pick another candidate or "No match"/);
  rt.call('openSidebar');
  assert.equal(rt.lastUi().type, 'sidebar');
  assert.equal(rt.lastUi().title, 'FuzzyMerge');
});

test('the sheet list includes every sheet', () => {
  const rt = runtime();
  assert.deepEqual(rt.callFromClient('getSheets').map(sheet => sheet.name), ['Orders', 'Customers']);
});

test('codes with leading zeros, dates and TRUE stay text in the results and the merge, and the results name the algorithm', () => {
  const rt = runtime({
    Orders: [['SKU', 'Note'], ["'00123", "'2024-01-05"], ["'TRUE", "'=A1"]],
    Parts: [['Code', 'Size'], ["'0123", "'1e3"], ["'TRUE ", "'10-11"]],
  });
  const config = { sourceSheet: 'Orders', sourceColumn: 0, targetSheet: 'Parts', targetColumn: 0, threshold: 70, algorithm: 'jaroWinkler' };
  const { matches } = rt.callFromClient('performFuzzyMatch', config);
  const results = rt.callFromClient('createResultsSheet', matches, config);
  const rows = rt.values(results.sheetName);
  assert.deepEqual(rows.slice(1, 3).map(row => [row[0], row[2]]), [['00123', '0123'], ['TRUE', 'TRUE']], 'the codes keep their zeros and are not booleans');
  assert.deepEqual(rt.formulas(results.sheetName), []);
  const summary = rows.find(row => row[0] === 'Algorithm Used:');
  assert.equal(summary[1], 'Jaro-Winkler');

  const merged = rt.callFromClient('executeMerge', { ...config, includeSourceColumns: [1], includeTargetColumns: [1] }, matches);
  assert.deepEqual(rt.values(merged.sheetName).slice(1).map(row => row.slice(1)), [['2024-01-05', '1e3'], ['=A1', '10-11']]);
  assert.deepEqual(rt.formulas(merged.sheetName), []);
});

test('results and merged sheets can be undone, and the hidden undo sheet is not offered as data', () => {
  const rt = runtime();
  const { matches } = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);
  const results = rt.callFromClient('createResultsSheet', matches, MATCH_CONFIG);
  const merged = rt.callFromClient('executeMerge', { ...MATCH_CONFIG, includeSourceColumns: [0], includeTargetColumns: [1] }, matches);
  assert.deepEqual([results.undoAvailable, merged.undoAvailable], [true, true]);
  assert.notEqual(results.undoId, merged.undoId);

  assert.ok(rt.sheetNames().includes('__FuzzyMerge_Undo'));
  assert.deepEqual(rt.callFromClient('getSheets').map(sheet => sheet.name), ['Orders', 'Customers', results.sheetName, merged.sheetName]);
  assert.match(rt.call('performFuzzyMatch', { ...MATCH_CONFIG, sourceSheet: '__FuzzyMerge_Undo' }).error, /There is no sheet named "__FuzzyMerge_Undo"/);

  const history = rt.callFromClient('getUndoHistory').snapshots;
  assert.deepEqual(history.map(s => [s.label, s.sheets[0], s.restored]), [['Fuzzy merge output', merged.sheetName, false], ['Fuzzy match results', results.sheetName, false]]);
  assert.match(history[0].createdText, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);

  assert.match(rt.callFromClient('undoSnapshot', results.undoId).message, new RegExp(`^Removed the sheet\\(s\\) the operation had created: ${results.sheetName}`));
  assert.equal(rt.sheetNames().includes(results.sheetName), false);
  assert.equal(rt.sheetNames().includes(merged.sheetName), true, 'only the chosen sheet is removed');
  assert.match(rt.callFromClient('undoLastOperation').message, new RegExp(merged.sheetName));
  assert.deepEqual(rt.callFromClient('getSheets').map(sheet => sheet.name), ['Orders', 'Customers']);
  assert.equal(rt.callFromClient('undoLastOperation').error, 'There is nothing left to undo.');
  assert.equal(rt.callFromClient('undoSnapshot', 'UNDO-99').success, false);
});

test('a merge whose write fails leaves no half-filled sheet behind', () => {
  const rt = runtime();
  const { matches } = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);
  rt.eval(`(() => {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const insert = ss.insertSheet.bind(ss);
    ss.insertSheet = name => { const sheet = insert(name); sheet.setFrozenRows = () => { throw new Error('Service Spreadsheets timed out'); }; return sheet; };
  })()`);
  const before = rt.sheetNames();
  const result = rt.call('executeMerge', { ...MATCH_CONFIG, includeSourceColumns: [0], includeTargetColumns: [1] }, matches);
  assert.deepEqual([result.success, result.error], [false, 'Service Spreadsheets timed out']);
  assert.deepEqual(rt.sheetNames().filter(name => name !== '__FuzzyMerge_Undo'), before.filter(name => name !== '__FuzzyMerge_Undo'));
});

test('Clear undo points asks first and forgets the stored points only on YES', () => {
  const rt = runtime(ORDERS_CUSTOMERS, { uiResponses: { alert: 'NO' } });
  const { matches } = rt.callFromClient('performFuzzyMatch', MATCH_CONFIG);
  const results = rt.callFromClient('createResultsSheet', matches, MATCH_CONFIG);
  assert.equal(rt.callFromClient('clearUndoHistory').error, 'Cancelled. No data was changed.');
  assert.match(rt.state.alerts.at(-1).prompt, /including 1 that have not been used/);
  assert.equal(rt.callFromClient('getUndoHistory').snapshots.length, 1);
  rt.env.uiResponses.alert = 'YES';
  assert.equal(rt.callFromClient('clearUndoHistory').message, 'Undo history cleared.');
  assert.deepEqual(rt.callFromClient('getUndoHistory').snapshots, []);
  assert.equal(rt.callFromClient('undoSnapshot', results.undoId).success, false, 'the sheet itself is untouched, only its undo point is gone');
  assert.equal(rt.sheetNames().includes(results.sheetName), true);
});
