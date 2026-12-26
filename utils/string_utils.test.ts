import { describe, expect, it } from "../_test.deps.ts";
import { escapeForWithinString, getStringFromStrOrFunc } from "./string_utils.ts";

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
