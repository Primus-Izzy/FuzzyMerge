/**
 * FuzzyMerge — the similarity metrics the user chooses between.
 *
 * One metric does not suit names, addresses and SKUs equally, so the choice is
 * the user's and each option says what it is good at:
 *
 *   Levenshtein   edit distance. Good for typos and OCR slips in short codes
 *                 and SKUs. Punished heavily by a word that moved.
 *   Jaro-Winkler  favours strings that agree at the start. The usual choice for
 *                 person names, where surnames get truncated or misspelt late.
 *   Token set     compares the SET of words, ignoring order and repeats. The
 *                 usual choice for addresses and company names, where
 *                 "Ikeja Lagos Nigeria" and "Nigeria, Lagos, Ikeja" are the
 *                 same place.
 *   Token sort    words sorted then compared as one string. Between the two:
 *                 order-insensitive but still sensitive to extra words.
 *
 * Every metric returns 0-100 and is symmetric except Jaro-Winkler's prefix
 * bonus, which is symmetric too because the common prefix is.
 */

var FUZZY_DEFAULT_ALGORITHM = 'levenshtein';
// Jaro-Winkler weights the first characters; 0.1 over at most 4 is the standard.
var FUZZY_WINKLER_SCALE = 0.1;
var FUZZY_WINKLER_MAX_PREFIX = 4;

/**
 * The algorithms the sidebar offers. Zero-argument and never throws.
 */
function getMatchAlgorithms() {
  return {
    success: true,
    defaultAlgorithm: FUZZY_DEFAULT_ALGORITHM,
    algorithms: [
      {
        id: 'levenshtein',
        name: 'Levenshtein (edit distance)',
        bestFor: 'SKUs, reference codes, short fields with typos'
      },
      {
        id: 'jaroWinkler',
        name: 'Jaro-Winkler',
        bestFor: 'People and business names, where the start matters most'
      },
      {
        id: 'tokenSet',
        name: 'Token set',
        bestFor: 'Addresses and long names, where word order varies'
      },
      {
        id: 'tokenSort',
        name: 'Token sort',
        bestFor: 'Reordered words where extra words should still cost something'
      }
    ]
  };
}

/**
 * Case-folded, punctuation-stripped, single-spaced. Applied before every
 * metric so they are compared on the same footing.
 */
function fuzzyNormalise_(value) {
  return String(value === null || value === undefined ? '' : value)
    .toLowerCase()
    .replace(/[‘’“”]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function fuzzyTokens_(value) {
  var normalised = fuzzyNormalise_(value);
  return normalised ? normalised.split(' ') : [];
}

/**
 * Levenshtein similarity as a percentage of the longer string.
 * Uses two rows rather than a full matrix: an n x m matrix on long addresses is
 * what makes a large match run out of memory.
 */
function fuzzyLevenshtein_(a, b) {
  if (a === b) return 100;
  if (!a.length || !b.length) return 0;

  var previous = [];
  var current = [];
  var i;
  var j;

  for (j = 0; j <= b.length; j++) previous[j] = j;

  for (i = 1; i <= a.length; i++) {
    current[0] = i;
    for (j = 1; j <= b.length; j++) {
      var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    for (j = 0; j <= b.length; j++) previous[j] = current[j];
  }

  var distance = previous[b.length];
  var longest = Math.max(a.length, b.length);
  return ((longest - distance) / longest) * 100;
}

/**
 * Jaro similarity, then Winkler's bonus for a shared prefix.
 */
function fuzzyJaroWinkler_(a, b) {
  if (a === b) return 100;
  if (!a.length || !b.length) return 0;

  var window = Math.floor(Math.max(a.length, b.length) / 2) - 1;
  if (window < 0) window = 0;

  var aFlags = [];
  var bFlags = [];
  var matches = 0;
  var i;
  var j;

  for (i = 0; i < a.length; i++) {
    var start = Math.max(0, i - window);
    var end = Math.min(i + window + 1, b.length);
    for (j = start; j < end; j++) {
      if (bFlags[j]) continue;
      if (a.charAt(i) !== b.charAt(j)) continue;
      aFlags[i] = true;
      bFlags[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  var transpositions = 0;
  var k = 0;
  for (i = 0; i < a.length; i++) {
    if (!aFlags[i]) continue;
    while (!bFlags[k]) k++;
    if (a.charAt(i) !== b.charAt(k)) transpositions++;
    k++;
  }
  transpositions = transpositions / 2;

  var jaro = (matches / a.length + matches / b.length + (matches - transpositions) / matches) / 3;

  var prefix = 0;
  var limit = Math.min(FUZZY_WINKLER_MAX_PREFIX, Math.min(a.length, b.length));
  for (i = 0; i < limit; i++) {
    if (a.charAt(i) !== b.charAt(i)) break;
    prefix++;
  }

  return (jaro + prefix * FUZZY_WINKLER_SCALE * (1 - jaro)) * 100;
}

/**
 * Token set: the shared words as a proportion of all distinct words.
 * Word order and repeats do not count.
 */
function fuzzyTokenSet_(aTokens, bTokens) {
  if (!aTokens.length && !bTokens.length) return 100;
  if (!aTokens.length || !bTokens.length) return 0;

  var inA = {};
  var inB = {};
  var i;

  for (i = 0; i < aTokens.length; i++) inA[aTokens[i]] = true;
  for (i = 0; i < bTokens.length; i++) inB[bTokens[i]] = true;

  var shared = 0;
  var total = 0;
  var key;

  for (key in inA) {
    if (!Object.prototype.hasOwnProperty.call(inA, key)) continue;
    total++;
    if (inB[key]) shared++;
  }
  for (key in inB) {
    if (!Object.prototype.hasOwnProperty.call(inB, key)) continue;
    if (!inA[key]) total++;
  }

  return total === 0 ? 0 : (shared / total) * 100;
}

/**
 * Token sort: words sorted, rejoined, then compared by edit distance.
 */
function fuzzyTokenSort_(aTokens, bTokens) {
  var a = aTokens.slice().sort().join(' ');
  var b = bTokens.slice().sort().join(' ');
  return fuzzyLevenshtein_(a, b);
}

/**
 * Scores one pair with the chosen algorithm. Returns 0-100.
 */
function fuzzyScore_(value1, value2, algorithm) {
  var a = fuzzyNormalise_(value1);
  var b = fuzzyNormalise_(value2);

  if (!a && !b) return 0;
  if (a === b) return 100;
  if (!a || !b) return 0;

  if (algorithm === 'jaroWinkler') return fuzzyJaroWinkler_(a, b);
  if (algorithm === 'tokenSet') return fuzzyTokenSet_(a.split(' '), b.split(' '));
  if (algorithm === 'tokenSort') return fuzzyTokenSort_(a.split(' '), b.split(' '));
  return fuzzyLevenshtein_(a, b);
}

/**
 * Scores one pair against every algorithm — used by the sidebar's comparison
 * box so the user can see which metric suits their data before committing.
 */
function compareAlgorithms(request) {
  try {
    var left = request && request.left !== undefined ? request.left : '';
    var right = request && request.right !== undefined ? request.right : '';

    if (!String(left).trim() || !String(right).trim()) {
      return { success: false, error: 'Enter two values to compare.' };
    }

    var options = getMatchAlgorithms().algorithms;
    var scores = [];
    for (var i = 0; i < options.length; i++) {
      scores.push({
        id: options[i].id,
        name: options[i].name,
        score: Math.round(fuzzyScore_(left, right, options[i].id))
      });
    }

    return {
      success: true,
      left: String(left),
      right: String(right),
      normalisedLeft: fuzzyNormalise_(left),
      normalisedRight: fuzzyNormalise_(right),
      scores: scores
    };

  } catch (error) {
    return { success: false, error: error.toString() };
  }
}
