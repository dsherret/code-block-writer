/** @internal */
export function escapeForWithinString(str: string, quoteKind: string) {
  let result = "";
  // todo: reduce appends (don't go char by char)
  for (let i = 0; i < str.length; i++) {
    if (str[i] === quoteKind) {
      result += "\\";
    } else if (str[i] === "\r") {
      if (str[i + 1] === "\n") {
        result += "\\r\\n\\";
        i++; // skip the \r
      } else {
        result += "\\r";
        continue;
      }
    } else if (str[i] === "\n") {
      result += "\\n\\";
    } else if (str[i] === "\\") {
      result += "\\";
    }
    result += str[i];
  }
  return result;
}

/** @internal */
export function getStringFromStrOrFunc(strOrFunc: string | (() => string)) {
  return typeof strOrFunc === "function" ? strOrFunc() : strOrFunc;
}
