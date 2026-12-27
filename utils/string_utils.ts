const BACK_SLASH_CODE = "\\".charCodeAt(0);
const NEW_LINE_CODE = "\n".charCodeAt(0);
const CARRIAGE_RETURN_CODE = "\r".charCodeAt(0);
const DOUBLE_QUOTE_CODE = `"`.charCodeAt(0);
const SINGLE_QUOTE_CODE = "'".charCodeAt(0);
const DOUBLE_QUOTE_ESCAPE_RE = /["\\\r\n]/g;
const SINGLE_QUOTE_ESCAPE_RE = /['\\\r\n]/g;
const ESCAPE_RE_MIN_LENGTH = 24;

let lastEscapedFirstNewLineIndex = -1;

/** @internal */
export function getLastEscapedFirstNewLineIndex() {
  return lastEscapedFirstNewLineIndex;
}

/** @internal */
export function escapeForWithinString(str: string, quoteKind: string) {
  lastEscapedFirstNewLineIndex = -1;
  const len = str.length;
  if (len === 0) {
    return str;
  }

  let i = 0;
  let quoteCode: number;

  if (quoteKind === `"`) {
    quoteCode = DOUBLE_QUOTE_CODE;
    if (len >= ESCAPE_RE_MIN_LENGTH) {
      DOUBLE_QUOTE_ESCAPE_RE.lastIndex = 0;
      if (!DOUBLE_QUOTE_ESCAPE_RE.test(str)) {
        return str;
      }
      i = DOUBLE_QUOTE_ESCAPE_RE.lastIndex - 1;
    } else {
      i = findFirstEscapableShort(str, DOUBLE_QUOTE_CODE);
      if (i === -1) {
        return str;
      }
    }
  } else if (quoteKind === "'") {
    quoteCode = SINGLE_QUOTE_CODE;
    if (len >= ESCAPE_RE_MIN_LENGTH) {
      SINGLE_QUOTE_ESCAPE_RE.lastIndex = 0;
      if (!SINGLE_QUOTE_ESCAPE_RE.test(str)) {
        return str;
      }
      i = SINGLE_QUOTE_ESCAPE_RE.lastIndex - 1;
    } else {
      i = findFirstEscapableShort(str, SINGLE_QUOTE_CODE);
      if (i === -1) {
        return str;
      }
    }
  } else {
    quoteCode = quoteKind.charCodeAt(0);
  }

  const maxSpecialCode = quoteCode > BACK_SLASH_CODE ? quoteCode : BACK_SLASH_CODE;
  let result = "";
  let lastSliceIndex = 0;

  for (; i < len; i++) {
    const charCode = str.charCodeAt(i);
    if (charCode > maxSpecialCode) {
      continue;
    }
    if (charCode === quoteCode || charCode === BACK_SLASH_CODE) {
      if (i > lastSliceIndex) {
        result += str.slice(lastSliceIndex, i);
      }
      result += "\\";
      lastSliceIndex = i;
    } else if (charCode === CARRIAGE_RETURN_CODE) {
      if (i > lastSliceIndex) {
        result += str.slice(lastSliceIndex, i);
      }
      if (i + 1 < len && str.charCodeAt(i + 1) === NEW_LINE_CODE) {
        result += "\\r\\n\\";
        if (lastEscapedFirstNewLineIndex === -1) {
          lastEscapedFirstNewLineIndex = result.length;
        }
        i++; // skip the \n (included via lastSliceIndex)
        lastSliceIndex = i;
      } else {
        result += "\\r";
        lastSliceIndex = i + 1;
      }
    } else if (charCode === NEW_LINE_CODE) {
      if (i > lastSliceIndex) {
        result += str.slice(lastSliceIndex, i);
      }
      result += "\\n\\";
      if (lastEscapedFirstNewLineIndex === -1) {
        lastEscapedFirstNewLineIndex = result.length;
      }
      lastSliceIndex = i;
    }
  }

  if (result.length === 0) {
    return str;
  }
  return lastSliceIndex < len ? result + str.slice(lastSliceIndex) : result;
}

/** @internal */
export function getStringFromStrOrFunc(strOrFunc: string | (() => string)) {
  return typeof strOrFunc === "function" ? strOrFunc() : strOrFunc;
}

function findFirstEscapableShort(str: string, quoteCode: number) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c > BACK_SLASH_CODE) {
      continue;
    }
    if (c === quoteCode || c === BACK_SLASH_CODE || c === NEW_LINE_CODE || c === CARRIAGE_RETURN_CODE) {
      return i;
    }
  }
  return -1;
}
