const BACK_SLASH_CODE = "\\".charCodeAt(0);
const NEW_LINE_CODE = "\n".charCodeAt(0);
const CARRIAGE_RETURN_CODE = "\r".charCodeAt(0);
const DOUBLE_QUOTE_ESCAPE_RE = /["\\\r\n]/;
const SINGLE_QUOTE_ESCAPE_RE = /['\\\r\n]/;

/** @internal */
export function escapeForWithinString(str: string, quoteKind: string) {
  let i = 0;
  if (quoteKind === `"`) {
    i = str.search(DOUBLE_QUOTE_ESCAPE_RE);
    if (i === -1) {
      return str;
    }
  } else if (quoteKind === "'") {
    i = str.search(SINGLE_QUOTE_ESCAPE_RE);
    if (i === -1) {
      return str;
    }
  }

  const quoteCode = quoteKind.charCodeAt(0);
  let result = "";
  let lastSliceIndex = 0;

  for (; i < str.length; i++) {
    const charCode = str.charCodeAt(i);
    if (charCode === quoteCode || charCode === BACK_SLASH_CODE) {
      result += str.slice(lastSliceIndex, i) + "\\";
      lastSliceIndex = i;
    } else if (charCode === CARRIAGE_RETURN_CODE) {
      if (i + 1 < str.length && str.charCodeAt(i + 1) === NEW_LINE_CODE) {
        result += str.slice(lastSliceIndex, i) + "\\r\\n\\";
        i++; // skip the \r
        lastSliceIndex = i;
      } else {
        result += str.slice(lastSliceIndex, i) + "\\r";
        lastSliceIndex = i + 1;
      }
    } else if (charCode === NEW_LINE_CODE) {
      result += str.slice(lastSliceIndex, i) + "\\n\\";
      lastSliceIndex = i;
    }
  }

  if (result.length === 0) {
    return str;
  }
  return lastSliceIndex < str.length ? result + str.slice(lastSliceIndex) : result;
}

/** @internal */
export function getStringFromStrOrFunc(strOrFunc: string | (() => string)) {
  return typeof strOrFunc === "function" ? strOrFunc() : strOrFunc;
}
