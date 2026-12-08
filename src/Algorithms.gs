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
 *
 * Values are compared after normalisation (case, accents, punctuation and
 * spacing are ignored). The matcher prepares every value once (fuzzyPrepare_)
 * and compares prepared values, so a large match does not normalise the same
 * text millions of times. Levenshtein, token sort and Jaro-Winkler also skip a
 * pair as soon as it provably cannot reach the threshold; the skipped pairs
 * would have scored below it, so the result is the same as comparing them all.
 */

var FUZZY_DEFAULT_ALGORITHM = 'levenshtein';
// Jaro-Winkler weights the first characters; 0.1 over at most 4 is the standard.
var FUZZY_WINKLER_SCALE = 0.1;
var FUZZY_WINKLER_MAX_PREFIX = 4;
// Buckets of the character count used to skip hopeless pairs.
var FUZZY_SIGNATURE_SIZE = 64;

// Distance rows reused between comparisons.
var fuzzyPreviousRow_ = [];
var fuzzyCurrentRow_ = [];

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
        bestFor: 'Reordered words where extra words should still cost something ("Smith, John" and "John Smith")'
      }
    ]
  };
}

/**
 * True for an algorithm id the sidebar offers.
 */
function fuzzyIsAlgorithm_(algorithm) {
  return algorithm === 'levenshtein' || algorithm === 'jaroWinkler' ||
    algorithm === 'tokenSet' || algorithm === 'tokenSort';
}

/**
 * Case-folded, accent-folded, punctuation-stripped, single-spaced. Applied
 * before every metric so they are compared on the same footing. Accents are
 * removed first, otherwise the combining mark of "é" would count as
 * punctuation and split "José" into "jos" and "e".
 */
function fuzzyNormalise_(value) {
  var text = String(value === null || value === undefined ? '' : value);
  try {
    text = text.normalize('NFD');
  } catch (error) {
    // normalize() is always available in V8; keep the text as it is otherwise
  }
  return text
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[‘’“”]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * A value prepared once for comparisons: its normalised text, words, the words
 * sorted, and character counts for skipping hopeless pairs. rowIndex is carried
 * along for the matcher.
 */
function fuzzyPrepare_(value, rowIndex) {
  var key = fuzzyNormalise_(value);
  var tokens = key ? key.split(' ') : [];
  var set = {};
  var signature = [];
  var i;

  for (i = 0; i < FUZZY_SIGNATURE_SIZE; i++) signature.push(0);
  for (i = 0; i < tokens.length; i++) set[tokens[i]] = true;
  for (i = 0; i < key.length; i++) signature[key.charCodeAt(i) % FUZZY_SIGNATURE_SIZE]++;

  return {
    value: value,
    rowIndex: rowIndex,
    key: key,
    tokens: tokens,
    tokenSet: set,
    tokenCount: Object.keys(set).length,
    sortedKey: tokens.length > 1 ? tokens.slice().sort().join(' ') : key,
    signature: signature
  };
}

/**
 * Largest edit distance whose (rounded) score can still reach minScore.
 */
function fuzzyMaxDistance_(maxLength, minScore) {
  return minScore > 0 ? Math.floor((maxLength * (100.5 - minScore)) / 100) : maxLength;
}

/**
 * Levenshtein distance with two reused rows; stops early and returns
 * maxDistance + 1 as soon as the distance must exceed maxDistance.
 * An n x m matrix on long addresses is what makes a large match run out of memory.
 */
function fuzzyLevenshteinDistance_(a, b, maxDistance) {
  if (a.length < b.length) {
    var swapped = a;
    a = b;
    b = swapped;
  }
  if (a.length - b.length > maxDistance) return maxDistance + 1;

  var previous = fuzzyPreviousRow_;
  var current = fuzzyCurrentRow_;
  var i;
  var j;

  for (j = 0; j <= b.length; j++) previous[j] = j;

  for (i = 1; i <= a.length; i++) {
    current[0] = i;
    var rowMinimum = i;
    var code = a.charCodeAt(i - 1);
    for (j = 1; j <= b.length; j++) {
      var cost = code === b.charCodeAt(j - 1) ? 0 : 1;
      var value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current[j] = value;
      if (value < rowMinimum) rowMinimum = value;
    }
    if (rowMinimum > maxDistance) return maxDistance + 1;
    var swap = previous;
    previous = current;
    current = swap;
  }

  return previous[b.length];
}

/**
 * Levenshtein similarity (0-100, rounded) as a percentage of the longer
 * string; 0 when it would be below minScore.
 */
function fuzzyLevenshtein_(a, b, minScore) {
  if (a === b) return 100;
  if (!a.length || !b.length) return 0;

  var longest = Math.max(a.length, b.length);
  var maxDistance = fuzzyMaxDistance_(longest, minScore || 0);
  var distance = fuzzyLevenshteinDistance_(a, b, maxDistance);
  if (distance > maxDistance) return 0;
  return Math.round(((longest - distance) / longest) * 100);
}

/**
 * True when the edit distance of two prepared values is certainly above
 * maxDistance: the lengths differ too much, or the character counts differ by
 * more than every edit could repair (an edit changes the counts by at most 2).
 */
function fuzzyHopeless_(a, b, maxDistance) {
  if (Math.abs(a.key.length - b.key.length) > maxDistance) return true;
  var limit = 2 * maxDistance;
  var difference = 0;
  for (var i = 0; i < FUZZY_SIGNATURE_SIZE && difference <= limit; i++) {
    var delta = a.signature[i] - b.signature[i];
    difference += delta < 0 ? -delta : delta;
  }
  return difference > limit;
}

/**
 * Jaro similarity, then Winkler's bonus for a shared prefix. Returns 0-100
 * unrounded.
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
 * Highest Jaro-Winkler score two prepared values could reach, from the number
 * of characters they share (a match needs the same character on both sides).
 */
function fuzzyJaroCeiling_(a, b) {
  var common = 0;
  for (var i = 0; i < FUZZY_SIGNATURE_SIZE; i++) {
    common += Math.min(a.signature[i], b.signature[i]);
  }
  var jaro = (common / a.key.length + common / b.key.length + 1) / 3;
  return (jaro + FUZZY_WINKLER_MAX_PREFIX * FUZZY_WINKLER_SCALE * (1 - jaro)) * 100;
}

/**
 * Token set: the shared words as a proportion of all distinct words (sets of words, with
 * how many each holds). Word order and repeats do not count.
 */
function fuzzyTokenSetOf_(inA, countA, inB, countB) {
  var shared = 0;
  var key;

  for (key in inA) {
    if (Object.prototype.hasOwnProperty.call(inA, key) && inB[key]) shared++;
  }

  var total = countA + countB - shared;
  return total === 0 ? 0 : (shared / total) * 100;
}

/**
 * Scores two prepared values with the chosen algorithm. Returns an integer
 * 0-100. With minScore above 0 a pair that certainly scores below it returns
 * 0 without being computed in full, so a pair that returns a score is exact.
 */
function fuzzyScorePrepared_(a, b, algorithm, minScore) {
  var floor = minScore || 0;

  if (!a.key && !b.key) return 0;
  if (a.key === b.key) return 100;
  if (!a.key || !b.key) return 0;

  if (algorithm === 'jaroWinkler') {
    if (floor > 0 && fuzzyJaroCeiling_(a, b) + 0.5 < floor) return 0;
    return Math.round(fuzzyJaroWinkler_(a.key, b.key));
  }

  if (algorithm === 'tokenSet') {
    return Math.round(fuzzyTokenSetOf_(a.tokenSet, a.tokenCount, b.tokenSet, b.tokenCount));
  }

  var left = a.key;
  var right = b.key;
  if (algorithm === 'tokenSort') {
    left = a.sortedKey;
    right = b.sortedKey;
    if (left === right) return 100;
  }

  if (floor > 0 && fuzzyHopeless_(a, b, fuzzyMaxDistance_(Math.max(left.length, right.length), floor))) {
    return 0;
  }
  return fuzzyLevenshtein_(left, right, floor);
}

/**
 * Scores one pair with the chosen algorithm. Returns 0-100 (rounded).
 */
function fuzzyScore_(value1, value2, algorithm) {
  return fuzzyScorePrepared_(fuzzyPrepare_(value1, 0), fuzzyPrepare_(value2, 0), algorithm || FUZZY_DEFAULT_ALGORITHM, 0);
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
        score: fuzzyScore_(left, right, options[i].id)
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
    return { success: false, error: error.message || String(error) };
  }
}
