import { escapeForWithinString, getStringFromStrOrFunc } from "./utils/string_utils.ts";

/** @internal */
enum CommentChar {
  Line,
  Star,
  StarJustOpened,
}

/** @internal */
enum PendingSlash {
  None,
  NonRegex,
  Regex,
  RegexExceptGreaterThan,
}

/**
 * Options for the writer.
 */
export interface Options {
  /**
   * Newline character.
   * @remarks Defaults to \n.
   */
  newLine: "\n" | "\r\n";
  /**
   * Number of spaces to indent when `useTabs` is false.
   * @remarks Defaults to 4.
   */
  indentNumberOfSpaces: number;
  /**
   * Whether to use tabs (true) or spaces (false).
   * @remarks Defaults to false.
   */
  useTabs: boolean;
  /**
   * Whether to use a single quote (true) or double quote (false).
   * @remarks Defaults to false.
   */
  useSingleQuote: boolean;
}

// Using the char codes is a performance improvement (about 5.5% faster when writing because it eliminates additional string allocations).
const CHARS = {
  BACK_SLASH: "\\".charCodeAt(0),
  FORWARD_SLASH: "/".charCodeAt(0),
  NEW_LINE: "\n".charCodeAt(0),
  CARRIAGE_RETURN: "\r".charCodeAt(0),
  ASTERISK: "*".charCodeAt(0),
  DOUBLE_QUOTE: "\"".charCodeAt(0),
  SINGLE_QUOTE: "'".charCodeAt(0),
  BACK_TICK: "`".charCodeAt(0),
  OPEN_BRACE: "{".charCodeAt(0),
  CLOSE_BRACE: "}".charCodeAt(0),
  OPEN_BRACKET: "[".charCodeAt(0),
  CLOSE_BRACKET: "]".charCodeAt(0),
  DOLLAR_SIGN: "$".charCodeAt(0),
  SPACE: " ".charCodeAt(0),
  TAB: "\t".charCodeAt(0),
};
const IS_TOP_LEVEL_CHAR = new Uint8Array(CHARS.BACK_TICK + 1);
IS_TOP_LEVEL_CHAR[CHARS.FORWARD_SLASH] = 1;
IS_TOP_LEVEL_CHAR[CHARS.DOUBLE_QUOTE] = 1;
IS_TOP_LEVEL_CHAR[CHARS.SINGLE_QUOTE] = 1;
IS_TOP_LEVEL_CHAR[CHARS.BACK_TICK] = 1;

const IS_TEMPLATE_EXPR_CHAR = new Uint8Array(CHARS.CLOSE_BRACE + 1);
IS_TEMPLATE_EXPR_CHAR[CHARS.FORWARD_SLASH] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.DOUBLE_QUOTE] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.SINGLE_QUOTE] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.BACK_TICK] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.OPEN_BRACE] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.CLOSE_BRACE] = 1;

const TOP_LEVEL_CHAR_RE = /["'`/]/;
const TOP_LEVEL_RE_MIN_LENGTH = 32;
const MAX_CHUNK_LENGTH = 4096;
const INDENT_CACHE_MAX_LEVEL = 32;
const SPACE_2_INDENT_CACHE = createIndentCache("  ");
const SPACE_4_INDENT_CACHE = createIndentCache("    ");
const TAB_INDENT_CACHE = createIndentCache("\t");

/**
 * Code writer that assists with formatting and visualizing blocks of JavaScript or TypeScript code.
 */
export default class CodeBlockWriter {
  /** @internal */
  private readonly _indentationText: string;
  /** @internal */
  private readonly _indentationCache: string[] | undefined;
  /** @internal */
  private readonly _newLine: "\n" | "\r\n";
  /** @internal */
  private readonly _useTabs: boolean;
  /** @internal */
  private readonly _quoteChar: string;
  /** @internal */
  private readonly _indentNumberOfSpaces: number;
  /** @internal */
  private _currentIndentation = 0;
  /** @internal */
  private _queuedIndentation: number | undefined = undefined;
  /** @internal */
  private _queuedOnlyIfNotBlock: true | undefined = undefined;
  /** @internal */
  private _skipDequeueOnDeferredNewLine = false;
  /** @internal */
  private _savedIndentationStates: IndentationLevelState[] | undefined = undefined;
  /** @internal */
  private _length = 0;
  /** @internal */
  private _lastCharCode: number | undefined = undefined;
  /** @internal */
  private _trailingNewLines = 0;
  /** @internal */
  private _newLineOnNextWrite = false;
  /** @internal */
  private _currentCommentChar: CommentChar | undefined = undefined;
  /** @internal */
  private _stringCharStack: number[] | undefined = undefined;
  /** @internal */
  private _isInRegEx = false;
  /** @internal */
  private _isInRegExCharClass = false;
  /** @internal */
  private _pendingSlash = PendingSlash.None;
  /** @internal */
  private _blockCommentSlashKind = PendingSlash.None;
  /** @internal */
  private _blockCommentEndPos = -1;
  /** @internal */
  private _lineCommentEndPos = -1;
  /** @internal */
  private _isOnFirstLineOfBlock = true;
  // accumulate small writes into a bounded chunk before pushing to _texts so small writers
  // avoid array/join overhead while large writers avoid O(N^2) ConsString flattening.
  /** @internal */
  private _currentText = "";
  /** @internal */
  private _texts: string[] | undefined = undefined;

  /**
   * Constructor.
   * @param opts - Options for the writer.
   */
  constructor(opts?: Partial<Options>) {
    this._newLine = opts?.newLine || "\n";
    this._useTabs = opts?.useTabs || false;
    const indentNumberOfSpaces = opts?.indentNumberOfSpaces;
    if (indentNumberOfSpaces !== undefined && (!Number.isInteger(indentNumberOfSpaces) || indentNumberOfSpaces < 0)) {
      throw new Error("Passed in indentNumberOfSpaces should be a non-negative integer.");
    }
    this._indentNumberOfSpaces = indentNumberOfSpaces || 4;
    this._indentationCache = getSharedIndentCache(this._useTabs, this._indentNumberOfSpaces);
    this._indentationText = this._indentationCache != null
      ? this._indentationCache[1]
      : getIndentationText(this._useTabs, this._indentNumberOfSpaces);
    this._quoteChar = opts?.useSingleQuote ? "'" : `"`;
  }

  /**
   * Gets the options.
   */
  getOptions(): Options {
    return {
      indentNumberOfSpaces: this._indentNumberOfSpaces,
      newLine: this._newLine,
      useTabs: this._useTabs,
      useSingleQuote: this._quoteChar === "'",
    };
  }

  /**
   * Queues the indentation level for the next lines written.
   * @param indentationLevel - Indentation level to queue.
   */
  queueIndentationLevel(indentationLevel: number): this;
  /**
   * Queues the indentation level for the next lines written using the provided indentation text.
   * @param whitespaceText - Gets the indentation level from the indentation text.
   */
  queueIndentationLevel(whitespaceText: string): this;
  /** @internal */
  queueIndentationLevel(countOrText: string | number): this;
  queueIndentationLevel(countOrText: string | number) {
    const indentationLevel = this._getIndentationLevelFromArg(countOrText);
    this._applyQueuedIndentationForPendingDeferredNewLine();
    this._queuedIndentation = indentationLevel;
    this._queuedOnlyIfNotBlock = undefined;
    this._skipDequeueOnDeferredNewLine = this._newLineOnNextWrite;
    return this;
  }

  /**
   * Writes the text within the provided action with hanging indentation.
   * @param action - Action to perform with hanging indentation.
   */
  hangingIndent(action: () => void): this {
    if (this._queuedIndentation === undefined) {
      const prevIndentation = this._currentIndentation;
      this._queuedIndentation = prevIndentation + 1;
      this._queuedOnlyIfNotBlock = undefined;
      this._skipDequeueOnDeferredNewLine = this._newLineOnNextWrite;
      try {
        action();
      } finally {
        this._currentIndentation = prevIndentation;
        this._queuedIndentation = undefined;
        this._queuedOnlyIfNotBlock = undefined;
        this._skipDequeueOnDeferredNewLine = false;
      }
      return this;
    }
    return this._withResetIndentation(() => {
      this._applyQueuedIndentationForPendingDeferredNewLine();
      this.queueIndentationLevel(this._currentIndentation + 1);
    }, action);
  }

  /**
   * Writes the text within the provided action with hanging indentation unless writing a block.
   * @param action - Action to perform with hanging indentation unless a block is written.
   */
  hangingIndentUnlessBlock(action: () => void): this {
    if (this._queuedIndentation === undefined) {
      const prevIndentation = this._currentIndentation;
      this._queuedIndentation = prevIndentation + 1;
      this._queuedOnlyIfNotBlock = true;
      this._skipDequeueOnDeferredNewLine = this._newLineOnNextWrite;
      try {
        action();
      } finally {
        this._currentIndentation = prevIndentation;
        this._queuedIndentation = undefined;
        this._queuedOnlyIfNotBlock = undefined;
        this._skipDequeueOnDeferredNewLine = false;
      }
      return this;
    }
    return this._withResetIndentation(() => {
      this._applyQueuedIndentationForPendingDeferredNewLine();
      this.queueIndentationLevel(this._currentIndentation + 1);
      this._queuedOnlyIfNotBlock = true;
    }, action);
  }

  /**
   * Sets the current indentation level.
   * @param indentationLevel - Indentation level to be at.
   */
  setIndentationLevel(indentationLevel: number): this;
  /**
   * Sets the current indentation using the provided indentation text.
   * @param whitespaceText - Gets the indentation level from the indentation text.
   */
  setIndentationLevel(whitespaceText: string): this;
  /** @internal */
  setIndentationLevel(countOrText: string | number): this;
  setIndentationLevel(countOrText: string | number) {
    this._currentIndentation = this._getIndentationLevelFromArg(countOrText);
    this._queuedIndentation = undefined;
    this._queuedOnlyIfNotBlock = undefined;
    this._skipDequeueOnDeferredNewLine = false;
    return this;
  }

  /**
   * Sets the indentation level within the provided action and restores the writer's indentation
   * state afterwards.
   * @remarks Restores the writer's state after the action.
   * @param indentationLevel - Indentation level to set.
   * @param action - Action to perform with the indentation.
   */
  withIndentationLevel(indentationLevel: number, action: () => void): this;
  /**
   * Sets the indentation level with the provided indentation text within the provided action
   * and restores the writer's indentation state afterwards.
   * @param whitespaceText - Gets the indentation level from the indentation text.
   * @param action - Action to perform with the indentation.
   */
  withIndentationLevel(whitespaceText: string, action: () => void): this;
  withIndentationLevel(countOrText: string | number, action: () => void) {
    if (this._queuedIndentation === undefined) {
      const nextIndentation = this._getIndentationLevelFromArg(countOrText);
      const prevIndentation = this._currentIndentation;
      this._currentIndentation = nextIndentation;
      try {
        action();
      } finally {
        this._currentIndentation = prevIndentation;
        this._queuedIndentation = undefined;
        this._queuedOnlyIfNotBlock = undefined;
        this._skipDequeueOnDeferredNewLine = false;
      }
      return this;
    }
    return this._withResetIndentation(() => this.setIndentationLevel(countOrText), action);
  }

  /** @internal */
  private _withResetIndentation(setStateAction: () => void, writeAction: () => void) {
    const previousState = this._getIndentationState();
    setStateAction();
    const trackSavedState = previousState.queued != null;
    if (trackSavedState) {
      (this._savedIndentationStates ??= []).push(previousState);
    }
    try {
      writeAction();
    } finally {
      if (trackSavedState) {
        this._savedIndentationStates!.pop();
      }
      this._setIndentationState(previousState);
    }
    return this;
  }

  /**
   * Gets the current indentation level.
   */
  getIndentationLevel(): number {
    return this._currentIndentation;
  }

  /**
   * Writes a block using braces.
   * @param block - Write using the writer within this block.
   */
  block(block?: () => void): this {
    this._newLineIfNewLineOnNextWrite();
    if (this.getLength() > 0 && !this.isLastNewLine()) {
      this.spaceIfLastNot();
    }
    this.inlineBlock(block);
    this._newLineOnNextWrite = true;
    return this;
  }

  /**
   * Writes an inline block with braces.
   * @param block - Write using the writer within this block.
   */
  inlineBlock(block?: () => void): this {
    this._newLineIfNewLineOnNextWrite();
    this.write("{");
    this._indentBlockInternal(block);
    this.newLineIfLastNot().write("}");

    return this;
  }

  /**
   * Indents the code the specified number of times for the current line.
   * @param times - Number of times to indent (defaults to 1).
   */
  indent(times?: number): this;
  /**
   * Indents a block of code.
   * @param block - Block to indent.
   */
  indent(block: () => void): this;
  indent(timesOrBlock: number | (() => void) = 1) {
    if (typeof timesOrBlock === "number") {
      if (timesOrBlock < 0 || !Number.isFinite(timesOrBlock)) {
        throw new RangeError(`Invalid count value: ${timesOrBlock}`);
      }
      const text = this._getRepeatedIndentationText(timesOrBlock);
      if (text.length === 0) {
        return this;
      }
      return this._writeSpacesOrTabs(text);
    } else {
      this._indentBlockInternal(timesOrBlock);
      if (this._length > 0 && !this.isLastNewLine()) {
        this._newLineOnNextWrite = true;
      }
      return this;
    }
  }

  /** @internal */
  private _indentBlockInternal(block?: () => void) {
    if (this._length > 0) {
      this.newLineIfLastNot();
    }
    this._currentIndentation++;
    this._isOnFirstLineOfBlock = true;
    try {
      if (block != null) {
        block();
      }
    } finally {
      this._isOnFirstLineOfBlock = false;
      this._currentIndentation = Math.max(0, this._currentIndentation - 1);
    }
  }

  /**
   * Conditionally writes a line of text.
   * @param condition - Condition to evaluate.
   * @param textFunc - A function that returns a string to write if the condition is true.
   */
  conditionalWriteLine(condition: boolean | undefined, textFunc: () => string): this;
  /**
   * Conditionally writes a line of text.
   * @param condition - Condition to evaluate.
   * @param text - Text to write if the condition is true.
   */
  conditionalWriteLine(condition: boolean | undefined, text: string): this;
  conditionalWriteLine(condition: boolean | undefined, strOrFunc: string | (() => string)) {
    if (condition) {
      this.writeLine(getStringFromStrOrFunc(strOrFunc));
    }

    return this;
  }

  /**
   * Writes a line of text.
   * @param text - String to write.
   */
  writeLine(text: string): this {
    this._newLineIfNewLineOnNextWrite();
    if (this._lastCharCode !== undefined && this._lastCharCode !== CHARS.NEW_LINE) {
      this._baseWriteNewline();
    }
    this._writeIndentingNewLines(text);
    this._baseWriteNewline();

    return this;
  }

  /**
   * Writes a newline if the last written text was not a newline.
   */
  newLineIfLastNot(): this {
    this._newLineIfNewLineOnNextWrite();

    if (!this.isLastNewLine()) {
      this.newLine();
    }

    return this;
  }

  /**
   * Writes a blank line if the last written text was not a blank line.
   */
  blankLineIfLastNot(): this {
    if (!this.isLastBlankLine()) {
      this.blankLine();
    }
    return this;
  }

  /**
   * Writes a blank line if the condition is true.
   * @param condition - Condition to evaluate.
   */
  conditionalBlankLine(condition: boolean | undefined): this {
    if (condition) {
      this.blankLine();
    }
    return this;
  }

  /**
   * Writes a blank line.
   */
  blankLine(): this {
    return this.newLineIfLastNot().newLine();
  }

  /**
   * Writes a newline if the condition is true.
   * @param condition - Condition to evaluate.
   */
  conditionalNewLine(condition: boolean | undefined): this {
    if (condition) {
      this.newLine();
    }
    return this;
  }

  /**
   * Writes a newline.
   */
  newLine(): this {
    this._newLineOnNextWrite = false;
    this._baseWriteNewline();
    return this;
  }

  /**
   * Writes a quote character.
   */
  quote(): this;
  /**
   * Writes text surrounded in quotes.
   * @param text - Text to write.
   */
  quote(text: string): this;
  quote(text?: string) {
    this._newLineIfNewLineOnNextWrite();
    if (text == null) {
      this._writeIndividual(this._quoteChar);
      return this;
    }

    const escaped = escapeForWithinString(text, this._quoteChar);
    const quoteChar = this._quoteChar;
    if (
      (this._stringCharStack === undefined || this._stringCharStack.length === 0)
      && this._currentCommentChar === undefined
      && !this._isInRegEx
      && this._pendingSlash === PendingSlash.None
      && this._lastCharCode !== CHARS.BACK_SLASH
    ) {
      if (this._lastCharCode === undefined || this._lastCharCode === CHARS.NEW_LINE) {
        this._writeIndentation();
      }
      if (escaped === text) {
        this._internalWrite(quoteChar + escaped + quoteChar);
        return this;
      }
      if (
        this._newLine === "\n"
        && this._queuedIndentation === undefined
        && (this._savedIndentationStates === undefined || this._savedIndentationStates.length === 0)
      ) {
        if (this._isOnFirstLineOfBlock && escaped.indexOf("\n") !== -1) {
          this._isOnFirstLineOfBlock = false;
        }
        this._internalWrite(quoteChar + escaped + quoteChar);
        return this;
      }
      let newlineIndex = escaped.indexOf("\n");
      if (newlineIndex === -1) {
        this._internalWrite(quoteChar + escaped + quoteChar);
        return this;
      }
      // multiline escaped string: continuation lines stay inside the quote (no indentation)
      let start = 0;
      this._internalWrite(quoteChar + escaped.slice(0, newlineIndex));
      this._baseWriteNewline();
      start = newlineIndex + 1;
      newlineIndex = escaped.indexOf("\n", start);
      while (newlineIndex !== -1) {
        if (newlineIndex > start) {
          this._internalWrite(escaped.slice(start, newlineIndex));
        }
        this._baseWriteNewline();
        start = newlineIndex + 1;
        newlineIndex = escaped.indexOf("\n", start);
      }
      this._internalWrite(escaped.slice(start) + quoteChar);
      return this;
    }

    this._writeIndentingNewLines(quoteChar + escaped + quoteChar);
    return this;
  }

  /**
   * Writes a space if the last character was not a space.
   */
  spaceIfLastNot(): this {
    this._newLineIfNewLineOnNextWrite();

    if (this._lastCharCode !== CHARS.SPACE) {
      this._writeSpacesOrTabs(" ");
    }

    return this;
  }

  /**
   * Writes a space.
   * @param times - Number of times to write a space.
   */
  space(times = 1): this {
    if (times === 1) {
      return this._writeSpacesOrTabs(" ");
    }
    if (times < 0 || !Number.isFinite(times)) {
      throw new RangeError(`Invalid count value: ${times}`);
    }
    const text = " ".repeat(times);
    if (text.length === 0) {
      return this;
    }
    return this._writeSpacesOrTabs(text);
  }

  /**
   * Writes a tab if the last character was not a tab.
   */
  tabIfLastNot(): this {
    this._newLineIfNewLineOnNextWrite();

    if (this._lastCharCode !== CHARS.TAB) {
      this._writeSpacesOrTabs("\t");
    }

    return this;
  }

  /**
   * Writes a tab.
   * @param times - Number of times to write a tab.
   */
  tab(times = 1): this {
    if (times === 1) {
      return this._writeSpacesOrTabs("\t");
    }
    if (times < 0 || !Number.isFinite(times)) {
      throw new RangeError(`Invalid count value: ${times}`);
    }
    const text = "\t".repeat(times);
    if (text.length === 0) {
      return this;
    }
    return this._writeSpacesOrTabs(text);
  }

  /**
   * Conditionally writes text.
   * @param condition - Condition to evaluate.
   * @param textFunc - A function that returns a string to write if the condition is true.
   */
  conditionalWrite(condition: boolean | undefined, textFunc: () => string): this;
  /**
   * Conditionally writes text.
   * @param condition - Condition to evaluate.
   * @param text - Text to write if the condition is true.
   */
  conditionalWrite(condition: boolean | undefined, text: string): this;
  conditionalWrite(condition: boolean | undefined, textOrFunc: string | (() => string)) {
    if (condition) {
      this.write(getStringFromStrOrFunc(textOrFunc));
    }

    return this;
  }

  /**
   * Writes the provided text.
   * @param text - Text to write.
   */
  write(text: string): this {
    this._newLineIfNewLineOnNextWrite();
    this._writeIndentingNewLines(text);
    return this;
  }

  /**
   * Writes text to exit a comment if in a comment.
   */
  closeComment(): this {
    const commentChar = this._currentCommentChar;

    switch (commentChar) {
      case CommentChar.Line:
        this.newLine();
        break;
      case CommentChar.Star:
      case CommentChar.StarJustOpened:
        this._newLineIfNewLineOnNextWrite();
        if (!this.isLastNewLine()) {
          this.spaceIfLastNot();
        }
        this.write("*/");
        break;
      default: {
        const _assertUndefined: undefined = commentChar;
        break;
      }
    }

    return this;
  }

  /**
   * Inserts text at the provided position.
   *
   * This method is "unsafe" because it won't update the state of the writer unless
   * inserting at the end position. It is biased towards being fast at inserting closer
   * to the start or end, but slower to insert in the middle. Only use this if
   * absolutely necessary.
   * @param pos - Position to insert at.
   * @param text - Text to insert.
   */
  unsafeInsert(pos: number, text: string): this {
    const textLength = this._length;
    verifyInput();

    if (text.length === 0) {
      return this;
    }
    if (pos === textLength) {
      return this.write(text);
    }

    this._flushCurrentText();
    const texts = this._texts!;
    updateInternalArray();
    this._length += text.length;
    if (pos < this._blockCommentEndPos) {
      this._blockCommentEndPos += text.length;
    } else if (pos === this._blockCommentEndPos) {
      this._blockCommentEndPos = -1;
    }
    if (pos <= this._lineCommentEndPos) {
      this._lineCommentEndPos += text.length;
    }
    if (this._lastCharCode === CHARS.NEW_LINE || this._lastCharCode === CHARS.CARRIAGE_RETURN) {
      this._recomputeTrailingNewLines();
    }

    return this;

    function verifyInput() {
      if (pos < 0) {
        throw new Error(`Provided position of '${pos}' was less than zero.`);
      }
      if (pos > textLength) {
        throw new Error(`Provided position of '${pos}' was greater than the text length of '${textLength}'.`);
      }
      if (Number.isNaN(pos)) {
        throw new Error("Provided position cannot be NaN.");
      }
      if (!Number.isInteger(pos)) {
        throw new Error(`Provided position of '${pos}' was not an integer.`);
      }
    }

    function updateInternalArray() {
      const { index, localIndex } = getArrayIndexAndLocalIndex();

      if (localIndex === 0) {
        texts.splice(index, 0, text);
      } else if (localIndex === texts[index].length) {
        texts.splice(index + 1, 0, text);
      } else {
        const textItem = texts[index];
        const startText = textItem.substring(0, localIndex);
        const endText = textItem.substring(localIndex);
        texts.splice(index, 1, startText, text, endText);
      }
    }

    function getArrayIndexAndLocalIndex() {
      if (pos < textLength / 2) {
        // start searching from the front
        let endPos = 0;
        for (let i = 0; i < texts.length; i++) {
          const textItem = texts[i];
          const startPos = endPos;
          endPos += textItem.length;
          if (endPos >= pos) {
            return { index: i, localIndex: pos - startPos };
          }
        }
      } else {
        // start searching from the back
        let startPos = textLength;
        for (let i = texts.length - 1; i >= 0; i--) {
          const textItem = texts[i];
          startPos -= textItem.length;
          if (startPos <= pos) {
            return { index: i, localIndex: pos - startPos };
          }
        }
      }

      throw new Error("Unhandled situation inserting. This should never happen.");
    }
  }

  /**
   * Gets the length of the string in the writer.
   */
  getLength(): number {
    return this._length;
  }

  /**
   * Gets if the writer is currently in a comment.
   */
  isInComment(): boolean {
    return this._currentCommentChar !== undefined;
  }

  /**
   * Gets if the writer is currently at the start of the first line of the text, block, or indentation block.
   */
  isAtStartOfFirstLineOfBlock(): boolean {
    return this._isOnFirstLineOfBlock && (this._lastCharCode === undefined || this._lastCharCode === CHARS.NEW_LINE);
  }

  /**
   * Gets if the writer is currently on the first line of the text, block, or indentation block.
   */
  isOnFirstLineOfBlock(): boolean {
    return this._isOnFirstLineOfBlock;
  }

  /**
   * Gets if the writer is currently in a string.
   */
  isInString(): boolean {
    const stack = this._stringCharStack;
    return stack !== undefined && stack.length > 0 && stack[stack.length - 1] !== CHARS.OPEN_BRACE;
  }

  /**
   * Gets if the last chars written were for a newline.
   */
  isLastNewLine(): boolean {
    return this._lastCharCode === CHARS.NEW_LINE;
  }

  /**
   * Gets if the last chars written were for a blank line.
   */
  isLastBlankLine(): boolean {
    return this._trailingNewLines >= 2;
  }

  /**
   * Gets if the last char written was a space.
   */
  isLastSpace(): boolean {
    return this._lastCharCode === CHARS.SPACE;
  }

  /**
   * Gets if the last char written was a tab.
   */
  isLastTab(): boolean {
    return this._lastCharCode === CHARS.TAB;
  }

  /**
   * Gets the last char written.
   */
  getLastChar(): string | undefined {
    return this._lastCharCode === undefined ? undefined : String.fromCharCode(this._lastCharCode);
  }

  /**
   * Gets if the writer ends with the provided text.
   * @param text - Text to check if the writer ends with the provided text.
   */
  endsWith(text: string): boolean {
    const textLength = text.length;
    if (textLength === 0) {
      return true;
    }
    if (textLength > this._length || text.charCodeAt(textLength - 1) !== this._lastCharCode) {
      return false;
    }
    if (textLength === 1) {
      return true;
    }

    // flush larger buffers into _texts so interleaving writes with endsWith doesn't flatten the same ConsString repeatedly
    if (this._texts === undefined && this._currentText.length <= 256) {
      return this._currentText.endsWith(text);
    }

    if (this._currentText.length > 0) {
      this._flushCurrentText();
    }

    const texts = this._texts!;
    const lastChunk = texts[texts.length - 1];
    if (lastChunk.length >= textLength) {
      return lastChunk.endsWith(text);
    }

    let textIndex = textLength - 1;
    for (let i = texts.length - 1; i >= 0; i--) {
      const chunk = texts[i];
      for (let j = chunk.length - 1; j >= 0; j--) {
        if (text.charCodeAt(textIndex) !== chunk.charCodeAt(j)) {
          return false;
        }
        if (textIndex === 0) {
          return true;
        }
        textIndex--;
      }
    }
    return false;
  }

  /**
   * Iterates over the writer characters in reverse order. The iteration stops when a non-null or
   * undefined value is returned from the action. The returned value is then returned by the method.
   *
   * @remarks It is much more efficient to use this method rather than `#toString()` since `#toString()`
   * will combine the internal array into a string.
   */
  iterateLastChars<T>(action: (char: string, index: number) => T | undefined): T | undefined {
    return this.iterateLastCharCodes((charCode, index) => action(String.fromCharCode(charCode), index));
  }

  /**
   * Iterates over the writer character char codes in reverse order. The iteration stops when a non-null or
   * undefined value is returned from the action. The returned value is then returned by the method.
   *
   * @remarks It is much more efficient to use this method rather than `#toString()` since `#toString()`
   * will combine the internal array into a string. Additionally, this is slightly more efficient than
   * `iterateLastChars` as this won't allocate a string per character.
   */
  iterateLastCharCodes<T>(action: (charCode: number, index: number) => T | undefined): T | undefined {
    let index = this._length;
    const currentText = this._currentText;
    for (let j = currentText.length - 1; j >= 0; j--) {
      index--;
      const result = action(currentText.charCodeAt(j), index);
      if (result != null) {
        return result;
      }
    }
    const texts = this._texts;
    if (texts !== undefined) {
      for (let i = texts.length - 1; i >= 0; i--) {
        const chunk = texts[i];
        for (let j = chunk.length - 1; j >= 0; j--) {
          index--;
          const result = action(chunk.charCodeAt(j), index);
          if (result != null) {
            return result;
          }
        }
      }
    }
    return undefined;
  }

  /**
   * Gets the writer's text.
   */
  toString(): string {
    const texts = this._texts;
    if (texts === undefined) {
      return this._currentText;
    }
    if (this._currentText.length > 0) {
      texts.push(this._currentText);
      this._currentText = "";
    }
    if (texts.length > 1) {
      const text = texts.join("");
      texts.length = 0;
      texts.push(text);
    }

    return texts[0] || "";
  }

  /** @internal */
  private _writeSpacesOrTabs(text: string): this {
    this._newLineIfNewLineOnNextWrite();
    if (!this.isInString()) {
      if (this._lastCharCode === undefined || this._lastCharCode === CHARS.NEW_LINE) {
        this._writeIndentation();
      }
    }
    if (this._pendingSlash !== PendingSlash.None) {
      this._updateInternalState(text);
    } else if (this._currentCommentChar === CommentChar.StarJustOpened) {
      this._currentCommentChar = CommentChar.Star;
    }
    this._internalWrite(text);
    return this;
  }

  /** @internal */
  private _writeIndentingNewLines(text: string) {
    if (!text) {
      this._writeIndividual("");
      return;
    }

    let newlineIndex = text.indexOf("\n");
    if (newlineIndex === -1) {
      this._writeIndividual(text);
      return;
    }

    let start = 0;
    while (newlineIndex !== -1) {
      const end = newlineIndex > start && text.charCodeAt(newlineIndex - 1) === CHARS.CARRIAGE_RETURN
        ? newlineIndex - 1
        : newlineIndex;
      if (end > start) {
        this._writeIndividual(text.slice(start, end));
      }
      this._baseWriteNewline();
      start = newlineIndex + 1;
      newlineIndex = text.indexOf("\n", start);
    }

    if (start < text.length) {
      this._writeIndividual(text.slice(start));
    }
  }

  /** @internal */
  private _writeIndividual(s: string) {
    if (!this.isInString()) {
      if (this._lastCharCode === undefined || this._lastCharCode === CHARS.NEW_LINE) {
        this._writeIndentation();
      }
    }

    this._updateInternalState(s);
    this._internalWrite(s);
  }

  /** @internal */
  private _baseWriteNewline(isDeferredNewLine = false) {
    if (this._currentCommentChar === CommentChar.Line) {
      this._currentCommentChar = undefined;
      this._lineCommentEndPos = this._length - 1;
    } else if (this._currentCommentChar === CommentChar.StarJustOpened) {
      this._currentCommentChar = CommentChar.Star;
    }
    this._isInRegEx = false;
    this._isInRegExCharClass = false;
    this._pendingSlash = PendingSlash.None;

    const stack = this._stringCharStack;
    if (stack !== undefined && stack.length > 0) {
      const lastStringCharOnStack = stack[stack.length - 1];
      if (
        (lastStringCharOnStack === CHARS.DOUBLE_QUOTE || lastStringCharOnStack === CHARS.SINGLE_QUOTE)
        && !this._isNewLineEscaped()
      ) {
        stack.pop();
      }
    }

    const prevCharCode = this._lastCharCode;
    this._internalWriteNewLine();
    this._isOnFirstLineOfBlock = false;
    this._dequeueQueuedIndentation(isDeferredNewLine, prevCharCode);
  }

  /** @internal */
  private _dequeueQueuedIndentation(isDeferredNewLine: boolean, prevCharCode: number | undefined) {
    const savedStates = this._savedIndentationStates;
    if (this._queuedIndentation == null && (savedStates == null || savedStates.length === 0)) {
      return;
    }

    let cachedWasLastBlock: boolean | undefined;

    if (this._queuedIndentation != null) {
      if (isDeferredNewLine && this._skipDequeueOnDeferredNewLine) {
        this._skipDequeueOnDeferredNewLine = false;
      } else {
        if (this._queuedOnlyIfNotBlock && (cachedWasLastBlock ??= wasLastBlock(this, prevCharCode))) {
          this._queuedIndentation = undefined;
          this._queuedOnlyIfNotBlock = undefined;
        } else {
          this._currentIndentation = this._queuedIndentation;
          this._queuedIndentation = undefined;
          this._queuedOnlyIfNotBlock = undefined;
        }
        this._skipDequeueOnDeferredNewLine = false;
      }
    }

    if (savedStates != null) {
      for (let i = 0; i < savedStates.length; i++) {
        const state = savedStates[i];
        if (state.queued == null) {
          continue;
        }
        if (isDeferredNewLine && state.skipDequeueOnDeferredNewLine) {
          state.skipDequeueOnDeferredNewLine = false;
        } else {
          if (state.queuedOnlyIfNotBlock && (cachedWasLastBlock ??= wasLastBlock(this, prevCharCode))) {
            state.queued = undefined;
            state.queuedOnlyIfNotBlock = undefined;
          } else {
            state.current = state.queued;
            state.queued = undefined;
            state.queuedOnlyIfNotBlock = undefined;
          }
          state.skipDequeueOnDeferredNewLine = false;
        }
      }
    }

    function wasLastBlock(writer: CodeBlockWriter, charCodeBeforeNewLine: number | undefined): boolean {
      if (charCodeBeforeNewLine === CHARS.OPEN_BRACE) {
        return true;
      }
      if (charCodeBeforeNewLine !== CHARS.CARRIAGE_RETURN) {
        return false;
      }
      let foundNewLine = false;
      return writer.iterateLastCharCodes(charCode => {
        switch (charCode) {
          case CHARS.NEW_LINE:
            if (foundNewLine) {
              return false;
            } else {
              foundNewLine = true;
            }
            break;
          case CHARS.CARRIAGE_RETURN:
            return undefined;
          case CHARS.OPEN_BRACE:
            return true;
          default:
            return false;
        }
      }) === true;
    }
  }

  /** @internal */
  private _updateInternalState(str: string) {
    const len = str.length;
    if (len === 0 || this._currentCommentChar === CommentChar.Line) {
      return;
    }

    let stringCharStack = this._stringCharStack;
    let i = 0;

    // regex search beats char-by-char scanning on longer top-level lines
    if (
      len >= TOP_LEVEL_RE_MIN_LENGTH
      && this._pendingSlash === PendingSlash.None
      && !this._isInRegEx
      && this._currentCommentChar === undefined
      && (stringCharStack === undefined || stringCharStack.length === 0)
    ) {
      const matchIndex = str.search(TOP_LEVEL_CHAR_RE);
      if (matchIndex === -1) {
        return;
      }
      i = matchIndex;
    }

    while (i < len) {
      if (this._pendingSlash !== PendingSlash.None) {
        const pendingSlash = this._pendingSlash;
        this._pendingSlash = PendingSlash.None;
        const currentChar = str.charCodeAt(i);
        if (currentChar === CHARS.FORWARD_SLASH) {
          this._currentCommentChar = CommentChar.Line;
          return;
        } else if (currentChar === CHARS.ASTERISK) {
          this._blockCommentSlashKind = pendingSlash;
          this._currentCommentChar = CommentChar.StarJustOpened;
          i++;
          continue;
        } else if (
          (pendingSlash === PendingSlash.Regex
            || (pendingSlash === PendingSlash.RegexExceptGreaterThan && currentChar !== GREATER_THAN_CHAR_CODE))
          && currentChar !== CHARS.NEW_LINE && currentChar !== CHARS.CARRIAGE_RETURN
        ) {
          this._isInRegEx = true;
          this._isInRegExCharClass = currentChar === CHARS.OPEN_BRACKET;
          i++;
          continue;
        }
      }

      if (this._isInRegEx) {
        while (i < len) {
          const currentChar = str.charCodeAt(i);
          if (currentChar === CHARS.CARRIAGE_RETURN || currentChar === CHARS.NEW_LINE) {
            this._isInRegEx = false;
            this._isInRegExCharClass = false;
            i++;
            break;
          } else if (currentChar === CHARS.OPEN_BRACKET && !this._isInRegExCharClass) {
            if ((i === 0 ? this._lastCharCode : str.charCodeAt(i - 1)) !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
              this._isInRegExCharClass = true;
            }
          } else if (currentChar === CHARS.CLOSE_BRACKET && this._isInRegExCharClass) {
            if ((i === 0 ? this._lastCharCode : str.charCodeAt(i - 1)) !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
              this._isInRegExCharClass = false;
            }
          } else if (currentChar === CHARS.FORWARD_SLASH && !this._isInRegExCharClass) {
            if ((i === 0 ? this._lastCharCode : str.charCodeAt(i - 1)) !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
              this._isInRegEx = false;
              i++;
              break;
            }
          }
          i++;
        }
        continue;
      }

      if (this._currentCommentChar !== undefined) {
        if (this._currentCommentChar === CommentChar.StarJustOpened) {
          const closeIndex = str.indexOf("*/", i);
          if (closeIndex === -1) {
            this._currentCommentChar = CommentChar.Star;
            return;
          }
          this._currentCommentChar = undefined;
          this._blockCommentEndPos = this._length + closeIndex + 1;
          i = closeIndex + 2;
          continue;
        }
        // CommentChar.Star
        if (i === 0 && str.charCodeAt(0) === CHARS.FORWARD_SLASH && this._lastCharCode === CHARS.ASTERISK) {
          this._currentCommentChar = undefined;
          this._blockCommentEndPos = this._length;
          i = 1;
          continue;
        }
        const closeIndex = str.indexOf("*/", i);
        if (closeIndex === -1) {
          return;
        }
        this._currentCommentChar = undefined;
        this._blockCommentEndPos = this._length + closeIndex + 1;
        i = closeIndex + 2;
        continue;
      }

      const stackLength = stringCharStack === undefined ? 0 : stringCharStack.length;
      const topStringChar = stackLength === 0 ? undefined : stringCharStack![stackLength - 1];

      if (topStringChar === CHARS.DOUBLE_QUOTE || topStringChar === CHARS.SINGLE_QUOTE) {
        const quoteStr = topStringChar === CHARS.DOUBLE_QUOTE ? `"` : "'";
        while (i < len) {
          const quoteIndex = str.indexOf(quoteStr, i);
          if (quoteIndex === -1) {
            return;
          }
          const pastChar = quoteIndex === 0 ? this._lastCharCode : str.charCodeAt(quoteIndex - 1);
          i = quoteIndex + 1;
          if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, quoteIndex)) {
            stringCharStack!.pop();
            break;
          }
        }
        continue;
      }

      if (topStringChar === CHARS.BACK_TICK) {
        while (i < len) {
          const currentChar = str.charCodeAt(i);
          if (currentChar === CHARS.BACK_TICK) {
            const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
            if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
              stringCharStack!.pop();
              i++;
              break;
            }
          } else if (currentChar === CHARS.OPEN_BRACE) {
            const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
            if (pastChar === CHARS.DOLLAR_SIGN && !this._isCharEscaped(str, i - 1)) {
              stringCharStack!.push(CHARS.OPEN_BRACE);
              i++;
              break;
            }
          }
          i++;
        }
        continue;
      }

      // normal code (outside strings, comments, regex, and pending slash)
      if (topStringChar === undefined) {
        while (i < len) {
          const currentChar = str.charCodeAt(i);
          if (currentChar > CHARS.BACK_TICK || IS_TOP_LEVEL_CHAR[currentChar] === 0) {
            i++;
            continue;
          }
          if (currentChar === CHARS.FORWARD_SLASH) {
            const nextIndex = this._handleSlashInCode(str, i);
            if (nextIndex === -1) {
              return;
            }
            i = nextIndex;
            if (this._currentCommentChar !== undefined || this._isInRegEx) {
              break;
            }
            continue;
          }
          // DOUBLE_QUOTE, SINGLE_QUOTE, or BACK_TICK
          const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
          if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
            if (stringCharStack === undefined) {
              stringCharStack = [];
              this._stringCharStack = stringCharStack;
            }
            stringCharStack.push(currentChar);
            i++;
            break;
          }
          i++;
        }
      } else {
        // inside a template span `${ ... }` (topStringChar === CHARS.OPEN_BRACE)
        while (i < len) {
          const currentChar = str.charCodeAt(i);
          if (currentChar > CHARS.CLOSE_BRACE || IS_TEMPLATE_EXPR_CHAR[currentChar] === 0) {
            i++;
            continue;
          }
          if (currentChar === CHARS.OPEN_BRACE) {
            stringCharStack!.push(CHARS.OPEN_BRACE);
            i++;
            continue;
          }
          if (currentChar === CHARS.CLOSE_BRACE) {
            stringCharStack!.pop();
            i++;
            break;
          }
          if (currentChar === CHARS.FORWARD_SLASH) {
            const nextIndex = this._handleSlashInCode(str, i);
            if (nextIndex === -1) {
              return;
            }
            i = nextIndex;
            if (this._currentCommentChar !== undefined || this._isInRegEx) {
              break;
            }
            continue;
          }
          // DOUBLE_QUOTE, SINGLE_QUOTE, or BACK_TICK
          const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
          if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
            stringCharStack!.push(currentChar);
            i++;
            break;
          }
          i++;
        }
      }
    }
  }

  /** @internal */
  private _handleSlashInCode(str: string, slashIndex: number) {
    if (slashIndex + 1 < str.length) {
      const nextChar = str.charCodeAt(slashIndex + 1);
      if (nextChar === CHARS.FORWARD_SLASH) {
        this._currentCommentChar = CommentChar.Line;
        return -1;
      } else if (nextChar === CHARS.ASTERISK) {
        this._blockCommentSlashKind = this._getPendingSlashKind(str, slashIndex);
        this._currentCommentChar = CommentChar.StarJustOpened;
        return slashIndex + 2;
      }
      const pendingSlash = this._getPendingSlashKind(str, slashIndex);
      if (
        (pendingSlash === PendingSlash.Regex
          || (pendingSlash === PendingSlash.RegexExceptGreaterThan && nextChar !== GREATER_THAN_CHAR_CODE))
        && nextChar !== CHARS.NEW_LINE && nextChar !== CHARS.CARRIAGE_RETURN
      ) {
        this._isInRegEx = true;
        this._isInRegExCharClass = nextChar === CHARS.OPEN_BRACKET;
        return slashIndex + 2;
      }
      return slashIndex + 1;
    }
    this._pendingSlash = this._getPendingSlashKind(str, slashIndex);
    return -1;
  }

  /** @internal */
  private _getPendingSlashKind(str: string, slashIndex: number) {
    let offset = 0;
    let prevChar = this._getCharCodeBefore(str, slashIndex, offset);
    // skip `!` as well so prefix `!` resolves to its preceding token while postfix non-null `a!` resolves to `a`
    while (prevChar === CHARS.SPACE || prevChar === CHARS.TAB || prevChar === EXCLAMATION_CHAR_CODE) {
      offset++;
      prevChar = this._getCharCodeBefore(str, slashIndex, offset);
    }

    if (prevChar === CHARS.FORWARD_SLASH && this._length + slashIndex - 1 - offset === this._blockCommentEndPos) {
      return this._blockCommentSlashKind;
    }
    if (prevChar === CHARS.NEW_LINE || prevChar === CHARS.CARRIAGE_RETURN) {
      return PendingSlash.RegexExceptGreaterThan;
    }
    if (prevChar === undefined || REGEX_PRECEDING_CHARS.has(prevChar)) {
      return PendingSlash.Regex;
    }
    if (prevChar === PLUS_CHAR_CODE) {
      return this._getCharCodeBefore(str, slashIndex, offset + 1) !== PLUS_CHAR_CODE ? PendingSlash.Regex : PendingSlash.NonRegex;
    }
    if (prevChar === MINUS_CHAR_CODE) {
      return this._getCharCodeBefore(str, slashIndex, offset + 1) !== MINUS_CHAR_CODE ? PendingSlash.Regex : PendingSlash.NonRegex;
    }
    if (prevChar === GREATER_THAN_CHAR_CODE) {
      return this._getCharCodeBefore(str, slashIndex, offset + 1) === EQUALS_CHAR_CODE ? PendingSlash.Regex : PendingSlash.NonRegex;
    }
    if (isIdentifierChar(prevChar)) {
      let word = "";
      let charCode: number | undefined = prevChar;
      while (charCode !== undefined && isIdentifierChar(charCode)) {
        if (word.length >= MAX_REGEX_PRECEDING_KEYWORD_LENGTH) {
          return PendingSlash.NonRegex;
        }
        word = String.fromCharCode(charCode) + word;
        offset++;
        charCode = this._getCharCodeBefore(str, slashIndex, offset);
      }
      if (!REGEX_PRECEDING_KEYWORDS.has(word)) {
        return PendingSlash.NonRegex;
      }
      if (charCode === HASH_CHAR_CODE) {
        return PendingSlash.NonRegex;
      }
      if (charCode === CHARS.CLOSE_BRACE && this._isUnicodeEscapeEnd(str, slashIndex, offset)) {
        return PendingSlash.NonRegex;
      }
      let sawNewLine = false;
      while (
        charCode === CHARS.SPACE || charCode === CHARS.TAB
        || charCode === CHARS.NEW_LINE || charCode === CHARS.CARRIAGE_RETURN
      ) {
        if (charCode === CHARS.NEW_LINE || charCode === CHARS.CARRIAGE_RETURN) {
          sawNewLine = true;
        }
        offset++;
        charCode = this._getCharCodeBefore(str, slashIndex, offset);
      }
      if (
        charCode === PERIOD_CHAR_CODE
        && (!sawNewLine
          || (this._length + slashIndex - 1 - offset > this._lineCommentEndPos
            && !this._isTrailingDecimalPoint(str, slashIndex, offset)))
      ) {
        return PendingSlash.NonRegex;
      }
      return word === "return" ? PendingSlash.Regex : PendingSlash.RegexExceptGreaterThan;
    }
    return PendingSlash.NonRegex;
  }

  /** @internal */
  private _isTrailingDecimalPoint(str: string, slashIndex: number, periodOffset: number) {
    let offset = periodOffset + 1;
    let charCode = this._getCharCodeBefore(str, slashIndex, offset);
    if (charCode === undefined || !isDigit(charCode)) {
      return false;
    }
    let firstCharCode = charCode;
    while (charCode !== undefined && (isDigit(charCode) || charCode === UNDERSCORE_CHAR_CODE)) {
      firstCharCode = charCode;
      offset++;
      charCode = this._getCharCodeBefore(str, slashIndex, offset);
    }
    return isDigit(firstCharCode)
      && (charCode === undefined || (charCode !== PERIOD_CHAR_CODE && !isIdentifierChar(charCode)));
  }

  /** @internal */
  private _isUnicodeEscapeEnd(str: string, slashIndex: number, closeBraceOffset: number) {
    let offset = closeBraceOffset + 1;
    let charCode = this._getCharCodeBefore(str, slashIndex, offset);
    let hexCount = 0;
    while (charCode !== undefined && isHexDigit(charCode)) {
      hexCount++;
      offset++;
      charCode = this._getCharCodeBefore(str, slashIndex, offset);
    }
    return hexCount > 0
      && charCode === CHARS.OPEN_BRACE
      && this._getCharCodeBefore(str, slashIndex, offset + 1) === LOWERCASE_U_CHAR_CODE
      && this._getCharCodeBefore(str, slashIndex, offset + 2) === CHARS.BACK_SLASH;
  }

  /** @internal */
  private _isNewLineEscaped() {
    if (this._lastCharCode === CHARS.BACK_SLASH) {
      return this._isCharEscaped("", 0);
    }
    if (this._lastCharCode === CHARS.CARRIAGE_RETURN) {
      return this._getLastCharCodeWithOffset(1) === CHARS.BACK_SLASH && this._isCharEscaped("", -1);
    }
    return false;
  }

  /** @internal */
  private _getCharCodeBefore(str: string, index: number, offset: number) {
    return offset < index
      ? str.charCodeAt(index - 1 - offset)
      : this._getLastCharCodeWithOffset(offset - index);
  }

  /** @internal - This is private, but exposed for testing. */
  _getLastCharCodeWithOffset(offset: number): number | undefined {
    if (offset === 0) {
      return this._lastCharCode;
    }
    if (offset >= this._length || offset < 0) {
      return undefined;
    }

    const currentText = this._currentText;
    if (offset < currentText.length) {
      return currentText.charCodeAt(currentText.length - 1 - offset);
    }
    offset -= currentText.length;

    const texts = this._texts;
    if (texts !== undefined) {
      for (let i = texts.length - 1; i >= 0; i--) {
        const chunk = texts[i];
        if (offset >= chunk.length) {
          offset -= chunk.length;
        } else {
          return chunk.charCodeAt(chunk.length - 1 - offset);
        }
      }
    }
    return undefined;
  }

  /** @internal */
  private _isCharEscaped(str: string, index: number) {
    let count = 0;
    for (let i = index - 1; i >= 0; i--) {
      if (str.charCodeAt(i) === CHARS.BACK_SLASH) {
        count++;
      } else {
        return count % 2 === 1;
      }
    }
    let skip = index < 0 ? -index : 0;
    const currentText = this._currentText;
    if (skip >= currentText.length) {
      skip -= currentText.length;
    } else {
      for (let j = currentText.length - 1 - skip; j >= 0; j--) {
        if (currentText.charCodeAt(j) === CHARS.BACK_SLASH) {
          count++;
        } else {
          return count % 2 === 1;
        }
      }
      skip = 0;
    }
    const texts = this._texts;
    if (texts !== undefined) {
      for (let i = texts.length - 1; i >= 0; i--) {
        const chunk = texts[i];
        if (skip >= chunk.length) {
          skip -= chunk.length;
          continue;
        }
        for (let j = chunk.length - 1 - skip; j >= 0; j--) {
          if (chunk.charCodeAt(j) === CHARS.BACK_SLASH) {
            count++;
          } else {
            return count % 2 === 1;
          }
        }
        skip = 0;
      }
    }
    return count % 2 === 1;
  }

  /** @internal */
  private _writeIndentation() {
    const currentIndentation = this._currentIndentation;
    if (currentIndentation === 0) {
      return;
    }

    const flooredIndentation = Math.floor(currentIndentation);
    if (flooredIndentation > 0) {
      this._internalWrite(this._getRepeatedIndentationText(flooredIndentation));
    }

    const overflow = currentIndentation - flooredIndentation;
    if (overflow === 0) {
      return;
    }

    if (this._useTabs) {
      if (overflow > 0.5) {
        this._internalWrite(this._indentationText);
      }
    } else {
      const portion = Math.round(this._indentationText.length * overflow);
      if (portion > 0) {
        this._internalWrite(this._indentationText.slice(0, portion));
      }
    }
  }

  /** @internal */
  private _getRepeatedIndentationText(times: number) {
    if (this._indentationCache != null && Number.isInteger(times) && times >= 0 && times < this._indentationCache.length) {
      return this._indentationCache[times];
    }
    return this._indentationText.repeat(times);
  }

  /** @internal */
  private _newLineIfNewLineOnNextWrite() {
    if (!this._newLineOnNextWrite) {
      return;
    }
    this._newLineOnNextWrite = false;
    this._baseWriteNewline(/* isDeferredNewLine */ true);
  }

  /** @internal */
  private _flushCurrentText() {
    if (this._currentText.length > 0) {
      (this._texts ??= []).push(this._currentText);
      this._currentText = "";
    }
  }

  /** @internal */
  private _internalWriteNewLine() {
    const newLine = this._newLine;
    this._currentText += newLine;
    this._length += newLine.length;
    this._lastCharCode = CHARS.NEW_LINE;
    if (this._trailingNewLines < 2) {
      this._trailingNewLines++;
    }
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
  }

  /** @internal */
  private _internalWrite(text: string) {
    const len = text.length;
    if (len === 0) {
      return;
    }

    this._currentText += text;
    this._length += len;
    const lastChar = text.charCodeAt(len - 1);
    this._lastCharCode = lastChar;
    if (lastChar !== CHARS.CARRIAGE_RETURN) {
      this._trailingNewLines = 0;
    } else if (len > 1) {
      this._updateTrailingNewLinesForCr(text);
    }
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
  }

  /** @internal */
  private _updateTrailingNewLinesForCr(text: string) {
    for (let i = text.length - 2; i >= 0; i--) {
      if (text.charCodeAt(i) !== CHARS.CARRIAGE_RETURN) {
        this._trailingNewLines = 0;
        return;
      }
    }
  }

  /** @internal */
  private _recomputeTrailingNewLines() {
    let foundCount = 0;
    const currentText = this._currentText;
    for (let j = currentText.length - 1; j >= 0; j--) {
      const c = currentText.charCodeAt(j);
      if (c === CHARS.NEW_LINE) {
        foundCount++;
        if (foundCount === 2) {
          this._trailingNewLines = 2;
          return;
        }
      } else if (c !== CHARS.CARRIAGE_RETURN) {
        this._trailingNewLines = foundCount;
        return;
      }
    }
    const texts = this._texts;
    if (texts !== undefined) {
      for (let i = texts.length - 1; i >= 0; i--) {
        const chunk = texts[i];
        for (let j = chunk.length - 1; j >= 0; j--) {
          const c = chunk.charCodeAt(j);
          if (c === CHARS.NEW_LINE) {
            foundCount++;
            if (foundCount === 2) {
              this._trailingNewLines = 2;
              return;
            }
          } else if (c !== CHARS.CARRIAGE_RETURN) {
            this._trailingNewLines = foundCount;
            return;
          }
        }
      }
    }
    this._trailingNewLines = foundCount;
  }

  /** @internal */
  private static readonly _spacesOrTabsRegEx = /^[ \t]*$/;
  /** @internal */
  private _getIndentationLevelFromArg(countOrText: string | number) {
    if (typeof countOrText === "number") {
      if (!Number.isFinite(countOrText)) {
        throw new Error("Passed in indentation level should be a finite number.");
      }
      if (countOrText < 0) {
        throw new Error("Passed in indentation level should be greater than or equal to 0.");
      }
      return countOrText;
    } else if (typeof countOrText === "string") {
      if (!CodeBlockWriter._spacesOrTabsRegEx.test(countOrText)) {
        throw new Error("Provided string must be empty or only contain spaces or tabs.");
      }

      const { spacesCount, tabsCount } = getSpacesAndTabsCount(countOrText);
      return tabsCount + spacesCount / this._indentNumberOfSpaces;
    } else {
      throw new Error("Argument provided must be a string or number.");
    }
  }

  /** @internal */
  private _applyQueuedIndentationForPendingDeferredNewLine() {
    if (this._newLineOnNextWrite && this._queuedIndentation != null && !this._skipDequeueOnDeferredNewLine) {
      if (!this._queuedOnlyIfNotBlock || this._lastCharCode !== CHARS.OPEN_BRACE) {
        this._currentIndentation = this._queuedIndentation;
      }
      this._queuedIndentation = undefined;
      this._queuedOnlyIfNotBlock = undefined;
    }
  }

  /** @internal */
  private _setIndentationState(state: IndentationLevelState) {
    this._currentIndentation = state.current;
    this._queuedIndentation = state.queued;
    this._queuedOnlyIfNotBlock = state.queuedOnlyIfNotBlock;
    this._skipDequeueOnDeferredNewLine = state.skipDequeueOnDeferredNewLine;
  }

  /** @internal */
  private _getIndentationState(): IndentationLevelState {
    return {
      current: this._currentIndentation,
      queued: this._queuedIndentation,
      queuedOnlyIfNotBlock: this._queuedOnlyIfNotBlock,
      skipDequeueOnDeferredNewLine: this._skipDequeueOnDeferredNewLine,
    };
  }
}

interface IndentationLevelState {
  current: number;
  queued: number | undefined;
  queuedOnlyIfNotBlock: true | undefined;
  skipDequeueOnDeferredNewLine: boolean;
}

const PLUS_CHAR_CODE = "+".charCodeAt(0);
const MINUS_CHAR_CODE = "-".charCodeAt(0);
const EQUALS_CHAR_CODE = "=".charCodeAt(0);
const GREATER_THAN_CHAR_CODE = ">".charCodeAt(0);
const EXCLAMATION_CHAR_CODE = "!".charCodeAt(0);
const PERIOD_CHAR_CODE = ".".charCodeAt(0);
const HASH_CHAR_CODE = "#".charCodeAt(0);
const UNDERSCORE_CHAR_CODE = "_".charCodeAt(0);
const LOWERCASE_U_CHAR_CODE = "u".charCodeAt(0);
const MAX_REGEX_PRECEDING_KEYWORD_LENGTH = 10;

const REGEX_PRECEDING_CHARS = new Set<number>([
  EQUALS_CHAR_CODE,
  "(".charCodeAt(0),
  CHARS.OPEN_BRACKET,
  CHARS.OPEN_BRACE,
  ",".charCodeAt(0),
  ";".charCodeAt(0),
  ":".charCodeAt(0),
  "?".charCodeAt(0),
  "&".charCodeAt(0),
  "|".charCodeAt(0),
  "^".charCodeAt(0),
  "~".charCodeAt(0),
  CHARS.ASTERISK,
  "%".charCodeAt(0),
]);

const REGEX_PRECEDING_KEYWORDS = new Set<string>([
  "return",
  "default",
  "case",
  "throw",
  "in",
  "of",
  "instanceof",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "do",
  "else",
]);

// include UTF-16 surrogates because charCodeAt checks single code units rather than decoded code points
const NON_ASCII_IDENTIFIER_CHAR_REGEX = /[\p{ID_Continue}\u200C\u200D\uD800-\uDFFF]/u;

function isIdentifierChar(charCode: number) {
  return (charCode >= 97 && charCode <= 122)
    || (charCode >= 65 && charCode <= 90)
    || (charCode >= 48 && charCode <= 57)
    || charCode === 95
    || charCode === 36
    || (charCode > 127 && NON_ASCII_IDENTIFIER_CHAR_REGEX.test(String.fromCharCode(charCode)));
}

function isDigit(charCode: number) {
  return charCode >= 48 && charCode <= 57;
}

function isHexDigit(charCode: number) {
  return isDigit(charCode)
    || (charCode >= 97 && charCode <= 102)
    || (charCode >= 65 && charCode <= 70);
}

function createIndentCache(unit: string) {
  const cache: string[] = new Array(INDENT_CACHE_MAX_LEVEL + 1);
  cache[0] = "";
  for (let i = 1; i <= INDENT_CACHE_MAX_LEVEL; i++) {
    cache[i] = cache[i - 1] + unit;
  }
  return cache;
}

function getSharedIndentCache(useTabs: boolean, numberSpaces: number) {
  if (useTabs) {
    return TAB_INDENT_CACHE;
  }
  if (numberSpaces === 4) {
    return SPACE_4_INDENT_CACHE;
  }
  if (numberSpaces === 2) {
    return SPACE_2_INDENT_CACHE;
  }
  return undefined;
}

function getIndentationText(useTabs: boolean, numberSpaces: number) {
  if (useTabs) {
    return "\t";
  }
  return " ".repeat(numberSpaces);
}

function getSpacesAndTabsCount(str: string) {
  let spacesCount = 0;
  let tabsCount = 0;

  for (let i = 0; i < str.length; i++) {
    const charCode = str.charCodeAt(i);
    if (charCode === CHARS.SPACE) {
      spacesCount++;
    } else if (charCode === CHARS.TAB) {
      tabsCount++;
    }
  }

  return { spacesCount, tabsCount };
}
