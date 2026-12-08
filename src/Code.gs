/**
 * FuzzyMerge - A Google Sheets add-on for fuzzy matching and merging datasets
 * Author: Isreal Oyarinde
 */

/**
 * Creates menu when add-on is installed
 */
function onInstall(e) {
  onOpen(e);
}

/**
 * Creates custom menu in the spreadsheet
 */
function onOpen() {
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
    .setTitle('FuzzyMerge')
    .setWidth(400);

  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Shows help dialog
 */
function showHelp() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('FuzzyMerge Help',
    'FuzzyMerge helps you join datasets with similar but not exact matches.\n\n' +
    '1. Select two columns to compare\n' +
    '2. Adjust similarity threshold (0-100%)\n' +
    '3. Preview matches\n' +
    '4. Execute merge\n\n' +
    'The tool uses fuzzy string matching to find the best matches between your datasets.',
    ui.ButtonSet.OK);
}

/**
 * Gets all sheets in the current spreadsheet
 */
function getSheets() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = spreadsheet.getSheets();

  return sheets.map(sheet => ({
    name: sheet.getName(),
    id: sheet.getSheetId()
  }));
}

/**
 * Gets column headers for a specific sheet
 */
function getColumnHeaders(sheetName) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = spreadsheet.getSheetByName(sheetName);

    if (!sheet) {
      throw new Error('Sheet not found: ' + sheetName);
    }

    const lastColumn = sheet.getLastColumn();
    if (lastColumn === 0) {
      return [];
    }

    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
    return headers.map((header, index) => ({
      name: header.toString() || `Column ${index + 1}`,
      index: index
    }));

  } catch (error) {
    console.error('Error getting column headers:', error);
    return [];
  }
}

/**
 * Gets data from a specific column in a sheet
 */
function getColumnData(sheetName, columnIndex, maxRows = 1000) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = spreadsheet.getSheetByName(sheetName);

    if (!sheet) {
      throw new Error('Sheet not found: ' + sheetName);
    }

    const lastRow = Math.min(sheet.getLastRow(), maxRows + 1);
    if (lastRow <= 1) {
      return [];
    }

    const range = sheet.getRange(2, columnIndex + 1, lastRow - 1, 1);
    const values = range.getValues();

    return values.map((row, index) => ({
      value: row[0] ? row[0].toString().trim() : '',
      rowIndex: index + 2
    })).filter(item => item.value !== '');

  } catch (error) {
    console.error('Error getting column data:', error);
    return [];
  }
}

/**
 * Performs fuzzy matching between two datasets
 */
function performFuzzyMatch(config) {
  try {
    const {
      sourceSheet,
      sourceColumn,
      targetSheet,
      targetColumn,
      threshold = 70,
      maxResults = 500,
      algorithm = FUZZY_DEFAULT_ALGORITHM
    } = config;

    // Get source and target data
    const sourceData = getColumnData(sourceSheet, sourceColumn, maxResults);
    const targetData = getColumnData(targetSheet, targetColumn, maxResults);

    if (sourceData.length === 0 || targetData.length === 0) {
      throw new Error('No data found in selected columns');
    }

    const matches = [];

    sourceData.forEach(sourceItem => {
      let bestMatch = null;
      let bestScore = 0;

      targetData.forEach(targetItem => {
        const score = calculateSimilarity(sourceItem.value, targetItem.value, algorithm);

        if (score > bestScore && score >= threshold) {
          bestScore = score;
          bestMatch = {
            sourceValue: sourceItem.value,
            sourceRow: sourceItem.rowIndex,
            targetValue: targetItem.value,
            targetRow: targetItem.rowIndex,
            score: Math.round(score),
            accepted: true
          };
        }
      });

      if (bestMatch) {
        matches.push(bestMatch);
      } else {
        // No match found above threshold
        matches.push({
          sourceValue: sourceItem.value,
          sourceRow: sourceItem.rowIndex,
          targetValue: '',
          targetRow: null,
          score: 0,
          accepted: false
        });
      }
    });

    return {
      success: true,
      matches: matches,
      algorithm: algorithm,
      threshold: threshold,
      totalSourceRows: sourceData.length,
      matchedRows: matches.filter(m => m.accepted).length
    };

  } catch (error) {
    return {
      success: false,
      error: error.toString()
    };
  }
}

/**
 * Similarity between two values, 0-100, using the algorithm the user picked.
 * The metrics themselves live in Algorithms.gs; this is the entry point the
 * matcher and the sidebar both call.
 */
function calculateSimilarity(str1, str2, algorithm) {
  return Math.round(fuzzyScore_(str1, str2, algorithm || FUZZY_DEFAULT_ALGORITHM));
}

/**
 * Creates a results sheet with the fuzzy match results
 */
function createResultsSheet(matches, config) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const timestamp = Utilities.formatDate(new Date(), userTimeZone_(), 'yyyy-MM-dd_HH-mm-ss');
    const sheetName = `FuzzyMerge_Results_${timestamp}`;

    // Replacing an existing sheet of the same name destroys it, so it is
    // confirmed by name and row count first.
    const existingSheet = spreadsheet.getSheetByName(sheetName);
    if (existingSheet) {
      const confirmation = dataOpsConfirmDestructive_(
        'Replace results sheet',
        'A sheet with this name already exists and will be deleted and rebuilt:',
        [{ name: sheetName, rows: Math.max(0, existingSheet.getLastRow() - 1) }]
      );
      if (!confirmation.proceed) {
        return { success: false, cancelled: true, error: confirmation.message };
      }
      spreadsheet.deleteSheet(existingSheet);
    }

    // Create new results sheet
    const resultsSheet = spreadsheet.insertSheet(sheetName);

    // Undo for a sheet this add-on created is exact: remove the sheet again.
    const snapshot = dataOpsSaveSnapshot_('Fuzzy match results', [{
      kind: 'createdSheet',
      sheetName: sheetName
    }]);

    // Set up headers
    const headers = [
      'Source Value',
      'Source Row',
      'Target Value',
      'Target Row',
      'Similarity Score',
      'Match Status'
    ];

    resultsSheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    resultsSheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');

    // Add match data
    if (matches.length > 0) {
      const data = matches.map(match => [
        match.sourceValue,
        match.sourceRow,
        match.targetValue || 'No match',
        match.targetRow || '',
        match.score + '%',
        match.accepted ? 'Matched' : 'No match'
      ]);

      const dataRange = resultsSheet.getRange(2, 1, data.length, headers.length);
      dataRange.setValues(data);

      // Color code the results in a single batched write instead of one call per row
      const backgrounds = matches.map(match => {
        let color = null; // null leaves the existing background untouched
        if (match.accepted) {
          if (match.score >= 90) {
            color = '#d4edda'; // Green for high confidence
          } else if (match.score >= 70) {
            color = '#fff3cd'; // Yellow for medium confidence
          }
        } else {
          color = '#f8d7da'; // Red for no match
        }
        return headers.map(() => color);
      });
      dataRange.setBackgrounds(backgrounds);
    }

    // Add summary
    const summaryStartRow = matches.length + 4;
    resultsSheet.getRange(summaryStartRow, 1).setValue('Summary:').setFontWeight('bold');
    resultsSheet.getRange(summaryStartRow + 1, 1, 4, 2).setValues([
      ['Total Source Rows:', matches.length],
      ['Matched Rows:', matches.filter(m => m.accepted).length],
      ['Unmatched Rows:', matches.filter(m => !m.accepted).length],
      ['Threshold Used:', config.threshold + '%']
    ]);

    // Auto-resize columns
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
      error: error.toString()
    };
  }
}

/**
 * Reads an entire sheet's values in one API call. Returns an empty array for an empty sheet.
 */
function readSheetValues_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();

  if (lastRow === 0 || lastColumn === 0) {
    return [];
  }

  return sheet.getRange(1, 1, lastRow, lastColumn).getValues();
}

/**
 * Reads a single cell out of a pre-fetched 2D value array using 1-based row/column indexes
 */
function cellFromValues_(values, row, column) {
  if (!row || !column) {
    return '';
  }

  const rowValues = values[row - 1];
  if (!rowValues) {
    return '';
  }

  const value = rowValues[column - 1];
  return value === undefined || value === null ? '' : value;
}

/**
 * Performs the complete merge operation
 */
function executeMerge(config, matches) {
  try {
    const {
      sourceSheet,
      targetSheet,
      includeSourceColumns = [],
      includeTargetColumns = []
    } = config;

    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sourceSheetObj = spreadsheet.getSheetByName(sourceSheet);
    const targetSheetObj = spreadsheet.getSheetByName(targetSheet);

    if (!sourceSheetObj || !targetSheetObj) {
      throw new Error('Source or target sheet not found');
    }

    // Create merged results sheet
    const timestamp = Utilities.formatDate(new Date(), userTimeZone_(), 'yyyy-MM-dd_HH-mm-ss');
    const mergedSheetName = `FuzzyMerge_Data_${timestamp}`;
    const mergedSheet = spreadsheet.insertSheet(mergedSheetName);

    // The merge writes to a brand new sheet, so undo is exact: delete it again.
    const snapshot = dataOpsSaveSnapshot_('Fuzzy merge output', [{
      kind: 'createdSheet',
      sheetName: mergedSheetName
    }]);

    // Get source and target headers
    const sourceHeaders = getColumnHeaders(sourceSheet);
    const targetHeaders = getColumnHeaders(targetSheet);

    // Build merged headers
    const mergedHeaders = ['Match Score'];
    includeSourceColumns.forEach(colIndex => {
      mergedHeaders.push(`Source_${sourceHeaders[colIndex].name}`);
    });
    includeTargetColumns.forEach(colIndex => {
      mergedHeaders.push(`Target_${targetHeaders[colIndex].name}`);
    });

    // Set headers
    mergedSheet.getRange(1, 1, 1, mergedHeaders.length).setValues([mergedHeaders]);
    mergedSheet.getRange(1, 1, 1, mergedHeaders.length).setFontWeight('bold');

    // Batch-read both sheets once instead of one getValue() per match per column
    const sourceValues = readSheetValues_(sourceSheetObj);
    const targetValues = readSheetValues_(targetSheetObj);

    // Build merged data
    const mergedData = [];
    const acceptedMatches = matches.filter(m => m.accepted);

    acceptedMatches.forEach(match => {
      const row = [match.score + '%'];

      // Add source columns
      includeSourceColumns.forEach(colIndex => {
        row.push(cellFromValues_(sourceValues, match.sourceRow, colIndex + 1));
      });

      // Add target columns
      includeTargetColumns.forEach(colIndex => {
        row.push(cellFromValues_(targetValues, match.targetRow, colIndex + 1));
      });

      mergedData.push(row);
    });

    // Write merged data
    if (mergedData.length > 0) {
      mergedSheet.getRange(2, 1, mergedData.length, mergedHeaders.length).setValues(mergedData);
    }

    // Auto-resize columns
    mergedSheet.autoResizeColumns(1, mergedHeaders.length);

    return {
      success: true,
      sheetName: mergedSheetName,
      undoId: snapshot.saved ? snapshot.id : '',
      undoAvailable: snapshot.saved === true,
      undoUnavailableReason: snapshot.saved ? '' : snapshot.reason,
      message: `Merged data created in sheet: ${mergedSheetName}`,
      mergedRows: mergedData.length
    };

  } catch (error) {
    return {
      success: false,
      error: error.toString()
    };
  }
}

/**
 * Helper function to include HTML files
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * The timezone the user is actually looking at.
 *
 * Session.getScriptTimeZone() returns whatever the manifest pins, which is one
 * fixed zone for everyone. Rendering a date with it shows the wrong time to
 * every user outside that zone, and near midnight the wrong DAY — a wrong
 * invoice date, a wrong due date. The spreadsheet's own timezone is the one the
 * user set and the one the sheet displays, so dates are rendered in that.
 *
 * The script zone is used only where there is no active spreadsheet at all (an
 * installable trigger, an API execution), because nothing better exists there.
 */
function userTimeZone_() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) return ss.getSpreadsheetTimeZone();
  } catch (error) {
    // no active spreadsheet; fall back below
  }
  return Session.getScriptTimeZone();
}
