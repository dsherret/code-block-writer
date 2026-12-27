import { describe, expect, it } from "../_test.deps.ts";
import { escapeForWithinString, getLastEscapedFirstNewLineIndex, getStringFromStrOrFunc } from "./string_utils.ts";

describe("escapeForWithinString", () => {
  function doTest(input: string, expected: string) {
    expect(escapeForWithinString(input, "\"")).to.equal(expected);
  }

  it("should escape the quotes and newline", () => {
    doTest(`"testing\n this out"`, `\\"testing\\n\\\n this out\\"`);
  });

  function doQuoteTest(input: string, quote: string, expected: string) {
    expect(escapeForWithinString(input, quote)).to.equal(expected);
  }

  it("should escape the single quotes when specified", () => {
    doQuoteTest(`'testing "this" out'`, `'`, `\\'testing "this" out\\'`);
  });

  it("should escape regardless of if the character is already escaped", () => {
    doQuoteTest(`"testing \\"this\\" out"`, `"`, `\\"testing \\\\\\"this\\\\\\" out\\"`);
  });

  it("should escape unicode escape sequences", () => {
    doQuoteTest(`\\u0009`, `"`, `\\\\u0009`);
  });

  it("should escape standalone carriage returns", () => {
    doTest("a\rb", "a\\rb");
    doTest("a\r", "a\\r");
    doTest("a\r\rb", "a\\r\\rb");
    doTest("a\r\r\nb", "a\\r\\r\\n\\\nb");
    doTest("a\r\n\rb", "a\\r\\n\\\n\\rb");
    doTest("\\\r", "\\\\\\r");
  });

  it("should return plain strings unchanged", () => {
    doTest("", "");
    doTest("plain text 'with single quotes'", "plain text 'with single quotes'");
    doQuoteTest(`plain text "with double quotes"`, "'", `plain text "with double quotes"`);
  });

  it("should escape characters at the start and end of strings", () => {
    doTest(`"`, `\\"`);
    doTest(`\\`, `\\\\`);
    doTest(`\n`, `\\n\\\n`);
    doTest(`\r`, `\\r`);
    doTest(`\r\n`, `\\r\\n\\\n`);
    doQuoteTest(`'a`, "'", `\\'a`);
    doQuoteTest(`a'`, "'", `a\\'`);
    doTest(`abc"`, `abc\\"`);
    doTest(`abc\\`, `abc\\\\`);
    doTest(`abc\n`, `abc\\n\\\n`);
    doTest(`abc\r\n`, `abc\\r\\n\\\n`);
  });

  it("should support custom quote characters", () => {
    doQuoteTest("plain text", "`", "plain text");
    doQuoteTest("a`b", "`", "a\\`b");
  });

  it("should handle long plain and escaped strings across the regex threshold", () => {
    const longPlain = "a".repeat(40);
    doTest(longPlain, longPlain);
    doQuoteTest(longPlain, "'", longPlain);

    const longEscaped = "prefix_".repeat(5) + `"mid"\r\nend\\`;
    doTest(longEscaped, "prefix_".repeat(5) + `\\"mid\\"\\r\\n\\\nend\\\\`);

    const longSingleEscaped = "prefix_".repeat(5) + `'mid'\nend`;
    doQuoteTest(longSingleEscaped, "'", "prefix_".repeat(5) + `\\'mid\\'\\n\\\nend`);
  });

  it("should track the first escaped newline index accurately", () => {
    expect(escapeForWithinString("", `"`)).to.equal("");
    expect(getLastEscapedFirstNewLineIndex()).to.equal(-1);

    expect(escapeForWithinString("plain", `"`)).to.equal("plain");
    expect(getLastEscapedFirstNewLineIndex()).to.equal(-1);

    const escapedLf = escapeForWithinString("a\nb", `"`);
    expect(escapedLf).to.equal("a\\n\\\nb");
    expect(getLastEscapedFirstNewLineIndex()).to.equal(4);
    expect(escapedLf[getLastEscapedFirstNewLineIndex()]).to.equal("\n");

    // escaping without a newline resets the index to -1
    expect(escapeForWithinString(`a"b`, `"`)).to.equal(`a\\"b`);
    expect(getLastEscapedFirstNewLineIndex()).to.equal(-1);

    const escapedCrlf = escapeForWithinString("a\r\nb", `"`);
    expect(escapedCrlf).to.equal("a\\r\\n\\\nb");
    expect(getLastEscapedFirstNewLineIndex()).to.equal(6);
    expect(escapedCrlf[getLastEscapedFirstNewLineIndex()]).to.equal("\n");

    const escapedCrCrlf = escapeForWithinString("a\r\r\nb", `"`);
    expect(escapedCrCrlf).to.equal("a\\r\\r\\n\\\nb");
    expect(getLastEscapedFirstNewLineIndex()).to.equal(8);
    expect(escapedCrCrlf[getLastEscapedFirstNewLineIndex()]).to.equal("\n");
  });
});

describe("getStringFromStrOrFunc", () => {
  it("should return a string when given a string", () => {
    expect(getStringFromStrOrFunc("test")).to.equal("test");
  });

  it("should return a string when given a function", () => {
    expect(getStringFromStrOrFunc(() => "test")).to.equal("test");
  });

  it("should return a string when given a function with a null prototype", () => {
    const fn = Object.setPrototypeOf(() => "test", null);
    expect(getStringFromStrOrFunc(fn)).to.equal("test");
  });
});
