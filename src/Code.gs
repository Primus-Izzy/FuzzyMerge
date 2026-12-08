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
    .createAddonMenu('FuzzyMerge')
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
      maxResults = 500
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
        const score = calculateSimilarity(sourceItem.value, targetItem.value);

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
 * Calculates similarity between two strings using a simple algorithm
 * This is a basic implementation - in production, you might want to use more sophisticated algorithms
 */
function calculateSimilarity(str1, str2) {
  if (!str1 || !str2) return 0;

  const s1 = str1.toLowerCase().trim();
  const s2 = str2.toLowerCase().trim();

  if (s1 === s2) return 100;

  // Calculate Levenshtein distance
  const matrix = [];
  const len1 = s1.length;
  const len2 = s2.length;

  if (len1 === 0) return len2 === 0 ? 100 : 0;
  if (len2 === 0) return 0;

  // Initialize matrix
  for (let i = 0; i <= len1; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= len2; j++) {
    matrix[0][j] = j;
  }

  // Fill matrix
  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = s1.charAt(i - 1) === s2.charAt(j - 1) ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,      // deletion
        matrix[i][j - 1] + 1,      // insertion
        matrix[i - 1][j - 1] + cost // substitution
      );
    }
  }

  const distance = matrix[len1][len2];
  const maxLength = Math.max(len1, len2);

  return Math.round(((maxLength - distance) / maxLength) * 100);
}

/**
 * Creates a results sheet with the fuzzy match results
 */
function createResultsSheet(matches, config) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HH-mm-ss');
    const sheetName = `FuzzyMerge_Results_${timestamp}`;

    // Delete sheet if it already exists
    const existingSheet = spreadsheet.getSheetByName(sheetName);
    if (existingSheet) {
      spreadsheet.deleteSheet(existingSheet);
    }

    // Create new results sheet
    const resultsSheet = spreadsheet.insertSheet(sheetName);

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

      resultsSheet.getRange(2, 1, data.length, headers.length).setValues(data);

      // Color code the results
      const range = resultsSheet.getRange(2, 1, data.length, headers.length);
      matches.forEach((match, index) => {
        const rowRange = resultsSheet.getRange(index + 2, 1, 1, headers.length);
        if (match.accepted) {
          if (match.score >= 90) {
            rowRange.setBackground('#d4edda'); // Green for high confidence
          } else if (match.score >= 70) {
            rowRange.setBackground('#fff3cd'); // Yellow for medium confidence
          }
        } else {
          rowRange.setBackground('#f8d7da'); // Red for no match
        }
      });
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
    const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HH-mm-ss');
    const mergedSheetName = `FuzzyMerge_Data_${timestamp}`;
    const mergedSheet = spreadsheet.insertSheet(mergedSheetName);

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

    // Build merged data
    const mergedData = [];
    const acceptedMatches = matches.filter(m => m.accepted);

    acceptedMatches.forEach(match => {
      const row = [match.score + '%'];

      // Add source columns
      includeSourceColumns.forEach(colIndex => {
        const value = sourceSheetObj.getRange(match.sourceRow, colIndex + 1).getValue();
        row.push(value);
      });

      // Add target columns
      includeTargetColumns.forEach(colIndex => {
        const value = targetSheetObj.getRange(match.targetRow, colIndex + 1).getValue();
        row.push(value);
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