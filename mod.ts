import { escapeForWithinString, getLastEscapedFirstNewLineIndex, getStringFromStrOrFunc } from "./utils/string_utils.ts";

// lexer state values packed into a single Smi field
const STATE_TOP_LEVEL = 0;
const STATE_TEMPLATE_EXPR = 1;
const STATE_DOUBLE_QUOTE = 2;
const STATE_SINGLE_QUOTE = 3;
const STATE_TEMPLATE_STRING = 4;
const STATE_LINE_COMMENT = 5;
const STATE_BLOCK_COMMENT = 6;
const STATE_BLOCK_COMMENT_JUST_OPENED = 7;
const STATE_REGEX = 8;
const STATE_REGEX_CHAR_CLASS = 9;
const STATE_PENDING_SLASH_NON_REGEX = 10;
const STATE_PENDING_SLASH_REGEX = 11;
const STATE_PENDING_SLASH_REGEX_EXCEPT_GT = 12;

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

const IS_TOP_LEVEL_OR_NL = new Uint8Array(CHARS.BACK_TICK + 1);
IS_TOP_LEVEL_OR_NL[CHARS.NEW_LINE] = 1;
IS_TOP_LEVEL_OR_NL[CHARS.FORWARD_SLASH] = 1;
IS_TOP_LEVEL_OR_NL[CHARS.DOUBLE_QUOTE] = 1;
IS_TOP_LEVEL_OR_NL[CHARS.SINGLE_QUOTE] = 1;
IS_TOP_LEVEL_OR_NL[CHARS.BACK_TICK] = 1;

const IS_TEMPLATE_EXPR_CHAR = new Uint8Array(CHARS.CLOSE_BRACE + 1);
IS_TEMPLATE_EXPR_CHAR[CHARS.FORWARD_SLASH] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.DOUBLE_QUOTE] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.SINGLE_QUOTE] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.BACK_TICK] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.OPEN_BRACE] = 1;
IS_TEMPLATE_EXPR_CHAR[CHARS.CLOSE_BRACE] = 1;

const TOP_LEVEL_CHAR_RE_G = /["'`/]/g;
const TOP_LEVEL_OR_NL_RE_G = /["'`/\n]/g;
const TEMPLATE_EXPR_RE_G = /["'`/{}]/g;
const TEMPLATE_STRING_RE_G = /`|\$\{/g;
const PLAIN_MULTILINE_RE = /["'`/]/;
const RE_SCAN_MIN_LENGTH = 16;
const MAX_CHUNK_LENGTH = 4096;
const FLATTEN_FLUSH_THRESHOLD = 256;
const INDENT_CACHE_MAX_LEVEL = 32;
const MAX_CACHED_SPACE_INDENT_WIDTH = 16;
const SPACE_2_INDENT_CACHE = createIndentCache("  ");
const SPACE_4_INDENT_CACHE = createIndentCache("    ");
const TAB_INDENT_CACHE = createIndentCache("\t");
const SPACE_INDENT_CACHES: (string[] | undefined)[] = [];
SPACE_INDENT_CACHES[2] = SPACE_2_INDENT_CACHE;
SPACE_INDENT_CACHES[4] = SPACE_4_INDENT_CACHE;

/**
 * Code writer that assists with formatting and visualizing blocks of JavaScript or TypeScript code.
 */
export default class CodeBlockWriter {
  /** @internal */
  private readonly _indentationText: string;
  /** @internal */
  private readonly _indentationCache: string[] | undefined;
  /** @internal */
  private readonly _indentCharCode: number;
  /** @internal */
  private readonly _newLine: "\n" | "\r\n";
  /** @internal */
  private readonly _doubleNewLine: string;
  /** @internal */
  private readonly _openBlockNewLine: string;
  /** @internal */
  private readonly _spaceOpenBlockNewLine: string;
  /** @internal */
  private readonly _useTabs: boolean;
  /** @internal */
  private readonly _quoteChar: string;
  /** @internal */
  private readonly _quoteCharCode: number;
  /** @internal */
  private readonly _indentNumberOfSpaces: number;
  /** @internal */
  private _currentIndentation = 0;
  /** @internal */
  private _queuedIndentation = -1;
  /** @internal */
  private _queuedOnlyIfNotBlock = false;
  /** @internal */
  private _skipDequeueOnDeferredNewLine = false;
  /** @internal */
  private _savedIndentationStates: IndentationLevelState[] | undefined = undefined;
  /** @internal */
  private _length = 0;
  /** @internal */
  private _lastCharCode = -1;
  /** @internal */
  private _trailingNewLines = 0;
  /** @internal */
  private _newLineOnNextWrite = false;
  /** @internal */
  private _state = STATE_TOP_LEVEL;
  /** @internal */
  private _templateBraceDepthStack: number[] | undefined = undefined;
  /** @internal */
  private _blockCommentSlashKind = STATE_PENDING_SLASH_NON_REGEX;
  /** @internal */
  private _blockCommentEndPos = -1;
  /** @internal */
  private _lineCommentEndPos = -1;
  /** @internal */
  private _lineStartIndentLength = 0;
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
    if (opts === undefined) {
      this._newLine = "\n";
      this._doubleNewLine = "\n\n";
      this._openBlockNewLine = "{\n";
      this._spaceOpenBlockNewLine = " {\n";
      this._useTabs = false;
      this._indentNumberOfSpaces = 4;
      this._indentationCache = SPACE_4_INDENT_CACHE;
      this._indentationText = "    ";
      this._indentCharCode = CHARS.SPACE;
      this._quoteChar = `"`;
      this._quoteCharCode = CHARS.DOUBLE_QUOTE;
    } else {
      const newLine = opts.newLine || "\n";
      this._newLine = newLine;
      if (newLine === "\n") {
        this._doubleNewLine = "\n\n";
        this._openBlockNewLine = "{\n";
        this._spaceOpenBlockNewLine = " {\n";
      } else {
        this._doubleNewLine = newLine + newLine;
        this._openBlockNewLine = "{" + newLine;
        this._spaceOpenBlockNewLine = " {" + newLine;
      }
      const useTabs = opts.useTabs || false;
      this._useTabs = useTabs;
      const indentNumberOfSpaces = opts.indentNumberOfSpaces;
      if (indentNumberOfSpaces !== undefined && (!Number.isInteger(indentNumberOfSpaces) || indentNumberOfSpaces < 0)) {
        throw new Error("Passed in indentNumberOfSpaces should be a non-negative integer.");
      }
      const spaces = indentNumberOfSpaces || 4;
      this._indentNumberOfSpaces = spaces;
      const cache = getSharedIndentCache(useTabs, spaces);
      this._indentationCache = cache;
      this._indentationText = cache !== undefined
        ? cache[1]
        : getIndentationText(useTabs, spaces);
      this._indentCharCode = useTabs ? CHARS.TAB : CHARS.SPACE;
      if (opts.useSingleQuote) {
        this._quoteChar = "'";
        this._quoteCharCode = CHARS.SINGLE_QUOTE;
      } else {
        this._quoteChar = `"`;
        this._quoteCharCode = CHARS.DOUBLE_QUOTE;
      }
    }
  }

  /**
   * Gets the options.
   */
  getOptions(): Options {
    return {
      indentNumberOfSpaces: this._indentNumberOfSpaces,
      newLine: this._newLine,
      useTabs: this._useTabs,
      useSingleQuote: this._quoteCharCode === CHARS.SINGLE_QUOTE,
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
    this._queuedOnlyIfNotBlock = false;
    this._skipDequeueOnDeferredNewLine = this._newLineOnNextWrite;
    return this;
  }

  /**
   * Writes the text within the provided action with hanging indentation.
   * @param action - Action to perform with hanging indentation.
   */
  hangingIndent(action: () => void): this {
    if (this._queuedIndentation === -1) {
      const prevIndentation = this._currentIndentation;
      this._queuedIndentation = prevIndentation + 1;
      this._queuedOnlyIfNotBlock = false;
      this._skipDequeueOnDeferredNewLine = this._newLineOnNextWrite;
      try {
        action();
      } finally {
        this._currentIndentation = prevIndentation;
        this._queuedIndentation = -1;
        this._queuedOnlyIfNotBlock = false;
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
    if (this._queuedIndentation === -1) {
      const prevIndentation = this._currentIndentation;
      this._queuedIndentation = prevIndentation + 1;
      this._queuedOnlyIfNotBlock = true;
      this._skipDequeueOnDeferredNewLine = this._newLineOnNextWrite;
      try {
        action();
      } finally {
        this._currentIndentation = prevIndentation;
        this._queuedIndentation = -1;
        this._queuedOnlyIfNotBlock = false;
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
    this._queuedIndentation = -1;
    this._queuedOnlyIfNotBlock = false;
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
    if (this._queuedIndentation === -1) {
      const nextIndentation = this._getIndentationLevelFromArg(countOrText);
      const prevIndentation = this._currentIndentation;
      this._currentIndentation = nextIndentation;
      try {
        action();
      } finally {
        this._currentIndentation = prevIndentation;
        this._queuedIndentation = -1;
        this._queuedOnlyIfNotBlock = false;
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
    const trackSavedState = previousState.queued !== -1;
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
    if (this._state === STATE_TOP_LEVEL) {
      this._newLineIfNewLineOnNextWrite();
      this._writeOpenBlock(/* addLeadingSpace */ true);
      this._runIndentedBlockBody(block);
      if (this._state === STATE_TOP_LEVEL) {
        this._writeCloseBlock();
      } else {
        this.newLineIfLastNot().write("}");
      }
      this._newLineOnNextWrite = true;
      return this;
    }

    this._newLineIfNewLineOnNextWrite();
    if (this._length > 0 && this._lastCharCode !== CHARS.NEW_LINE) {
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
    if (this._state === STATE_TOP_LEVEL) {
      this._newLineIfNewLineOnNextWrite();
      this._writeOpenBlock(/* addLeadingSpace */ false);
      this._runIndentedBlockBody(block);
      if (this._state === STATE_TOP_LEVEL) {
        this._writeCloseBlock();
      } else {
        this.newLineIfLastNot().write("}");
      }
      return this;
    }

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
      return this._writeSpacesOrTabs(text, this._indentCharCode);
    } else {
      this._indentBlockInternal(timesOrBlock);
      if (this._length > 0 && this._lastCharCode !== CHARS.NEW_LINE) {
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
    this._runIndentedBlockBody(block);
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
    const len = text ? text.length : 0;
    if (this._state === STATE_TOP_LEVEL && len > 0) {
      const hitIndex = findTopLevelOrNewLine(text);
      if (hitIndex === -1) {
        if (this._newLineOnNextWrite) {
          this._newLineOnNextWrite = false;
          this._baseWriteNewline(/* isDeferredNewLine */ true);
        } else if (this._lastCharCode !== CHARS.NEW_LINE && this._lastCharCode !== -1) {
          this._baseWriteNewline();
        }
        const indent = this._getCurrentIndentText();
        const lastChar = text.charCodeAt(len - 1);
        if (indent.length > 0 || lastChar !== CHARS.CARRIAGE_RETURN) {
          this._trailingNewLines = 1;
        } else {
          if (len > 1) {
            this._updateTrailingNewLinesForCr(text);
          }
          if (this._trailingNewLines < 2) {
            this._trailingNewLines++;
          }
        }
        const newLine = this._newLine;
        this._currentText += indent.length === 0 ? text + newLine : indent + text + newLine;
        this._length += indent.length + len + newLine.length;
        this._lastCharCode = CHARS.NEW_LINE;
        this._isOnFirstLineOfBlock = false;
        if (this._currentText.length >= MAX_CHUNK_LENGTH) {
          this._flushCurrentText();
        }
        if (this._queuedIndentation !== -1 || (this._savedIndentationStates !== undefined && this._savedIndentationStates.length > 0)) {
          this._dequeueQueuedIndentation(false, lastChar);
        }
        return this;
      }

      if (this._newLineOnNextWrite) {
        this._newLineOnNextWrite = false;
        this._baseWriteNewline(/* isDeferredNewLine */ true);
      } else if (this._lastCharCode !== CHARS.NEW_LINE && this._lastCharCode !== -1) {
        this._baseWriteNewline();
      }
      if (text.charCodeAt(hitIndex) === CHARS.NEW_LINE) {
        this._writeIndentingNewLinesFrom(text, hitIndex);
      } else {
        const newlineIndex = text.indexOf("\n", hitIndex + 1);
        if (newlineIndex === -1) {
          if (
            hitIndex === 0 && len >= 2
            && text.charCodeAt(0) === CHARS.FORWARD_SLASH
            && text.charCodeAt(1) === CHARS.FORWARD_SLASH
          ) {
            const indent = this._getCurrentIndentText();
            const newLine = this._newLine;
            this._lineCommentEndPos = this._length + indent.length + len - 1;
            this._currentText += indent.length === 0 ? text + newLine : indent + text + newLine;
            this._length += indent.length + len + newLine.length;
            this._lastCharCode = CHARS.NEW_LINE;
            this._trailingNewLines = 1;
            this._isOnFirstLineOfBlock = false;
            if (this._currentText.length >= MAX_CHUNK_LENGTH) {
              this._flushCurrentText();
            }
            if (this._queuedIndentation !== -1 || (this._savedIndentationStates !== undefined && this._savedIndentationStates.length > 0)) {
              this._dequeueQueuedIndentation(false, text.charCodeAt(len - 1));
            }
            return this;
          }
          this._writeIndividualFrom(text, hitIndex);
        } else {
          this._writeIndentingNewLinesFrom(text, newlineIndex, /* knownHasSpecialChar */ true);
        }
      }
      this._baseWriteNewline();
      return this;
    }

    this._newLineIfNewLineOnNextWrite();
    if (this._lastCharCode !== -1 && this._lastCharCode !== CHARS.NEW_LINE) {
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
    if (this._newLineOnNextWrite) {
      this._newLineOnNextWrite = false;
      this._baseWriteNewline(/* isDeferredNewLine */ true);
      return this;
    }

    if (this._lastCharCode !== CHARS.NEW_LINE) {
      this._baseWriteNewline();
    }

    return this;
  }

  /**
   * Writes a blank line if the last written text was not a blank line.
   */
  blankLineIfLastNot(): this {
    if (this._trailingNewLines < 2) {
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
    if (
      !this._newLineOnNextWrite
      && this._state === STATE_TOP_LEVEL
      && this._queuedIndentation === -1
      && (this._savedIndentationStates === undefined || this._savedIndentationStates.length === 0)
    ) {
      const text = this._lastCharCode !== CHARS.NEW_LINE ? this._doubleNewLine : this._newLine;
      this._currentText += text;
      this._length += text.length;
      this._lastCharCode = CHARS.NEW_LINE;
      this._trailingNewLines = 2;
      this._isOnFirstLineOfBlock = false;
      if (this._currentText.length >= MAX_CHUNK_LENGTH) {
        this._flushCurrentText();
      }
      return this;
    }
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

    const quoteChar = this._quoteChar;
    const escaped = escapeForWithinString(text, quoteChar);
    if (this._state <= STATE_TEMPLATE_EXPR && this._lastCharCode !== CHARS.BACK_SLASH) {
      const indent = (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE)
        ? this._getCurrentIndentText()
        : "";
      if (escaped === text) {
        this._appendQuotedInline(indent, quoteChar, escaped);
        return this;
      }
      let newlineIndex = getLastEscapedFirstNewLineIndex();
      if (newlineIndex === -1) {
        this._appendQuotedInline(indent, quoteChar, escaped);
        return this;
      }
      if (
        this._newLine === "\n"
        && this._queuedIndentation === -1
        && (this._savedIndentationStates === undefined || this._savedIndentationStates.length === 0)
      ) {
        this._isOnFirstLineOfBlock = false;
        this._appendQuotedInline(indent, quoteChar, escaped);
        return this;
      }
      // multiline escaped string: continuation lines stay inside the quote (no indentation)
      if (indent.length > 0) {
        this._appendSpacesOrTabsRaw(indent, this._indentCharCode);
      }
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
      const tail = escaped.slice(start);
      this._currentText += tail + quoteChar;
      this._length += tail.length + 1;
      this._lastCharCode = this._quoteCharCode;
      this._trailingNewLines = 0;
      if (this._currentText.length >= MAX_CHUNK_LENGTH) {
        this._flushCurrentText();
      }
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
      this._writeSpacesOrTabsNoDeferredNewLine(" ", CHARS.SPACE);
    }

    return this;
  }

  /**
   * Writes a space.
   * @param times - Number of times to write a space.
   */
  space(times = 1): this {
    if (times === 1) {
      return this._writeSpacesOrTabs(" ", CHARS.SPACE);
    }
    if (times < 0 || !Number.isFinite(times)) {
      throw new RangeError(`Invalid count value: ${times}`);
    }
    const text = " ".repeat(times);
    if (text.length === 0) {
      return this;
    }
    return this._writeSpacesOrTabs(text, CHARS.SPACE);
  }

  /**
   * Writes a tab if the last character was not a tab.
   */
  tabIfLastNot(): this {
    this._newLineIfNewLineOnNextWrite();

    if (this._lastCharCode !== CHARS.TAB) {
      this._writeSpacesOrTabsNoDeferredNewLine("\t", CHARS.TAB);
    }

    return this;
  }

  /**
   * Writes a tab.
   * @param times - Number of times to write a tab.
   */
  tab(times = 1): this {
    if (times === 1) {
      return this._writeSpacesOrTabs("\t", CHARS.TAB);
    }
    if (times < 0 || !Number.isFinite(times)) {
      throw new RangeError(`Invalid count value: ${times}`);
    }
    const text = "\t".repeat(times);
    if (text.length === 0) {
      return this;
    }
    return this._writeSpacesOrTabs(text, CHARS.TAB);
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
    const len = text ? text.length : 0;
    if (this._state === STATE_TOP_LEVEL && len > 0) {
      const hitIndex = findTopLevelOrNewLine(text);
      if (hitIndex === -1) {
        this._newLineIfNewLineOnNextWrite();
        const indent = (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE)
          ? this._getCurrentIndentText()
          : "";
        const lastChar = text.charCodeAt(len - 1);
        if (indent.length === 0) {
          this._currentText += text;
          this._length += len;
          this._lastCharCode = lastChar;
          if (lastChar !== CHARS.CARRIAGE_RETURN) {
            this._trailingNewLines = 0;
          } else if (len > 1) {
            this._updateTrailingNewLinesForCr(text);
          }
        } else {
          this._currentText += indent + text;
          this._length += indent.length + len;
          this._lastCharCode = lastChar;
          this._trailingNewLines = 0;
        }
        if (this._currentText.length >= MAX_CHUNK_LENGTH) {
          this._flushCurrentText();
        }
        return this;
      }

      this._newLineIfNewLineOnNextWrite();
      if (text.charCodeAt(hitIndex) === CHARS.NEW_LINE) {
        this._writeIndentingNewLinesFrom(text, hitIndex);
      } else {
        const newlineIndex = text.indexOf("\n", hitIndex + 1);
        if (newlineIndex === -1) {
          this._writeIndividualFrom(text, hitIndex);
        } else {
          this._writeIndentingNewLinesFrom(text, newlineIndex, /* knownHasSpecialChar */ true);
        }
      }
      return this;
    }

    this._newLineIfNewLineOnNextWrite();
    this._writeIndentingNewLines(text);
    return this;
  }

  /**
   * Writes text to exit a comment if in a comment.
   */
  closeComment(): this {
    const state = this._state;

    if (state === STATE_LINE_COMMENT) {
      this.newLine();
    } else if (state === STATE_BLOCK_COMMENT || state === STATE_BLOCK_COMMENT_JUST_OPENED) {
      this._newLineIfNewLineOnNextWrite();
      if (this._lastCharCode !== CHARS.NEW_LINE) {
        this.spaceIfLastNot();
      }
      this.write("*/");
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
    if (!(pos >= 0 && pos <= textLength && Number.isInteger(pos))) {
      if (pos < 0) {
        throw new Error(`Provided position of '${pos}' was less than zero.`);
      }
      if (pos > textLength) {
        throw new Error(`Provided position of '${pos}' was greater than the text length of '${textLength}'.`);
      }
      if (Number.isNaN(pos)) {
        throw new Error("Provided position cannot be NaN.");
      }
      throw new Error(`Provided position of '${pos}' was not an integer.`);
    }

    const insertLen = text.length;
    if (insertLen === 0) {
      return this;
    }
    if (pos === textLength) {
      return this.write(text);
    }

    if (pos === 0 && this._texts === undefined && this._currentText.length + insertLen <= FLATTEN_FLUSH_THRESHOLD) {
      this._currentText = text + this._currentText;
    } else {
      this._flushCurrentText();
      const texts = this._texts!;
      let index = -1;
      let localIndex = 0;

      if (pos < textLength / 2) {
        // start searching from the front
        let endPos = 0;
        for (let i = 0; i < texts.length; i++) {
          const textItem = texts[i];
          const startPos = endPos;
          endPos += textItem.length;
          if (endPos >= pos) {
            index = i;
            localIndex = pos - startPos;
            break;
          }
        }
      } else {
        // start searching from the back
        let startPos = textLength;
        for (let i = texts.length - 1; i >= 0; i--) {
          const textItem = texts[i];
          startPos -= textItem.length;
          if (startPos <= pos) {
            index = i;
            localIndex = pos - startPos;
            break;
          }
        }
      }

      if (index === -1) {
        throw new Error("Unhandled situation inserting. This should never happen.");
      }

      if (localIndex === 0) {
        if (index === 0) {
          texts.unshift(text);
        } else {
          texts.splice(index, 0, text);
        }
      } else if (localIndex === texts[index].length) {
        texts.splice(index + 1, 0, text);
      } else {
        const textItem = texts[index];
        const startText = textItem.substring(0, localIndex);
        const endText = textItem.substring(localIndex);
        texts.splice(index, 1, startText, text, endText);
      }
    }

    this._length += insertLen;
    if (pos < this._blockCommentEndPos) {
      this._blockCommentEndPos += insertLen;
    } else if (pos === this._blockCommentEndPos) {
      this._blockCommentEndPos = -1;
    }
    if (pos <= this._lineCommentEndPos) {
      this._lineCommentEndPos += insertLen;
    }
    if (this._lastCharCode === CHARS.NEW_LINE || this._lastCharCode === CHARS.CARRIAGE_RETURN) {
      this._recomputeTrailingNewLines();
    }

    return this;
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
    return this._state >= STATE_LINE_COMMENT && this._state <= STATE_BLOCK_COMMENT_JUST_OPENED;
  }

  /**
   * Gets if the writer is currently at the start of the first line of the text, block, or indentation block.
   */
  isAtStartOfFirstLineOfBlock(): boolean {
    return this._isOnFirstLineOfBlock && (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE);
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
    return this._state >= STATE_DOUBLE_QUOTE && this._state <= STATE_TEMPLATE_STRING;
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
    return this._lastCharCode === -1 ? undefined : String.fromCharCode(this._lastCharCode);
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

    // flush larger buffers into _texts so interleaving writes with endsWith doesn't flatten the same ConsString repeatedly,
    // while keeping small _currentText buffers un-flushed to avoid fragmenting _texts
    if (this._currentText.length > FLATTEN_FLUSH_THRESHOLD) {
      this._flushCurrentText();
    }

    const currentText = this._currentText;
    const currentLen = currentText.length;
    if (currentLen >= textLength) {
      return currentText.endsWith(text);
    }

    let textIndex = textLength - 1;
    if (currentLen > 0) {
      // last char was already verified against _lastCharCode above
      textIndex--;
      for (let j = currentLen - 2; j >= 0; j--) {
        if (text.charCodeAt(textIndex) !== currentText.charCodeAt(j)) {
          return false;
        }
        textIndex--;
      }
    }

    const texts = this._texts!;
    const lastChunkIndex = texts.length - 1;
    if (currentLen === 0) {
      const lastChunk = texts[lastChunkIndex];
      if (lastChunk.length >= textLength) {
        return lastChunk.endsWith(text);
      }
    }

    for (let i = lastChunkIndex; i >= 0; i--) {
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
    if (this._currentText.length > FLATTEN_FLUSH_THRESHOLD) {
      this._flushCurrentText();
    }
    let index = this._length;
    const currentText = this._currentText;
    for (let j = currentText.length - 1; j >= 0; j--) {
      index--;
      const result = action(currentText[j], index);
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
          const result = action(chunk[j], index);
          if (result != null) {
            return result;
          }
        }
      }
    }
    return undefined;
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
    if (this._currentText.length > FLATTEN_FLUSH_THRESHOLD) {
      this._flushCurrentText();
    }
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
      texts[0] = texts.join("");
      texts.length = 1;
    }

    return texts[0] || "";
  }

  /** @internal */
  private _runIndentedBlockBody(block?: () => void) {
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

  /** @internal */
  private _writeOpenBlock(addLeadingSpace: boolean) {
    let prefix: string;
    if (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE) {
      const indent = this._getCurrentIndentText();
      prefix = indent.length === 0 ? this._openBlockNewLine : indent + this._openBlockNewLine;
    } else if (addLeadingSpace && this._lastCharCode !== CHARS.SPACE) {
      prefix = this._spaceOpenBlockNewLine;
    } else {
      prefix = this._openBlockNewLine;
    }
    this._currentText += prefix;
    this._length += prefix.length;
    this._lastCharCode = CHARS.NEW_LINE;
    this._trailingNewLines = 1;
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
    if (this._queuedIndentation !== -1 || (this._savedIndentationStates !== undefined && this._savedIndentationStates.length > 0)) {
      this._dequeueQueuedIndentation(false, CHARS.OPEN_BRACE);
    }
  }

  /** @internal */
  private _writeCloseBlock() {
    if (this._newLineOnNextWrite) {
      this._newLineOnNextWrite = false;
      this._baseWriteNewline(/* isDeferredNewLine */ true);
    } else if (this._lastCharCode !== CHARS.NEW_LINE) {
      this._baseWriteNewline();
    }
    const indent = this._getCurrentIndentText();
    const text = indent.length === 0 ? "}" : indent + "}";
    this._currentText += text;
    this._length += text.length;
    this._lastCharCode = CHARS.CLOSE_BRACE;
    this._trailingNewLines = 0;
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
  }

  /** @internal */
  private _appendQuotedInline(indent: string, quoteChar: string, escaped: string) {
    // append directly so V8 does not flatten quoteChar + escaped + quoteChar just to read its last charCode
    this._currentText += indent.length === 0
      ? quoteChar + escaped + quoteChar
      : indent + quoteChar + escaped + quoteChar;
    this._length += indent.length + escaped.length + 2;
    this._lastCharCode = this._quoteCharCode;
    this._trailingNewLines = 0;
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
  }

  /** @internal */
  private _writeSpacesOrTabs(text: string, charCode: number): this {
    this._newLineIfNewLineOnNextWrite();
    return this._writeSpacesOrTabsNoDeferredNewLine(text, charCode);
  }

  /** @internal */
  private _writeSpacesOrTabsNoDeferredNewLine(text: string, charCode: number): this {
    if (this._state === STATE_TOP_LEVEL) {
      const indent = (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE)
        ? this._getCurrentIndentText()
        : "";
      this._currentText += indent.length === 0 ? text : indent + text;
      this._length += indent.length + text.length;
      this._lastCharCode = charCode;
      this._trailingNewLines = 0;
      if (this._currentText.length >= MAX_CHUNK_LENGTH) {
        this._flushCurrentText();
      }
      return this;
    }
    if (!this.isInString()) {
      if (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE) {
        this._writeIndentation();
        this._lineStartIndentLength = 0;
      }
    }
    if (this._state >= STATE_PENDING_SLASH_NON_REGEX) {
      this._updateInternalState(text);
    } else if (this._state === STATE_BLOCK_COMMENT_JUST_OPENED) {
      this._state = STATE_BLOCK_COMMENT;
    }
    this._appendSpacesOrTabsRaw(text, charCode);
    return this;
  }

  /** @internal */
  private _appendSpacesOrTabsRaw(text: string, charCode: number) {
    this._currentText += text;
    this._length += text.length;
    this._lastCharCode = charCode;
    this._trailingNewLines = 0;
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
  }

  /** @internal */
  private _writeIndentingNewLines(text: string) {
    if (!text) {
      this._writeIndividual("");
      return;
    }

    const newlineIndex = text.indexOf("\n");
    if (newlineIndex === -1) {
      this._writeIndividual(text);
      return;
    }

    this._writeIndentingNewLinesFrom(text, newlineIndex);
  }

  /** @internal */
  private _writeIndentingNewLinesFrom(text: string, newlineIndex: number, knownHasSpecialChar = false) {
    const len = text.length;
    if (
      !knownHasSpecialChar
      && this._state === STATE_TOP_LEVEL
      && this._queuedIndentation === -1
      && (this._savedIndentationStates === undefined || this._savedIndentationStates.length === 0)
      && !PLAIN_MULTILINE_RE.test(text)
    ) {
      if (this._currentIndentation === 0 && this._newLine === "\n" && text.indexOf("\r") === -1) {
        this._currentText += text;
        this._length += len;
        const lastChar = text.charCodeAt(len - 1);
        this._lastCharCode = lastChar;
        if (lastChar !== CHARS.NEW_LINE) {
          this._trailingNewLines = 0;
        } else if (len >= 2 && text.charCodeAt(len - 2) === CHARS.NEW_LINE) {
          this._trailingNewLines = 2;
        } else if (len === 1) {
          if (this._trailingNewLines < 2) {
            this._trailingNewLines++;
          }
        } else {
          this._trailingNewLines = 1;
        }
        this._isOnFirstLineOfBlock = false;
        if (this._currentText.length >= MAX_CHUNK_LENGTH) {
          this._flushCurrentText();
        }
        return;
      }

      this._writePlainMultiline(text, newlineIndex);
      return;
    }

    let start = 0;
    let nl = newlineIndex;
    while (nl !== -1) {
      const end = nl > start && text.charCodeAt(nl - 1) === CHARS.CARRIAGE_RETURN
        ? nl - 1
        : nl;
      if (end > start) {
        this._writeIndividual(text.slice(start, end));
      }
      this._baseWriteNewline();
      start = nl + 1;
      nl = text.indexOf("\n", start);
    }

    if (start < len) {
      this._writeIndividual(text.slice(start));
    }
  }

  /** @internal */
  private _writePlainMultiline(text: string, firstNewLineIndex: number) {
    const len = text.length;
    const indent = this._getCurrentIndentText();
    const indentLen = indent.length;
    const newLine = this._newLine;
    let atLineStart = this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE;
    let trailingNewLines = this._trailingNewLines;
    let start = 0;
    let nl = firstNewLineIndex;
    let out = "";

    while (nl !== -1) {
      const end = nl > start && text.charCodeAt(nl - 1) === CHARS.CARRIAGE_RETURN
        ? nl - 1
        : nl;
      if (end > start) {
        if (atLineStart && indentLen > 0) {
          out += indent;
          trailingNewLines = 1;
        } else if (text.charCodeAt(end - 1) !== CHARS.CARRIAGE_RETURN) {
          trailingNewLines = 1;
        } else {
          let allCr = true;
          for (let k = end - 2; k >= start; k--) {
            if (text.charCodeAt(k) !== CHARS.CARRIAGE_RETURN) {
              allCr = false;
              break;
            }
          }
          if (!allCr) {
            trailingNewLines = 1;
          } else if (trailingNewLines < 2) {
            trailingNewLines++;
          }
        }
        out += text.slice(start, end) + newLine;
      } else {
        out += newLine;
        if (trailingNewLines < 2) {
          trailingNewLines++;
        }
      }
      atLineStart = true;
      start = nl + 1;
      nl = text.indexOf("\n", start);
    }

    let lastChar = CHARS.NEW_LINE;
    if (start < len) {
      const tail = text.slice(start);
      if (indentLen > 0) {
        out += indent + tail;
        trailingNewLines = 0;
      } else {
        out += tail;
        if (text.charCodeAt(len - 1) !== CHARS.CARRIAGE_RETURN) {
          trailingNewLines = 0;
        } else {
          for (let k = len - 2; k >= start; k--) {
            if (text.charCodeAt(k) !== CHARS.CARRIAGE_RETURN) {
              trailingNewLines = 0;
              break;
            }
          }
        }
      }
      lastChar = text.charCodeAt(len - 1);
    }

    this._currentText += out;
    this._length += out.length;
    this._lastCharCode = lastChar;
    this._trailingNewLines = trailingNewLines;
    this._isOnFirstLineOfBlock = false;
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
  }

  /** @internal */
  private _writeIndividual(s: string) {
    let wroteIndent = false;
    if (!this.isInString()) {
      if (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE) {
        wroteIndent = this._writeIndentation();
      }
    }

    this._updateInternalState(s);
    if (wroteIndent) {
      this._lineStartIndentLength = 0;
    }
    this._internalWrite(s);
  }

  /** @internal */
  private _writeIndividualFrom(s: string, startIndex: number) {
    let wroteIndent = false;
    if (this._lastCharCode === -1 || this._lastCharCode === CHARS.NEW_LINE) {
      wroteIndent = this._writeIndentation();
    }

    this._updateInternalStateFrom(s, startIndex, /* startAtSpecial */ true);
    if (wroteIndent) {
      this._lineStartIndentLength = 0;
    }
    this._internalWrite(s);
  }

  /** @internal */
  private _baseWriteNewline(isDeferredNewLine = false) {
    const state = this._state;
    if (state !== STATE_TOP_LEVEL) {
      if (state === STATE_LINE_COMMENT) {
        this._lineCommentEndPos = this._length - 1;
        this._state = this._getCodeState();
      } else if (state === STATE_BLOCK_COMMENT_JUST_OPENED) {
        this._state = STATE_BLOCK_COMMENT;
      } else if (state >= STATE_REGEX) {
        this._state = this._getCodeState();
      } else if ((state === STATE_DOUBLE_QUOTE || state === STATE_SINGLE_QUOTE) && !this._isNewLineEscaped()) {
        this._state = this._getCodeState();
      }
    }

    const prevCharCode = this._lastCharCode;
    this._internalWriteNewLine();
    this._isOnFirstLineOfBlock = false;
    if (this._queuedIndentation !== -1 || (this._savedIndentationStates !== undefined && this._savedIndentationStates.length > 0)) {
      this._dequeueQueuedIndentation(isDeferredNewLine, prevCharCode);
    }
  }

  /** @internal */
  private _dequeueQueuedIndentation(isDeferredNewLine: boolean, prevCharCode: number) {
    const savedStates = this._savedIndentationStates;
    let cachedWasLastBlock: boolean | undefined;

    if (this._queuedIndentation !== -1) {
      if (isDeferredNewLine && this._skipDequeueOnDeferredNewLine) {
        this._skipDequeueOnDeferredNewLine = false;
      } else {
        if (this._queuedOnlyIfNotBlock && (cachedWasLastBlock ??= wasLastBlock(this, prevCharCode))) {
          this._queuedIndentation = -1;
          this._queuedOnlyIfNotBlock = false;
        } else {
          this._currentIndentation = this._queuedIndentation;
          this._queuedIndentation = -1;
          this._queuedOnlyIfNotBlock = false;
        }
        this._skipDequeueOnDeferredNewLine = false;
      }
    }

    if (savedStates !== undefined) {
      for (let i = 0; i < savedStates.length; i++) {
        const state = savedStates[i];
        if (state.queued === -1) {
          continue;
        }
        if (isDeferredNewLine && state.skipDequeueOnDeferredNewLine) {
          state.skipDequeueOnDeferredNewLine = false;
        } else {
          if (state.queuedOnlyIfNotBlock && (cachedWasLastBlock ??= wasLastBlock(this, prevCharCode))) {
            state.queued = -1;
            state.queuedOnlyIfNotBlock = false;
          } else {
            state.current = state.queued;
            state.queued = -1;
            state.queuedOnlyIfNotBlock = false;
          }
          state.skipDequeueOnDeferredNewLine = false;
        }
      }
    }
  }

  /** @internal */
  private _getCodeState() {
    const stack = this._templateBraceDepthStack;
    return stack !== undefined && stack.length > 0 ? STATE_TEMPLATE_EXPR : STATE_TOP_LEVEL;
  }

  /** @internal */
  private _updateInternalState(str: string) {
    const len = str.length;
    if (len === 0 || this._state === STATE_LINE_COMMENT) {
      return;
    }
    this._updateInternalStateFrom(str, 0, false);
  }

  /** @internal */
  private _updateInternalStateFrom(str: string, startIndex: number, startAtSpecial: boolean) {
    const len = str.length;
    let i = startIndex;

    while (i < len) {
      const state = this._state;

      if (state === STATE_TOP_LEVEL) {
        if (startAtSpecial) {
          startAtSpecial = false;
        } else if (len - i >= RE_SCAN_MIN_LENGTH) {
          TOP_LEVEL_CHAR_RE_G.lastIndex = i;
          if (!TOP_LEVEL_CHAR_RE_G.test(str)) {
            return;
          }
          i = TOP_LEVEL_CHAR_RE_G.lastIndex - 1;
        } else {
          while (i < len) {
            const c = str.charCodeAt(i);
            if (c <= CHARS.BACK_TICK && IS_TOP_LEVEL_CHAR[c] !== 0) {
              break;
            }
            i++;
          }
          if (i >= len) {
            return;
          }
        }

        const currentChar = str.charCodeAt(i);
        if (currentChar === CHARS.FORWARD_SLASH) {
          const nextIndex = this._handleSlashInCode(str, i);
          if (nextIndex === -1) {
            return;
          }
          i = nextIndex;
          continue;
        }
        // DOUBLE_QUOTE, SINGLE_QUOTE, or BACK_TICK
        const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
        if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
          this._state = currentChar === CHARS.DOUBLE_QUOTE
            ? STATE_DOUBLE_QUOTE
            : currentChar === CHARS.SINGLE_QUOTE
            ? STATE_SINGLE_QUOTE
            : STATE_TEMPLATE_STRING;
        }
        i++;
        continue;
      }

      if (state === STATE_DOUBLE_QUOTE || state === STATE_SINGLE_QUOTE) {
        const quoteStr = state === STATE_DOUBLE_QUOTE ? `"` : "'";
        while (i < len) {
          const quoteIndex = str.indexOf(quoteStr, i);
          if (quoteIndex === -1) {
            return;
          }
          const pastChar = quoteIndex === 0 ? this._lastCharCode : str.charCodeAt(quoteIndex - 1);
          i = quoteIndex + 1;
          if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, quoteIndex)) {
            this._state = this._getCodeState();
            break;
          }
        }
        continue;
      }

      if (state === STATE_LINE_COMMENT) {
        return;
      }

      if (state === STATE_BLOCK_COMMENT) {
        if (i === 0 && str.charCodeAt(0) === CHARS.FORWARD_SLASH && this._lastCharCode === CHARS.ASTERISK) {
          this._state = this._getCodeState();
          this._blockCommentEndPos = this._length;
          i = 1;
          continue;
        }
        const closeIndex = str.indexOf("*/", i);
        if (closeIndex === -1) {
          return;
        }
        this._state = this._getCodeState();
        this._blockCommentEndPos = this._length + closeIndex + 1;
        i = closeIndex + 2;
        continue;
      }

      if (state === STATE_BLOCK_COMMENT_JUST_OPENED) {
        const closeIndex = str.indexOf("*/", i);
        if (closeIndex === -1) {
          this._state = STATE_BLOCK_COMMENT;
          return;
        }
        this._state = this._getCodeState();
        this._blockCommentEndPos = this._length + closeIndex + 1;
        i = closeIndex + 2;
        continue;
      }

      if (state === STATE_TEMPLATE_STRING) {
        if (i === 0 && str.charCodeAt(0) === CHARS.OPEN_BRACE && this._lastCharCode === CHARS.DOLLAR_SIGN) {
          i = 1;
          if (!this._isCharEscaped(str, -1)) {
            (this._templateBraceDepthStack ??= []).push(1);
            this._state = STATE_TEMPLATE_EXPR;
            continue;
          }
          if (i >= len) {
            return;
          }
        }

        if (len - i >= RE_SCAN_MIN_LENGTH) {
          while (i < len) {
            TEMPLATE_STRING_RE_G.lastIndex = i;
            if (!TEMPLATE_STRING_RE_G.test(str)) {
              return;
            }
            const hitIndex = TEMPLATE_STRING_RE_G.lastIndex - 1;
            const currentChar = str.charCodeAt(hitIndex);
            i = hitIndex + 1;
            if (currentChar === CHARS.BACK_TICK) {
              const pastChar = hitIndex === 0 ? this._lastCharCode : str.charCodeAt(hitIndex - 1);
              if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, hitIndex)) {
                this._state = this._getCodeState();
                break;
              }
            } else {
              // matched "${" so hitIndex >= 1 and str[hitIndex - 1] === '$'
              const beforeDollar = hitIndex === 1 ? this._lastCharCode : str.charCodeAt(hitIndex - 2);
              if (beforeDollar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, hitIndex - 1)) {
                (this._templateBraceDepthStack ??= []).push(1);
                this._state = STATE_TEMPLATE_EXPR;
                break;
              }
            }
          }
        } else {
          while (i < len) {
            const currentChar = str.charCodeAt(i);
            if (currentChar === CHARS.BACK_TICK) {
              const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
              i++;
              if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i - 1)) {
                this._state = this._getCodeState();
                break;
              }
            } else if (currentChar === CHARS.OPEN_BRACE) {
              const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
              if (pastChar === CHARS.DOLLAR_SIGN) {
                const beforeDollar = i === 1 ? this._lastCharCode : str.charCodeAt(i - 2);
                if (beforeDollar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i - 1)) {
                  (this._templateBraceDepthStack ??= []).push(1);
                  this._state = STATE_TEMPLATE_EXPR;
                  i++;
                  break;
                }
              }
              i++;
            } else {
              i++;
            }
          }
        }
        continue;
      }

      if (state === STATE_TEMPLATE_EXPR) {
        if (len - i >= RE_SCAN_MIN_LENGTH) {
          TEMPLATE_EXPR_RE_G.lastIndex = i;
          if (!TEMPLATE_EXPR_RE_G.test(str)) {
            return;
          }
          i = TEMPLATE_EXPR_RE_G.lastIndex - 1;
        } else {
          while (i < len) {
            const c = str.charCodeAt(i);
            if (c <= CHARS.CLOSE_BRACE && IS_TEMPLATE_EXPR_CHAR[c] !== 0) {
              break;
            }
            i++;
          }
          if (i >= len) {
            return;
          }
        }

        const currentChar = str.charCodeAt(i);
        if (currentChar === CHARS.OPEN_BRACE) {
          const stack = this._templateBraceDepthStack!;
          stack[stack.length - 1]++;
          i++;
          continue;
        }
        if (currentChar === CHARS.CLOSE_BRACE) {
          const stack = this._templateBraceDepthStack!;
          const topIdx = stack.length - 1;
          const nextDepth = stack[topIdx] - 1;
          if (nextDepth === 0) {
            stack.pop();
            this._state = STATE_TEMPLATE_STRING;
          } else {
            stack[topIdx] = nextDepth;
          }
          i++;
          continue;
        }
        if (currentChar === CHARS.FORWARD_SLASH) {
          const nextIndex = this._handleSlashInCode(str, i);
          if (nextIndex === -1) {
            return;
          }
          i = nextIndex;
          continue;
        }
        // DOUBLE_QUOTE, SINGLE_QUOTE, or BACK_TICK
        const pastChar = i === 0 ? this._lastCharCode : str.charCodeAt(i - 1);
        if (pastChar !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
          this._state = currentChar === CHARS.DOUBLE_QUOTE
            ? STATE_DOUBLE_QUOTE
            : currentChar === CHARS.SINGLE_QUOTE
            ? STATE_SINGLE_QUOTE
            : STATE_TEMPLATE_STRING;
        }
        i++;
        continue;
      }

      if (state === STATE_REGEX) {
        while (i < len) {
          const currentChar = str.charCodeAt(i);
          if (currentChar === CHARS.FORWARD_SLASH) {
            if ((i === 0 ? this._lastCharCode : str.charCodeAt(i - 1)) !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
              this._state = this._getCodeState();
              i++;
              break;
            }
          } else if (currentChar === CHARS.OPEN_BRACKET) {
            if ((i === 0 ? this._lastCharCode : str.charCodeAt(i - 1)) !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
              this._state = STATE_REGEX_CHAR_CLASS;
              i++;
              break;
            }
          } else if (currentChar === CHARS.CARRIAGE_RETURN || currentChar === CHARS.NEW_LINE) {
            this._state = this._getCodeState();
            i++;
            break;
          }
          i++;
        }
        continue;
      }

      if (state === STATE_REGEX_CHAR_CLASS) {
        while (i < len) {
          const currentChar = str.charCodeAt(i);
          if (currentChar === CHARS.CLOSE_BRACKET) {
            if ((i === 0 ? this._lastCharCode : str.charCodeAt(i - 1)) !== CHARS.BACK_SLASH || !this._isCharEscaped(str, i)) {
              this._state = STATE_REGEX;
              i++;
              break;
            }
          } else if (currentChar === CHARS.CARRIAGE_RETURN || currentChar === CHARS.NEW_LINE) {
            this._state = this._getCodeState();
            i++;
            break;
          }
          i++;
        }
        continue;
      }

      // STATE_PENDING_SLASH_NON_REGEX | STATE_PENDING_SLASH_REGEX | STATE_PENDING_SLASH_REGEX_EXCEPT_GT
      const currentChar = str.charCodeAt(i);
      if (currentChar === CHARS.FORWARD_SLASH) {
        this._state = STATE_LINE_COMMENT;
        return;
      } else if (currentChar === CHARS.ASTERISK) {
        this._blockCommentSlashKind = state;
        this._state = STATE_BLOCK_COMMENT_JUST_OPENED;
        i++;
        continue;
      } else if (
        (state === STATE_PENDING_SLASH_REGEX
          || (state === STATE_PENDING_SLASH_REGEX_EXCEPT_GT && currentChar !== GREATER_THAN_CHAR_CODE))
        && currentChar !== CHARS.NEW_LINE && currentChar !== CHARS.CARRIAGE_RETURN
      ) {
        this._state = currentChar === CHARS.OPEN_BRACKET ? STATE_REGEX_CHAR_CLASS : STATE_REGEX;
        i++;
        continue;
      }
      this._state = this._getCodeState();
    }
  }

  /** @internal */
  private _handleSlashInCode(str: string, slashIndex: number) {
    if (slashIndex + 1 < str.length) {
      const nextChar = str.charCodeAt(slashIndex + 1);
      if (nextChar === CHARS.FORWARD_SLASH) {
        this._state = STATE_LINE_COMMENT;
        return -1;
      } else if (nextChar === CHARS.ASTERISK) {
        this._blockCommentSlashKind = this._getPendingSlashKind(str, slashIndex);
        this._state = STATE_BLOCK_COMMENT_JUST_OPENED;
        return slashIndex + 2;
      }
      const pendingSlash = this._getPendingSlashKind(str, slashIndex);
      if (
        (pendingSlash === STATE_PENDING_SLASH_REGEX
          || (pendingSlash === STATE_PENDING_SLASH_REGEX_EXCEPT_GT && nextChar !== GREATER_THAN_CHAR_CODE))
        && nextChar !== CHARS.NEW_LINE && nextChar !== CHARS.CARRIAGE_RETURN
      ) {
        this._state = nextChar === CHARS.OPEN_BRACKET ? STATE_REGEX_CHAR_CLASS : STATE_REGEX;
        return slashIndex + 2;
      }
      return slashIndex + 1;
    }
    this._state = this._getPendingSlashKind(str, slashIndex);
    return -1;
  }

  /** @internal */
  private _getPendingSlashKind(str: string, slashIndex: number) {
    let offset = 0;
    let prevChar: number | undefined;

    // scan backwards inside str first to avoid helper calls on spaces/tabs/!
    let idx = slashIndex - 1;
    while (idx >= 0) {
      const c = str.charCodeAt(idx);
      if (c === CHARS.SPACE || c === CHARS.TAB || c === EXCLAMATION_CHAR_CODE) {
        idx--;
        offset++;
      } else {
        prevChar = c;
        break;
      }
    }

    if (prevChar === undefined) {
      if (this._lineStartIndentLength > 0) {
        // preceding buffer chars are fresh line-start indentation; skip directly to the preceding newline or BOF
        offset += this._lineStartIndentLength;
        prevChar = this._length > this._lineStartIndentLength ? CHARS.NEW_LINE : undefined;
      } else {
        prevChar = this._getLastCharCodeWithOffset(offset - slashIndex);
        while (prevChar === CHARS.SPACE || prevChar === CHARS.TAB || prevChar === EXCLAMATION_CHAR_CODE) {
          offset++;
          prevChar = this._getLastCharCodeWithOffset(offset - slashIndex);
        }
      }
    }

    if (prevChar === undefined) {
      return STATE_PENDING_SLASH_REGEX;
    }
    if (prevChar === CHARS.FORWARD_SLASH && this._length + slashIndex - 1 - offset === this._blockCommentEndPos) {
      return this._blockCommentSlashKind;
    }
    if (prevChar === CHARS.NEW_LINE || prevChar === CHARS.CARRIAGE_RETURN) {
      return STATE_PENDING_SLASH_REGEX_EXCEPT_GT;
    }
    if (prevChar < 128 && IS_REGEX_PRECEDING_CHAR[prevChar] !== 0) {
      return STATE_PENDING_SLASH_REGEX;
    }
    if (prevChar === PLUS_CHAR_CODE) {
      return this._getCharCodeBefore(str, slashIndex, offset + 1) !== PLUS_CHAR_CODE
        ? STATE_PENDING_SLASH_REGEX
        : STATE_PENDING_SLASH_NON_REGEX;
    }
    if (prevChar === MINUS_CHAR_CODE) {
      return this._getCharCodeBefore(str, slashIndex, offset + 1) !== MINUS_CHAR_CODE
        ? STATE_PENDING_SLASH_REGEX
        : STATE_PENDING_SLASH_NON_REGEX;
    }
    if (prevChar === GREATER_THAN_CHAR_CODE) {
      return this._getCharCodeBefore(str, slashIndex, offset + 1) === EQUALS_CHAR_CODE
        ? STATE_PENDING_SLASH_REGEX
        : STATE_PENDING_SLASH_NON_REGEX;
    }

    // match the 15 regex-preceding keywords directly by their 7 possible ending letters with zero allocations
    let kwOffset = -1;
    let isReturn = false;
    switch (prevChar) {
      case 100: // 'd'
        kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "void");
        if (kwOffset === -1) {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "yield");
        }
        break;
      case 101: // 'e'
        kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "else");
        if (kwOffset === -1) {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "case");
        }
        if (kwOffset === -1) {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "delete");
        }
        break;
      case 102: // 'f'
        kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "typeof");
        if (kwOffset === -1) {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "of");
        }
        if (kwOffset === -1) {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "instanceof");
        }
        break;
      case 110: // 'n'
        kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "return");
        if (kwOffset !== -1) {
          isReturn = true;
        } else {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "in");
        }
        break;
      case 111: // 'o'
        kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "do");
        break;
      case 116: // 't'
        kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "await");
        if (kwOffset === -1) {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "default");
        }
        break;
      case 119: // 'w'
        kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "new");
        if (kwOffset === -1) {
          kwOffset = this._matchKeywordBefore(str, slashIndex, offset, "throw");
        }
        break;
      default:
        return STATE_PENDING_SLASH_NON_REGEX;
    }

    if (kwOffset === -1) {
      return STATE_PENDING_SLASH_NON_REGEX;
    }

    offset = kwOffset;
    let charCode = this._getCharCodeBefore(str, slashIndex, offset);
    if (charCode === HASH_CHAR_CODE) {
      return STATE_PENDING_SLASH_NON_REGEX;
    }
    if (charCode === CHARS.CLOSE_BRACE && this._isUnicodeEscapeEnd(str, slashIndex, offset)) {
      return STATE_PENDING_SLASH_NON_REGEX;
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
      return STATE_PENDING_SLASH_NON_REGEX;
    }
    return isReturn ? STATE_PENDING_SLASH_REGEX : STATE_PENDING_SLASH_REGEX_EXCEPT_GT;
  }

  /** @internal */
  private _matchKeywordBefore(str: string, slashIndex: number, endOffset: number, keyword: string) {
    const kLen = keyword.length;
    const beforeOffset = endOffset + kLen;
    if (beforeOffset <= slashIndex) {
      const startIdx = slashIndex - beforeOffset;
      for (let j = kLen - 2; j >= 0; j--) {
        if (str.charCodeAt(startIdx + j) !== keyword.charCodeAt(j)) {
          return -1;
        }
      }
      const beforeChar = startIdx > 0 ? str.charCodeAt(startIdx - 1) : this._getLastCharCodeWithOffset(0);
      if (beforeChar !== undefined && isIdentifierChar(beforeChar)) {
        return -1;
      }
      return beforeOffset;
    }
    for (let j = kLen - 2, step = 1; j >= 0; j--, step++) {
      if (this._getCharCodeBefore(str, slashIndex, endOffset + step) !== keyword.charCodeAt(j)) {
        return -1;
      }
    }
    const beforeChar = this._getCharCodeBefore(str, slashIndex, beforeOffset);
    if (beforeChar !== undefined && isIdentifierChar(beforeChar)) {
      return -1;
    }
    return beforeOffset;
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
      return this._lastCharCode === -1 ? undefined : this._lastCharCode;
    }
    if (offset >= this._length || offset < 0) {
      return undefined;
    }

    if (this._currentText.length > FLATTEN_FLUSH_THRESHOLD) {
      this._flushCurrentText();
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
    if (this._currentText.length > FLATTEN_FLUSH_THRESHOLD) {
      this._flushCurrentText();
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
    const text = this._getCurrentIndentText();
    if (text.length === 0) {
      return false;
    }
    this._currentText += text;
    this._length += text.length;
    this._lastCharCode = this._indentCharCode;
    this._trailingNewLines = 0;
    this._lineStartIndentLength = text.length;
    if (this._currentText.length >= MAX_CHUNK_LENGTH) {
      this._flushCurrentText();
    }
    return true;
  }

  /** @internal */
  private _getCurrentIndentText() {
    const indent = this._currentIndentation;
    if (indent === 0) {
      return "";
    }
    const cache = this._indentationCache;
    if (cache !== undefined && (indent | 0) === indent && indent < cache.length) {
      return cache[indent];
    }
    return this._computeIndentationText(indent);
  }

  /** @internal */
  private _computeIndentationText(currentIndentation: number) {
    const flooredIndentation = Math.floor(currentIndentation);
    let result = flooredIndentation > 0 ? this._getRepeatedIndentationText(flooredIndentation) : "";
    const overflow = currentIndentation - flooredIndentation;
    if (overflow === 0) {
      return result;
    }

    if (this._useTabs) {
      if (overflow > 0.5) {
        result += this._indentationText;
      }
    } else {
      const portion = Math.round(this._indentationText.length * overflow);
      if (portion > 0) {
        result += this._indentationText.slice(0, portion);
      }
    }
    return result;
  }

  /** @internal */
  private _getRepeatedIndentationText(times: number) {
    const cache = this._indentationCache;
    if (cache !== undefined && (times | 0) === times && times >= 0 && times < cache.length) {
      return cache[times];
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
    if (this._currentText.length > FLATTEN_FLUSH_THRESHOLD) {
      this._flushCurrentText();
    }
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
      let spacesCount = 0;
      let tabsCount = 0;
      for (let i = 0; i < countOrText.length; i++) {
        const charCode = countOrText.charCodeAt(i);
        if (charCode === CHARS.SPACE) {
          spacesCount++;
        } else if (charCode === CHARS.TAB) {
          tabsCount++;
        } else {
          throw new Error("Provided string must be empty or only contain spaces or tabs.");
        }
      }
      return tabsCount + spacesCount / this._indentNumberOfSpaces;
    } else {
      throw new Error("Argument provided must be a string or number.");
    }
  }

  /** @internal */
  private _applyQueuedIndentationForPendingDeferredNewLine() {
    if (this._newLineOnNextWrite && this._queuedIndentation !== -1 && !this._skipDequeueOnDeferredNewLine) {
      if (!this._queuedOnlyIfNotBlock || this._lastCharCode !== CHARS.OPEN_BRACE) {
        this._currentIndentation = this._queuedIndentation;
      }
      this._queuedIndentation = -1;
      this._queuedOnlyIfNotBlock = false;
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
  queued: number;
  queuedOnlyIfNotBlock: boolean;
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

const IS_REGEX_PRECEDING_CHAR = new Uint8Array(128);
for (const ch of "([{,;:?&|^~*%=") {
  IS_REGEX_PRECEDING_CHAR[ch.charCodeAt(0)] = 1;
}

const IS_ASCII_IDENT_CHAR = new Uint8Array(128);
for (let c = 97; c <= 122; c++) {
  IS_ASCII_IDENT_CHAR[c] = 1;
}
for (let c = 65; c <= 90; c++) {
  IS_ASCII_IDENT_CHAR[c] = 1;
}
for (let c = 48; c <= 57; c++) {
  IS_ASCII_IDENT_CHAR[c] = 1;
}
IS_ASCII_IDENT_CHAR[95] = 1;
IS_ASCII_IDENT_CHAR[36] = 1;

// include UTF-16 surrogates because charCodeAt checks single code units rather than decoded code points
const NON_ASCII_IDENTIFIER_CHAR_REGEX = /[\p{ID_Continue}\u200C\u200D\uD800-\uDFFF]/u;

function findTopLevelOrNewLine(str: string) {
  const len = str.length;
  if (len >= RE_SCAN_MIN_LENGTH) {
    TOP_LEVEL_OR_NL_RE_G.lastIndex = 0;
    return TOP_LEVEL_OR_NL_RE_G.test(str) ? TOP_LEVEL_OR_NL_RE_G.lastIndex - 1 : -1;
  }
  for (let i = 0; i < len; i++) {
    const c = str.charCodeAt(i);
    if (c <= CHARS.BACK_TICK && IS_TOP_LEVEL_OR_NL[c] !== 0) {
      return i;
    }
  }
  return -1;
}

function wasLastBlock(writer: CodeBlockWriter, charCodeBeforeNewLine: number): boolean {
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

function isIdentifierChar(charCode: number) {
  return charCode < 128
    ? IS_ASCII_IDENT_CHAR[charCode] !== 0
    : NON_ASCII_IDENTIFIER_CHAR_REGEX.test(String.fromCharCode(charCode));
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
  if (numberSpaces <= MAX_CACHED_SPACE_INDENT_WIDTH) {
    return SPACE_INDENT_CACHES[numberSpaces] ??= createIndentCache(" ".repeat(numberSpaces));
  }
  return undefined;
}

function getIndentationText(useTabs: boolean, numberSpaces: number) {
  if (useTabs) {
    return "\t";
  }
  return " ".repeat(numberSpaces);
}
