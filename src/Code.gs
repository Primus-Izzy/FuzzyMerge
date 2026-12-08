/**
 * FuzzyMerge - A Google Sheets add-on for fuzzy matching and merging datasets
 * Author: Isreal Oyarinde
 */

// Largest number of value comparisons (source rows x target rows) in one matching run. Jaro-Winkler
// cannot skip as many pairs as the others, so it gets a lower limit.
const MAX_COMPARISONS = 4000000;
const MAX_COMPARISONS_JARO_WINKLER = 2000000;
// Stop matching after this long and return what was matched (Apps Script stops scripts at 6 minutes).
const MATCH_TIME_BUDGET_MS = 270000;
// Candidates kept per source value, so a wrong suggestion can be replaced in the sidebar.
const MAX_CANDIDATES = 3;

/**
 * Creates menu when add-on is installed
 * @param {GoogleAppsScript.Events.AddonOnInstall} e
 */
function onInstall(e) {
  onOpen(e);
}

/**
 * Creates custom menu in the spreadsheet
 * @param {GoogleAppsScript.Events.SheetsOnOpen} e
 */
function onOpen(e) {
  SpreadsheetApp.getUi()
    .createAddonMenu()
    .addItem('Open FuzzyMerge', 'openSidebar')
    .addItem('Help', 'showHelp')
    .addToUi();
}

/**
 * Opens the FuzzyMerge sidebar
 */
function openSidebar() {
  const html = HtmlService.createTemplateFromFile('sidebar')
    .evaluate()
    .setTitle('FuzzyMerge');

  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Shows help dialog
 */
function showHelp() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('FuzzyMerge Help',
    'FuzzyMerge joins two lists whose values are similar but not identical (for example "Jon Smith" and "John Smith").\n\n' +
    '1. Open FuzzyMerge and choose the source sheet and column, and the target sheet and column. Row 1 must contain headers.\n' +
    '2. Choose the algorithm and the similarity threshold (0-100%), then click Find Matches. Levenshtein suits codes and typos, Jaro-Winkler names, Token set addresses and Token sort reordered words ("Smith, John" and "John Smith"). "Score with every algorithm" compares two values you type.\n' +
    '3. Review the matches: pick another candidate or "No match" for any suggestion.\n' +
    '4. Create a results sheet, or set up the merge: choose the columns to copy and click Execute Merge.\n' +
    '5. Undo removes a results or merged sheet FuzzyMerge created.\n\n' +
    'Values are compared ignoring case, accents, punctuation and extra spaces.',
    ui.ButtonSet.OK);
}

/**
 * Gets all sheets in the current spreadsheet
 */
function getSheets() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  // The hidden sheet FuzzyMerge keeps its undo points in is not data to match.
  const sheets = spreadsheet.getSheets().filter(sheet => !dataOpsIsInternalSheet_(sheet.getName()));

  return sheets.map(sheet => ({
    name: sheet.getName(),
    id: sheet.getSheetId()
  }));
}

function getSheet_(sheetName) {
  const name = String(sheetName || '');
  const sheet = dataOpsIsInternalSheet_(name) ? null : SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) {
    throw new Error('There is no sheet named "' + sheetName + '". Reopen the sidebar to refresh the sheet list.');
  }
  return sheet;
}

/**
 * Gets column headers (row 1) for a specific sheet
 * @param {string} sheetName
 * @return {Array<{name: string, index: number}>} Empty when the sheet is empty
 */
function getColumnHeaders(sheetName) {
  const sheet = getSheet_(sheetName);
  const lastColumn = sheet.getLastColumn();
  if (lastColumn === 0) {
    return [];
  }

  const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
  return headers.map((header, index) => ({
    name: String(header).trim() || `Column ${index + 1}`,
    index: index
  }));
}

/**
 * Gets data from a specific column in a sheet (rows 2 to the last row, as displayed)
 * @param {string} sheetName
 * @param {number} columnIndex - Zero-based column index
 * @return {Array<Object>} Prepared non-empty values ({value, rowIndex, key, ...})
 */
function getColumnData_(sheetName, columnIndex) {
  const sheet = getSheet_(sheetName);
  const index = Number(columnIndex);
  if (!(index >= 0) || Math.floor(index) !== index || index >= sheet.getLastColumn()) {
    throw new Error('Choose a column of "' + sheet.getName() + '".');
  }
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return [];
  }

  const values = sheet.getRange(2, index + 1, lastRow - 1, 1).getDisplayValues();
  const items = [];
  values.forEach((row, offset) => {
    const value = String(row[0]).trim();
    if (value !== '') {
      items.push(fuzzyPrepare_(value, offset + 2));
    }
  });
  return items;
}

/**
 * Calculates the similarity (0-100) between two values with the chosen algorithm (Levenshtein
 * unless another one is given; see Algorithms.gs). Case, accents, punctuation and extra spaces are
 * ignored by every algorithm.
 * @param {string} str1
 * @param {string} str2
 * @param {string=} algorithm - levenshtein, jaroWinkler, tokenSet or tokenSort
 * @return {number}
 */
function calculateSimilarity(str1, str2, algorithm) {
  const chosen = algorithm || FUZZY_DEFAULT_ALGORITHM;
  if (!fuzzyIsAlgorithm_(chosen)) {
    throw new Error('Unknown matching algorithm: ' + algorithm);
  }
  return fuzzyScore_(str1, str2, chosen);
}

/**
 * Performs fuzzy matching between two datasets
 * @param {Object} config - sourceSheet, sourceColumn, targetSheet, targetColumn (zero-based),
 *     threshold (0-100, default 70), algorithm (levenshtein by default; see getMatchAlgorithms)
 * @return {Object} {success, matches, totalSourceRows, matchedRows, ...} with up to three
 *     candidates per source value
 */
function performFuzzyMatch(config) {
  try {
    config = config || {};
    const threshold = config.threshold === undefined || config.threshold === null || config.threshold === '' ? 70 : Number(config.threshold);
    if (!(threshold >= 0 && threshold <= 100)) {
      throw new Error('The similarity threshold must be between 0 and 100.');
    }
    const algorithm = config.algorithm === undefined || config.algorithm === null || config.algorithm === '' ? FUZZY_DEFAULT_ALGORITHM : String(config.algorithm);
    if (!fuzzyIsAlgorithm_(algorithm)) {
      throw new Error('Unknown matching algorithm "' + algorithm + '". Choose one from the list.');
    }
    if (config.sourceSheet === config.targetSheet && Number(config.sourceColumn) === Number(config.targetColumn)) {
      throw new Error('Choose two different columns to compare.');
    }

    // Get source and target data
    const sourceData = getColumnData_(config.sourceSheet, config.sourceColumn);
    const targetData = getColumnData_(config.targetSheet, config.targetColumn);

    if (sourceData.length === 0 || targetData.length === 0) {
      throw new Error('No data found in the selected ' + (sourceData.length === 0 ? 'source' : 'target') +
        ' column. FuzzyMerge reads the values below the header in row 1.');
    }
    const maxComparisons = algorithm === 'jaroWinkler' ? MAX_COMPARISONS_JARO_WINKLER : MAX_COMPARISONS;
    if (sourceData.length * targetData.length > maxComparisons) {
      throw new Error('Comparing ' + sourceData.length + ' source values with ' + targetData.length +
        ' target values is too much for one run (' + maxComparisons + ' comparisons at most' +
        (algorithm === 'jaroWinkler' ? ' with Jaro-Winkler' : '') + '). Split the source list into smaller sheets.');
    }

    // Values that match exactly (after normalization) are found without comparing every pair.
    const exact = {};
    targetData.forEach(item => {
      if (item.key) {
        (exact[item.key] = exact[item.key] || []).push(item);
      }
    });

    const started = Date.now();
    const matches = [];
    let partial = false;

    for (let s = 0; s < sourceData.length; s++) {
      if (Date.now() - started > MATCH_TIME_BUDGET_MS) {
        partial = true;
        break;
      }
      const sourceItem = sourceData[s];
      let candidates = [];
      if (sourceItem.key && exact[sourceItem.key]) {
        candidates = exact[sourceItem.key].slice(0, MAX_CANDIDATES).map(item => ({ value: item.value, row: item.rowIndex, score: 100 }));
      } else if (sourceItem.key) {
        targetData.forEach(targetItem => {
          const floor = candidates.length < MAX_CANDIDATES ? threshold : Math.max(threshold, candidates[candidates.length - 1].score + 1);
          const score = fuzzyScorePrepared_(sourceItem, targetItem, algorithm, floor);
          if (score > 0 && score >= floor) {
            candidates.push({ value: targetItem.value, row: targetItem.rowIndex, score: score });
            candidates.sort((x, y) => y.score - x.score || x.row - y.row);
            if (candidates.length > MAX_CANDIDATES) {
              candidates.pop();
            }
          }
        });
      }

      const best = candidates[0];
      matches.push({
        sourceValue: sourceItem.value,
        sourceRow: sourceItem.rowIndex,
        targetValue: best ? best.value : '',
        targetRow: best ? best.row : null,
        score: best ? best.score : 0,
        accepted: Boolean(best),
        candidates: candidates
      });
    }

    return {
      success: true,
      matches: matches,
      totalSourceRows: sourceData.length,
      processedSourceRows: matches.length,
      targetRows: targetData.length,
      matchedRows: matches.filter(m => m.accepted).length,
      threshold: threshold,
      algorithm: algorithm,
      partial: partial
    };

  } catch (error) {
    return {
      success: false,
      error: error.message || String(error)
    };
  }
}

/**
 * Helpers for the output sheets
 */

/**
 * Keeps text as text when it is written with setValues: Sheets would turn "=SUM(A1)" into a
 * formula, and "00123" (a SKU or reference code), "2024-01-05" or "TRUE" into a number, a date or
 * a boolean. A leading apostrophe, which Sheets hides, keeps the cell as the text it was.
 */
function safeCell_(value) {
  if (typeof value !== 'string') {
    return value;
  }
  return /^\s*[=+\-@']/.test(value) || /\d/.test(value) || /^\s*(true|false)\s*$/i.test(value) ? "'" + value : value;
}

function uniqueSheetName_(base) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let name = base;
  let counter = 2;
  while (spreadsheet.getSheetByName(name)) {
    name = base + '_' + counter;
    counter++;
  }
  return name;
}

function timestamp_() {
  return Utilities.formatDate(new Date(), SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd_HH-mm-ss');
}

function cleanMatches_(matches) {
  if (!Array.isArray(matches) || matches.length === 0) {
    throw new Error('There are no matches yet. Click Find Matches first.');
  }
  return matches.map(match => {
    const targetRow = Number(match.targetRow);
    const accepted = match.accepted === true && targetRow >= 2;
    return {
      sourceValue: String(match.sourceValue === undefined || match.sourceValue === null ? '' : match.sourceValue),
      sourceRow: Number(match.sourceRow),
      targetValue: accepted ? String(match.targetValue) : '',
      targetRow: accepted ? targetRow : null,
      score: accepted ? Math.max(0, Math.min(100, Number(match.score) || 0)) : 0,
      accepted: accepted,
      hadCandidate: Array.isArray(match.candidates) && match.candidates.length > 0
    };
  });
}

/**
 * Creates a results sheet with the fuzzy match results
 * @param {Array<Object>} matches - Matches from performFuzzyMatch, as reviewed in the sidebar
 * @param {Object} config - Matching configuration (threshold is shown in the summary)
 * @return {Object} {success, sheetName, message}
 */
function createResultsSheet(matches, config) {
  try {
    const rows = cleanMatches_(matches);
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheetName = uniqueSheetName_(`FuzzyMerge_Results_${timestamp_()}`);
    const resultsSheet = spreadsheet.insertSheet(sheetName);

    // Undo for a sheet this add-on created is exact: remove the sheet again.
    const snapshot = dataOpsSaveSnapshot_('Fuzzy match results', [{ kind: 'createdSheet', sheetName: sheetName }]);

    // Set up headers
    const headers = [
      'Source Value',
      'Source Row',
      'Target Value',
      'Target Row',
      'Similarity Score',
      'Match Status'
    ];
    const status = row => (row.accepted ? 'Matched' : row.hadCandidate ? 'Rejected' : 'No match');
    const data = rows.map(row => [
      safeCell_(row.sourceValue),
      row.sourceRow,
      safeCell_(row.targetValue),
      row.targetRow || '',
      row.score / 100,
      status(row)
    ]);
    const colors = rows.map(row => {
      const color = !row.accepted ? (row.hadCandidate ? '#e2e3e5' : '#f8d7da') : row.score >= 90 ? '#d4edda' : '#fff3cd';
      return headers.map(() => color);
    });

    resultsSheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    resultsSheet.getRange(2, 1, data.length, headers.length).setValues(data).setBackgrounds(colors);
    resultsSheet.getRange(2, 5, data.length, 1).setNumberFormat('0%');

    // Add summary
    const matched = rows.filter(row => row.accepted).length;
    const rejected = rows.filter(row => !row.accepted && row.hadCandidate).length;
    const summaryStartRow = data.length + 3;
    const threshold = config && config.threshold !== undefined ? Number(config.threshold) : null;
    resultsSheet.getRange(summaryStartRow, 1).setValue('Summary:').setFontWeight('bold');
    const algorithm = config && fuzzyIsAlgorithm_(config.algorithm) ? config.algorithm : FUZZY_DEFAULT_ALGORITHM;
    const algorithmName = getMatchAlgorithms().algorithms.filter(option => option.id === algorithm)[0].name;
    resultsSheet.getRange(summaryStartRow + 1, 1, 6, 2).setValues([
      ['Total Source Rows:', rows.length],
      ['Matched Rows:', matched],
      ['Rejected Suggestions:', rejected],
      ['Unmatched Rows:', rows.length - matched - rejected],
      ['Threshold Used:', threshold === null || isNaN(threshold) ? '' : threshold / 100],
      ['Algorithm Used:', algorithmName]
    ]);
    resultsSheet.getRange(summaryStartRow + 5, 2).setNumberFormat('0%');

    resultsSheet.setFrozenRows(1);
    resultsSheet.autoResizeColumns(1, headers.length);

    return {
      success: true,
      sheetName: sheetName,
      undoId: snapshot.saved ? snapshot.id : '',
      undoAvailable: snapshot.saved === true,
      undoUnavailableReason: snapshot.saved ? '' : snapshot.reason,
      message: `Results created in sheet: ${sheetName}`
    };

  } catch (error) {
    return {
      success: false,
      error: error.message || String(error)
    };
  }
}

function checkColumns_(indexes, headers, label) {
  const list = Array.isArray(indexes) ? indexes.map(Number) : [];
  list.forEach(index => {
    if (!(index >= 0 && index < headers.length) || Math.floor(index) !== index) {
      throw new Error('A selected ' + label + ' column no longer exists. Click Setup Merge again.');
    }
  });
  return list;
}

/**
 * Performs the complete merge operation
 * @param {Object} config - sourceSheet, targetSheet, sourceColumn, targetColumn,
 *     includeSourceColumns, includeTargetColumns (zero-based indexes), keepUnmatched
 *     (also copy source rows without an accepted match)
 * @param {Array<Object>} matches - Matches as reviewed in the sidebar
 * @return {Object} {success, sheetName, message, mergedRows, unmatchedRows}
 */
function executeMerge(config, matches) {
  try {
    config = config || {};
    const rows = cleanMatches_(matches);
    const sourceSheetObj = getSheet_(config.sourceSheet);
    const targetSheetObj = getSheet_(config.targetSheet);

    // Get source and target headers
    const sourceHeaders = getColumnHeaders(config.sourceSheet);
    const targetHeaders = getColumnHeaders(config.targetSheet);
    const includeSourceColumns = checkColumns_(config.includeSourceColumns, sourceHeaders, 'source');
    const includeTargetColumns = checkColumns_(config.includeTargetColumns, targetHeaders, 'target');
    if (!includeSourceColumns.length && !includeTargetColumns.length) {
      throw new Error('Select at least one column to include in the merge.');
    }

    // Read both sheets once
    const sourceValues = sourceSheetObj.getDataRange().getValues();
    const targetValues = targetSheetObj.getDataRange().getValues();
    const sourceDisplay = sourceSheetObj.getDataRange().getDisplayValues();
    const targetDisplay = targetSheetObj.getDataRange().getDisplayValues();
    const sourceKeyColumn = Number(config.sourceColumn);
    const targetKeyColumn = Number(config.targetColumn);
    const unchanged = (display, row, column, expected) =>
      row >= 2 && row <= display.length && fuzzyNormalise_(display[row - 1][column]) === fuzzyNormalise_(expected);

    // Build merged headers
    const mergedHeaders = ['Match Score'];
    includeSourceColumns.forEach(colIndex => {
      mergedHeaders.push(`Source_${sourceHeaders[colIndex].name}`);
    });
    includeTargetColumns.forEach(colIndex => {
      mergedHeaders.push(`Target_${targetHeaders[colIndex].name}`);
    });

    // Build merged data
    const mergedData = [];
    let unmatchedRows = 0;
    rows.forEach(match => {
      if (!unchanged(sourceDisplay, match.sourceRow, sourceKeyColumn, match.sourceValue) ||
          (match.accepted && !unchanged(targetDisplay, match.targetRow, targetKeyColumn, match.targetValue))) {
        throw new Error('The data changed since the matches were found (row ' + match.sourceRow +
          ' of "' + config.sourceSheet + '" no longer lines up). Click Find Matches again.');
      }
      if (!match.accepted && !config.keepUnmatched) {
        return;
      }
      const row = [match.accepted ? match.score / 100 : ''];
      includeSourceColumns.forEach(colIndex => row.push(safeCell_(sourceValues[match.sourceRow - 1][colIndex])));
      includeTargetColumns.forEach(colIndex => row.push(match.accepted ? safeCell_(targetValues[match.targetRow - 1][colIndex]) : ''));
      if (!match.accepted) {
        unmatchedRows++;
      }
      mergedData.push(row);
    });

    // Create merged results sheet. The merge writes to a brand new sheet, so undo is exact: delete
    // it again. If writing fails half way the new sheet is removed, not left behind half filled.
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const mergedSheetName = uniqueSheetName_(`FuzzyMerge_Data_${timestamp_()}`);
    const mergedSheet = spreadsheet.insertSheet(mergedSheetName);
    let snapshot;
    try {
      snapshot = dataOpsSaveSnapshot_('Fuzzy merge output', [{ kind: 'createdSheet', sheetName: mergedSheetName }]);
      mergedSheet.getRange(1, 1, 1, mergedHeaders.length).setValues([mergedHeaders.map(safeCell_)]).setFontWeight('bold');
      if (mergedData.length > 0) {
        mergedSheet.getRange(2, 1, mergedData.length, mergedHeaders.length).setValues(mergedData);
        mergedSheet.getRange(2, 1, mergedData.length, 1).setNumberFormat('0%');
      }
      mergedSheet.setFrozenRows(1);
      mergedSheet.autoResizeColumns(1, mergedHeaders.length);
    } catch (writeError) {
      spreadsheet.deleteSheet(mergedSheet);
      throw writeError;
    }

    return {
      success: true,
      sheetName: mergedSheetName,
      undoId: snapshot.saved ? snapshot.id : '',
      undoAvailable: snapshot.saved === true,
      undoUnavailableReason: snapshot.saved ? '' : snapshot.reason,
      message: `Merged data created in sheet: ${mergedSheetName}`,
      mergedRows: mergedData.length - unmatchedRows,
      unmatchedRows: unmatchedRows
    };

  } catch (error) {
    return {
      success: false,
      error: error.message || String(error)
    };
  }
}

/**
 * Helper function to include HTML files
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
