import { describe, expect, it } from "./_test.deps.ts";
import CodeBlockWriter from "./mod.ts";

describe("CodeBlockWriter", () => {
  describe("default opts", () => {
    it("should use a \n newline if none is specified", () => {
      const writer = new CodeBlockWriter();
      writer.writeLine("test");
      expect(writer.toString()).to.equal("test\n");
    });
  });

  describe("tests for \\n", () => {
    runTestsForNewLineChar({ newLine: "\n" });
  });

  describe("tests for \\r\\n", () => {
    runTestsForNewLineChar({ newLine: "\r\n" });
  });
});

function runTestsForNewLineChar(opts: { newLine: "\r\n" | "\n" }) {
  function getWriter(additionalOpts: { useSingleQuote?: boolean } = {}) {
    return new CodeBlockWriter({
      newLine: opts.newLine,
      useSingleQuote: additionalOpts.useSingleQuote,
    });
  }

  function doTest(
    expected: string,
    writerCallback: (writer: CodeBlockWriter) => void,
    additionalOpts: { useSingleQuote?: boolean } = {},
  ) {
    const writer = getWriter(additionalOpts);
    writerCallback(writer);
    expect(writer.toString()).to.equal(expected.replace(/\r?\n/g, opts.newLine));
  }

  describe("#write()", () => {
    it("should write a single letter", () => {
      const expected = `a`;

      doTest(expected, writer => {
        writer.write("a");
      });
    });

    it("should write the text", () => {
      const expected = `test`;

      doTest(expected, writer => {
        writer.write("test");
      });
    });

    it("should do nothing if providing a null string", () => {
      const expected = "";

      doTest(expected, writer => {
        writer.write(null as unknown as string);
      });
    });

    it("should indent if it's passed a newline character inside a block", () => {
      const expected = `test {
    inside
    inside
}`;
      doTest(expected, writer => {
        writer.write("test ").block(() => {
          writer.write(`inside${opts.newLine}inside`);
        });
      });
    });

    it("should write all requested newlines", () => {
      const expected = "\n\ntest\n\n";

      doTest(expected, writer => {
        writer.write("\n\ntest\n\n");
      });
    });

    it("should not write indentation between newlines", () => {
      const expected = "    test\n\n    test";

      doTest(expected, writer => {
        writer.setIndentationLevel(1);
        writer.write("test\n\ntest");
      });
    });

    it("should indent if passed an empty string at the start of a newline within a block", () => {
      const expected = `test {\n    inside\n    \n}`;
      doTest(expected, writer => {
        writer.write("test ").block(() => {
          writer.writeLine(`inside`);
          writer.write("");
        });
      });
    });
  });

  describe("#block()", () => {
    it("should allow an empty block", () => {
      const expected = `test {
}`;
      doTest(expected, writer => {
        writer.write("test").block();
      });
    });

    it("should write text inside a block", () => {
      const expected = `test {
    inside
}`;
      doTest(expected, writer => {
        writer.write("test").block(() => {
          writer.write("inside");
        });
      });
    });

    it("should write text inside a block inside a block", () => {
      const expected = `test {
    inside {
        inside again
    }
}`;

      doTest(expected, writer => {
        writer.write("test").block(() => {
          writer.write("inside").block(() => {
            writer.write("inside again");
          });
        });
      });
    });

    it("should not do an extra space if there was a space added before the block", () => {
      const expected = `test {
    inside
}`;
      doTest(expected, writer => {
        writer.write("test ").block(() => {
          writer.write("inside");
        });
      });
    });

    it("should put the brace on the next line if there is a newline before it", () => {
      const expected = `test
{
    inside
}`;
      doTest(expected, writer => {
        writer.writeLine("test").block(() => {
          writer.writeLine("inside");
        });
      });
    });

    it("should not add an extra newline if the last character written in the block was a newline", () => {
      const expected = `test {
    inside
}`;
      doTest(expected, writer => {
        writer.write("test ").block(() => {
          writer.writeLine("inside");
        });
      });
    });

    it("should add a newline after the block when writing afterwards", () => {
      const expected = `{
    t;
}
 `;
      doTest(expected, writer => {
        writer.block(() => writer.write("t;")).write(" ");
      });
    });

    it("should not add a newline after the block when doing a condition call and the conditions are false", () => {
      const expected = `{
    t;
}`;
      doTest(expected, writer => {
        writer.block(() => writer.write("t;"))
          .conditionalWrite(false, " ")
          .conditionalWriteLine(false, " ")
          .conditionalNewLine(false)
          .conditionalBlankLine(false);
      });
    });

    it("should not indent when in a string", () => {
      const expected = "block {\n    const t = `\nt`;\n    const u = 1;\n}";

      doTest(expected, writer => {
        writer.write("block").block(() => {
          writer.write("const t = `\nt`;\nconst u = 1;");
        });
      });
    });

    it("should indent when in a comment", () => {
      const expected = "block {\n    const t = /*\n    const u = 1;*/\n}";

      doTest(expected, writer => {
        writer.write("block").block(() => {
          writer.write("const t = /*\nconst u = 1;*/");
        });
      });
    });

    it("should restore indentation state if the callback throws", () => {
      const writer = getWriter();
      writer.setIndentationLevel(1);
      expect(() =>
        writer.block(() => {
          throw new Error("boom");
        })
      ).to.throw("boom");
      expect(writer.getIndentationLevel()).to.equal(1);
      expect(writer.isOnFirstLineOfBlock()).to.equal(false);
    });
  });

  describe("#inlineBlock()", () => {
    it("should allow an empty inline block", () => {
      const expected = `someCall({\n});`;

      doTest(expected, writer => {
        writer.write("someCall(").inlineBlock().write(");");
      });
    });

    it("should do an inline block correctly", () => {
      const expected = `someCall({\n    console.log();\n});`;

      doTest(expected, writer => {
        writer.write("someCall(").inlineBlock(() => {
          writer.write("console.log();");
        }).write(");");
      });
    });

    it("should restore indentation state if the callback throws", () => {
      const writer = getWriter();
      writer.setIndentationLevel(1);
      expect(() =>
        writer.inlineBlock(() => {
          throw new Error("boom");
        })
      ).to.throw("boom");
      expect(writer.getIndentationLevel()).to.equal(1);
      expect(writer.isOnFirstLineOfBlock()).to.equal(false);
    });
  });

  describe("#indent()", () => {
    describe("number argument", () => {
      it("should indent as necessary", () => {
        const expected = `test\n    test`;

        doTest(expected, writer => {
          writer.writeLine("test").indent().write("test");
        });
      });

      it("should indent multiple times when specifying an argument", () => {
        const expected = `test\n        test`;

        doTest(expected, writer => {
          writer.writeLine("test").indent(2).write("test");
        });
      });

      it("should do nothing when providing 0", () => {
        doTest("", writer => {
          writer.setIndentationLevel(1).indent(0);
        });
        doTest("{\n    a\n}", writer => {
          writer.block(() => writer.write("a")).indent(0);
        });
      });

      it("should throw without mutating when providing a negative number", () => {
        const writer = getWriter();
        writer.block(() => writer.write("a"));
        expect(() => writer.indent(-1)).to.throw();
        expect(writer.toString()).to.equal(`{${opts.newLine}    a${opts.newLine}}`);
      });
    });

    describe("block argument", () => {
      it("should not prepend a newline when empty on an empty writer", () => {
        doTest("a", writer => {
          writer.indent(() => {}).write("a");
        });
      });

      it("should restore indentation state if the callback throws", () => {
        const writer = getWriter();
        writer.setIndentationLevel(1);
        expect(() =>
          writer.indent(() => {
            throw new Error("boom");
          })
        ).to.throw("boom");
        expect(writer.getIndentationLevel()).to.equal(1);
        expect(writer.isOnFirstLineOfBlock()).to.equal(false);
      });

      it("should indent text inside a block", () => {
        const expected = `test\n    inside`;
        doTest(expected, writer => {
          writer.write("test").indent(() => {
            writer.write("inside");
          });
        });
      });

      it("should not do a newline on the first line", () => {
        const expected = `    inside`;
        doTest(expected, writer => {
          writer.indent(() => {
            writer.write("inside");
          });
        });
      });

      it("should not do a newline at the start if the last was a new line", () => {
        const expected = `test\n    inside`;
        doTest(expected, writer => {
          writer.writeLine("test").indent(() => {
            writer.write("inside");
          });
        });
      });

      it("should not do a newline at the end if the last was a new line", () => {
        const expected = `    inside\ntest`;
        doTest(expected, writer => {
          writer.indent(() => {
            writer.writeLine("inside");
          }).write("test");
        });
      });

      it("should indent text inside a block inside a block", () => {
        const expected = `test
    inside
        inside again
test`;

        doTest(expected, writer => {
          writer.write("test").indent(() => {
            writer.write("inside").indent(() => {
              writer.write("inside again");
            });
          });
          writer.write("test");
        });
      });

      it("should not indent when in a string", () => {
        const expected = "block\n    const t = `\nt`;\n    const u = 1;";

        doTest(expected, writer => {
          writer.write("block").indent(() => {
            writer.write("const t = `\nt`;\nconst u = 1;");
          });
        });
      });

      it("should indent when in a comment", () => {
        const expected = "block\n    const t = /*\n    const u = 1;*/";

        doTest(expected, writer => {
          writer.write("block").indent(() => {
            writer.write("const t = /*\nconst u = 1;*/");
          });
        });
      });
    });
  });

  describe("#writeLine()", () => {
    it("should write some text on a line", () => {
      const expected = `test\n`;

      doTest(expected, writer => {
        writer.writeLine("test");
      });
    });

    it("should start writing on a newline if the last one was just writing", () => {
      const expected = `test\ntest\ntest\n`;

      doTest(expected, writer => {
        writer.writeLine("test").write("test").writeLine("test");
      });
    });

    it("should not create a newline between two writeLines", () => {
      const expected = `test\ntest\n`;

      doTest(expected, writer => {
        writer.writeLine("test").writeLine("test");
      });
    });

    it("should indent if passed an empty string at the start of a newline within a block", () => {
      const expected = `test {\n    inside\n    \n}`;
      doTest(expected, writer => {
        writer.write("test ").block(() => {
          writer.writeLine(`inside`);
          writer.writeLine("");
        });
      });
    });
  });

  describe("#blankLineIfLastNot()", () => {
    it("should do a blank line if the last text was not a newline", () => {
      const expected = `test\n\n`;

      doTest(expected, writer => {
        writer.write("test").blankLineIfLastNot();
      });
    });

    it("should do a blank line if the last text was a newline", () => {
      const expected = `test\n\n`;

      doTest(expected, writer => {
        writer.writeLine("test").blankLineIfLastNot();
      });
    });

    it("should not do a blank line if the last text was a blank line", () => {
      const expected = `test\n\n`;

      doTest(expected, writer => {
        writer.write("test").blankLine().blankLineIfLastNot();
      });
    });
  });

  describe("#blankLine()", () => {
    it("should do a blank line if the last text was not a new line", () => {
      const expected = `test\n\ntest`;

      doTest(expected, writer => {
        writer.write("test").blankLine().write("test");
      });
    });

    it("should do a blank line if the last text was a newline", () => {
      const expected = `test\n\ntest`;

      doTest(expected, writer => {
        writer.writeLine("test").blankLine().write("test");
      });
    });

    it("should do a blank line if the last was a blank line", () => {
      const expected = `test\n\n\ntest`;

      doTest(expected, writer => {
        writer.writeLine("test").blankLine().blankLine().write("test");
      });
    });
  });

  describe("#conditionalBlankLine()", () => {
    it("should write when the condition is true", () => {
      doTest("t\n\n", writer => {
        writer.write("t").conditionalBlankLine(true);
      });
    });

    it("should not write when the condition is false", () => {
      doTest("t", writer => {
        writer.write("t").conditionalBlankLine(false);
      });
    });

    it("should not write when the condition is undefined", () => {
      doTest("t", writer => {
        writer.write("t").conditionalBlankLine(undefined);
      });
    });
  });

  describe("#newLineIfLastNot()", () => {
    it("should do a newline if the last text was not a newline", () => {
      const expected = `test\n`;

      doTest(expected, writer => {
        writer.write("test").newLineIfLastNot();
      });
    });

    it("should not do a newline if the last text was a newline", () => {
      const expected = `test\n`;

      doTest(expected, writer => {
        writer.writeLine("test").newLineIfLastNot();
      });
    });
  });

  describe("#newLine()", () => {
    it("should do a newline when writing", () => {
      const expected = `test\n`;

      doTest(expected, writer => {
        writer.write("test").newLine();
      });
    });

    it("should do a newline after doing a newline", () => {
      const expected = `test\n\ntext`;

      doTest(expected, writer => {
        writer.write("test").newLine().newLine().write("text");
      });
    });

    it("should allow doing a newline at the start", () => {
      const expected = `\n`;

      doTest(expected, writer => {
        writer.newLine();
      });
    });

    it("should allow doing a newline after doing a block", () => {
      const expected = `test {\n\n    test\n}`;

      doTest(expected, writer => {
        writer.write("test").block(() => {
          writer.newLine().writeLine("test");
        });
      });
    });

    it("should allow doing a newline if the last line was a blank line (allow consecutive blank lines)", () => {
      const expected = `test\n\n\ntext`;

      doTest(expected, writer => {
        writer.write("test").newLine().newLine().newLine().write("text");
      });
    });

    it("should do a newline if a string causes it to not be a consecutive blank line", () => {
      const expected = `test\na\n`;

      doTest(expected, writer => {
        writer.write("test").newLine().write("a").newLine();
      });
    });

    it("should be allowed to have two newlines at the end of a file", () => {
      const expected = `text\n\n`;

      doTest(expected, writer => {
        writer.write("text").newLine().newLine();
      });
    });

    it("should indent if it's passed a newline character inside a block", () => {
      const expected = `test {
    inside
    inside
}`;
      doTest(expected, writer => {
        writer.write("test ").block(() => {
          writer.writeLine(`inside${opts.newLine}inside`);
        });
      });
    });
  });

  describe("#quote()", () => {
    it("should write out a double quote character", () => {
      const expected = `"`;
      doTest(expected, writer => {
        writer.quote();
      });
    });

    it("should write out a single quote character", () => {
      const expected = `'`;
      doTest(expected, writer => {
        writer.quote();
      }, { useSingleQuote: true });
    });

    it("should write out text surrounded by quotes", () => {
      const expected = `"test"`;
      doTest(expected, writer => {
        writer.quote("test");
      });
    });

    it("should write out text surrounded by quotes and escape quotes and new lines", () => {
      const expected = `"te\\"\\r\\n\\\r\nst"`;
      doTest(expected, writer => {
        writer.quote("te\"\r\nst");
      });
    });

    it("should escape standalone carriage returns", () => {
      const expected = `"a\\rb"`;
      doTest(expected, writer => {
        writer.quote("a\rb");
        expect(writer.isInString()).to.equal(false);
      });
    });
  });

  describe("#spaceIfLastNot()", () => {
    it("should do a space at the beginning of the file", () => {
      const expected = ` `;

      doTest(expected, writer => {
        writer.spaceIfLastNot();
      });
    });

    it("should do a space if the last character wasn't a space", () => {
      const expected = `test `;

      doTest(expected, writer => {
        writer.write("test").spaceIfLastNot();
      });
    });

    it("should not do a space if the last character was a space", () => {
      const expected = `test `;

      doTest(expected, writer => {
        writer.write("test").spaceIfLastNot().spaceIfLastNot();
      });
    });

    it("should do a space if the last character was a newline", () => {
      const expected = `test\n `;

      doTest(expected, writer => {
        writer.write("test").newLine().spaceIfLastNot();
      });
    });
  });

  describe("#space()", () => {
    it("should do a space when saying to", () => {
      const expected = `   `;
      doTest(expected, writer => {
        writer.space().space().space();
      });
    });

    it("should do a space when saying to do multiple", () => {
      const expected = `     `;
      doTest(expected, writer => {
        writer.space(5);
      });
    });

    it("should do nothing when providing 0", () => {
      doTest("", writer => {
        writer.setIndentationLevel(1).space(0);
      });
      doTest("{\n    a\n}", writer => {
        writer.block(() => writer.write("a")).space(0);
      });
    });

    it("should throw if providing a negative number", () => {
      const writer = getWriter();
      writer.block(() => writer.write("a"));
      expect(() => writer.space(-1)).to.throw();
      expect(writer.toString()).to.equal(`{${opts.newLine}    a${opts.newLine}}`);
    });
  });

  describe("#tabIfLastNot()", () => {
    it("should do a tab at the beginning of the file", () => {
      const expected = `\t`;

      doTest(expected, writer => {
        writer.tabIfLastNot();
      });
    });

    it("should do a tab if the last character wasn't a tab", () => {
      const expected = `test\t`;

      doTest(expected, writer => {
        writer.write("test").tabIfLastNot();
      });
    });

    it("should not do a tab if the last character was a tab", () => {
      const expected = `test\t`;

      doTest(expected, writer => {
        writer.write("test").tabIfLastNot().tabIfLastNot();
      });
    });

    it("should do a tab if the last character was a newline", () => {
      const expected = `test\n\t`;

      doTest(expected, writer => {
        writer.write("test").newLine().tabIfLastNot();
      });
    });
  });

  describe("#tab()", () => {
    it("should do a tab when saying to", () => {
      const expected = `\t\t\t`;
      doTest(expected, writer => {
        writer.tab().tab().tab();
      });
    });

    it("should do a tab when saying to do multiple", () => {
      const expected = `\t\t\t\t\t`;
      doTest(expected, writer => {
        writer.tab(5);
      });
    });

    it("should do nothing when providing 0", () => {
      doTest("", writer => {
        writer.setIndentationLevel(1).tab(0);
      });
      doTest("{\n    a\n}", writer => {
        writer.block(() => writer.write("a")).tab(0);
      });
    });

    it("should throw if providing a negative number", () => {
      const writer = getWriter();
      writer.block(() => writer.write("a"));
      expect(() => writer.tab(-1)).to.throw();
      expect(writer.toString()).to.equal(`{${opts.newLine}    a${opts.newLine}}`);
    });
  });

  describe("#getLength()", () => {
    it("should return the length", () => {
      const writer = getWriter();
      writer.write("1234");
      expect(writer.getLength()).to.equal(4);
    });

    it("should get the correct length after various kinds of writes", () => {
      const writer = getWriter();
      writer.write("1").writeLine("2").write("3").block(() => writer.write("4")).tab(5).quote("testing").blankLine();
      expect(writer.getLength()).to.equal(writer.toString().length);
    });
  });

  describe("#conditionalNewLine()", () => {
    it("should write when the condition is true", () => {
      doTest("t\n", writer => {
        writer.write("t").conditionalNewLine(true);
      });
    });

    it("should not write when the condition is false", () => {
      doTest("t", writer => {
        writer.write("t").conditionalNewLine(false);
      });
    });

    it("should not write when the condition is undefined", () => {
      doTest("t", writer => {
        writer.write("t").conditionalNewLine(undefined);
      });
    });
  });

  describe("#conditionalWrite()", () => {
    it("should write the given string when the condition is true", () => {
      doTest("test", writer => {
        writer.conditionalWrite(true, "test");
      });
    });

    it("should not write the given string when the condition is false", () => {
      doTest("", writer => {
        writer.conditionalWrite(false, "test");
      });
    });

    it("should not write the given string when the condition is undefined", () => {
      doTest("", writer => {
        writer.conditionalWrite(undefined, "test");
      });
    });

    it("should write the result of the given function when the condition is true", () => {
      doTest("test", writer => {
        writer.conditionalWrite(true, () => "test");
      });
    });

    it("should not write the result of the given function when the condition is false", () => {
      doTest("", writer => {
        writer.conditionalWrite(false, () => "test");
      });
    });

    it("should not evaluate the given function when the condition is false", () => {
      // deno-lint-ignore no-explicit-any
      const test: any = null;
      doTest("", writer => {
        writer.conditionalWrite(false, () => test.test);
      });
    });
  });

  describe("#conditionalWriteLine()", () => {
    it("should write the given string when the condition is true", () => {
      doTest("test\n", writer => {
        writer.conditionalWriteLine(true, "test");
      });
    });

    it("should not write the given string when the condition is false", () => {
      doTest("", writer => {
        writer.conditionalWriteLine(false, "test");
      });
    });

    it("should not write the given string when the condition is undefined", () => {
      doTest("", writer => {
        writer.conditionalWriteLine(undefined, "test");
      });
    });

    it("should write the result of the given function when the condition is true", () => {
      doTest("test\n", writer => {
        writer.conditionalWriteLine(true, () => "test");
      });
    });

    it("should not write the result of the given function when the condition is false", () => {
      doTest("", writer => {
        writer.conditionalWriteLine(false, () => "test");
      });
    });

    it("should not evaluate the given function when the condition is false", () => {
      // deno-lint-ignore no-explicit-any
      const test: any = null;
      doTest("", writer => {
        writer.conditionalWriteLine(false, () => test.test);
      });
    });
  });

  describe("#closeComment()", () => {
    it("should not do anything if not in a comment", () => {
      doTest("test", writer => {
        writer.write("test").closeComment();
      });
    });

    it("should not do anything if in a string", () => {
      doTest('"/* test"', (writer) => {
        writer.write('"/* test"').closeComment();
      });

      doTest('"// test"', (writer) => {
        writer.write('"// test"').closeComment();
      });
    });

    it("should do a newline if in a slash slash comment", () => {
      doTest("// test\n", writer => {
        writer.write("// test").closeComment();
      });
    });

    it("should add a space at the end if on same line in a star slash comment", () => {
      doTest("/* test */", writer => {
        writer.write("/* test").closeComment();
      });
    });

    it("should not add a space at the end if on same line and a space exists in a star slash comment", () => {
      doTest("/* test */", writer => {
        writer.write("/* test ").closeComment();
      });
    });

    it("should not add a space at the start of the line in a star slash comment", () => {
      doTest("/* test\n*/", writer => {
        writer.writeLine("/* test").closeComment();
      });
    });

    it("should not add a leading space when closing a star comment after a block or indent block", () => {
      doTest("/* {\n    foo\n}\n*/", writer => {
        writer.write("/*").block(() => {
          writer.write("foo");
        }).closeComment();
      });

      doTest("/* \n    foo\n*/", writer => {
        writer.write("/* ").indent(() => {
          writer.write("foo");
        }).closeComment();
      });
    });

    it("should close an immediately opened star comment and /*/ comment", () => {
      doTest("/* */", writer => {
        writer.write("/*").closeComment();
        expect(writer.isInComment()).to.equal(false);
      });

      doTest("/*/ */", writer => {
        writer.write("/*/").closeComment();
        expect(writer.isInComment()).to.equal(false);
      });
    });

    it("should write a single newline when closing a line comment after an indent block", () => {
      doTest("    // foo\n", writer => {
        writer.indent(() => {
          writer.write("// foo");
        }).closeComment();
        expect(writer.isInComment()).to.equal(false);
      });
    });

    it("should not add a newline after a block when not in a comment", () => {
      doTest("{\n    foo\n}", writer => {
        writer.block(() => {
          writer.write("foo");
        }).closeComment();
      });
    });
  });

  describe("#unsafeInsert()", () => {
    it("should throw if providing a negative number", () => {
      const writer = getWriter();
      expect(() => writer.unsafeInsert(-1, "t"))
        .to.throw("Provided position of '-1' was less than zero.");
    });

    it("should throw if providing a number greater than the length", () => {
      const writer = getWriter();
      expect(() => writer.unsafeInsert(1, "t"))
        .to.throw("Provided position of '1' was greater than the text length of '0'.");
    });

    it("should throw if providing NaN", () => {
      const writer = getWriter();
      writer.write("ab");
      expect(() => writer.unsafeInsert(NaN, "t"))
        .to.throw("Provided position cannot be NaN.");
    });

    it("should throw if providing a non-integer", () => {
      const writer = getWriter();
      writer.write("ab");
      expect(() => writer.unsafeInsert(0.5, "t"))
        .to.throw("Provided position of '0.5' was not an integer.");
    });

    it("should support inserting an empty string without mutating the writer", () => {
      doTest("ab", writer => {
        writer.write("ab").unsafeInsert(1, "");
        expect(writer.getLength()).to.equal(2);
      });
      doTest("", writer => {
        writer.setIndentationLevel(1).unsafeInsert(0, "");
        expect(writer.getLength()).to.equal(0);
      });
      doTest("{\n    a\n}", writer => {
        writer.block(() => writer.write("a"));
        writer.unsafeInsert(writer.getLength(), "");
      });
      const writer = getWriter();
      writer.write("ab");
      expect(() => writer.unsafeInsert(-1, "")).to.throw("Provided position of '-1' was less than zero.");
      expect(() => writer.unsafeInsert(NaN, "")).to.throw("Provided position cannot be NaN.");
      expect(() => writer.unsafeInsert(0.5, "")).to.throw("Provided position of '0.5' was not an integer.");
    });

    it("should support inserting at the beginning", () => {
      doTest("01234", writer => {
        writer.write("1234").unsafeInsert(0, "0");
        expect(writer.getLength()).to.equal(5);
      });
    });

    it("should support inserting at the end", () => {
      doTest("01234", writer => {
        writer.write("0123").unsafeInsert(4, "4");
        expect(writer.getLength()).to.equal(5);
      });
    });

    it("should support inserting in the first half at the beginning of an existing string", () => {
      doTest("0x123456", writer => {
        writer.write("0").write("12").write("3").write("45").write("6");
        writer.unsafeInsert(1, "x");
        expect(writer.getLength()).to.equal(8);
      });
    });

    it("should support inserting in the first half in the middle of an existing string", () => {
      doTest("01x23456", writer => {
        writer.write("0").write("12").write("3").write("45").write("6");
        writer.unsafeInsert(2, "x");
        expect(writer.getLength()).to.equal(8);
      });
    });

    it("should support inserting in the first half at the end of an existing string", () => {
      doTest("012x3456", writer => {
        writer.write("0").write("12").write("3").write("45").write("6");
        writer.unsafeInsert(3, "x");
        expect(writer.getLength()).to.equal(8);
      });
    });

    it("should support inserting in the second half at the beginning of an existing string", () => {
      doTest("0123x456", writer => {
        writer.write("0").write("12").write("3").write("45").write("6");
        writer.unsafeInsert(4, "x");
        expect(writer.getLength()).to.equal(8);
      });
    });

    it("should support inserting in the second half in the middle of an existing string", () => {
      doTest("01234x56", writer => {
        writer.write("0").write("12").write("3").write("45").write("6");
        writer.unsafeInsert(5, "x");
        expect(writer.getLength()).to.equal(8);
      });
    });

    it("should support inserting in the second half at the end of an existing string", () => {
      doTest("012345x6", writer => {
        writer.write("0").write("12").write("3").write("45").write("6");
        writer.unsafeInsert(6, "x");
        expect(writer.getLength()).to.equal(8);
      });
    });
  });
}

describe("#setIndentationLevel", () => {
  it("should throw when providing a negative number", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.setIndentationLevel(-1)).to.throw();
  });

  it("should throw when providing NaN or Infinity", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.setIndentationLevel(NaN)).to.throw("Passed in indentation level should be a finite number.");
    expect(() => writer.setIndentationLevel(Infinity)).to.throw("Passed in indentation level should be a finite number.");
    expect(() => writer.setIndentationLevel(-Infinity)).to.throw("Passed in indentation level should be a finite number.");
  });

  it("should throw when not providing a number or string", () => {
    const writer = new CodeBlockWriter();
    // deno-lint-ignore no-explicit-any
    expect(() => writer.setIndentationLevel({} as any)).to.throw();
  });

  it("should not throw when providing an empty string", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.setIndentationLevel("")).to.not.throw();
  });

  it("should throw when providing a string that doesn't contain only spaces and tabs", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.setIndentationLevel("  \ta")).to.throw();
  });

  it("should be able to set the indentation level and it maintains it over newlines", () => {
    const writer = new CodeBlockWriter();
    writer.setIndentationLevel(2);
    writer.writeLine("t");
    writer.writeLine("t");

    expect(writer.toString()).to.equal("        t\n        t\n");
    expect(writer.getIndentationLevel()).to.equal(2);
  });

  it("should be able to set the indentation level to 0 within a block", () => {
    const writer = new CodeBlockWriter();
    writer.write("t").block(() => {
      writer.setIndentationLevel(0);
      writer.writeLine("t");
      writer.writeLine("t");
    }).write("t").block(() => {
      writer.write("t");
    });

    expect(writer.toString()).to.equal("t {\nt\nt\n}\nt {\n    t\n}");
  });

  function doSpacesTest(numberSpaces: number) {
    const writer = new CodeBlockWriter({ indentNumberOfSpaces: numberSpaces });
    const indent = Array(numberSpaces + 1).join(" ");
    writer.setIndentationLevel(indent + indent);
    writer.write("t").block(() => writer.write("t"));

    expect(writer.toString()).to.equal(`${indent + indent}t {\n${indent + indent + indent}t\n${indent + indent}}`);
    expect(writer.getIndentationLevel()).to.equal(2);
  }

  it("should be able to set the indentation level using a string with two spaces", () => {
    doSpacesTest(2);
  });

  it("should be able to set the indentation level using a string with four spaces", () => {
    doSpacesTest(4);
  });

  it("should be able to set the indentation level using a string with eight spaces", () => {
    doSpacesTest(8);
  });

  it("should indent by the provided number of tabs", () => {
    const writer = new CodeBlockWriter({ useTabs: true });
    writer.setIndentationLevel("\t\t");
    writer.write("s");

    expect(writer.toString()).to.equal(`\t\ts`);
  });

  it("should indent to the nearest indent when mixing tabs and spaces (round down)", () => {
    const writer = new CodeBlockWriter({ useTabs: true });
    writer.setIndentationLevel("\t \t ");
    writer.write("s");

    expect(writer.toString()).to.equal(`\t\ts`);
  });

  it("should indent to the nearest indent when mixing tabs and spaces (round down, 2 spaces)", () => {
    const writer = new CodeBlockWriter({ useTabs: true, indentNumberOfSpaces: 2 });
    writer.setIndentationLevel("\t \t");
    writer.write("s");

    expect(writer.toString()).to.equal(`\t\ts`);
  });

  it("should indent to the nearest indent when mixing tabs and spaces (round up)", () => {
    const writer = new CodeBlockWriter({ useTabs: true });
    writer.setIndentationLevel("\t \t  ");
    writer.write("s");

    expect(writer.toString()).to.equal(`\t\t\ts`);
  });

  it("should indent to the nearest indent when mixing tabs and spaces (2 spaces)", () => {
    const writer = new CodeBlockWriter({ useTabs: true, indentNumberOfSpaces: 2 });
    writer.setIndentationLevel("\t \t     ");
    writer.write("s");

    expect(writer.toString()).to.equal(`\t\t\t\t\ts`);
  });

  function doPortionTest(level: number, expected: string) {
    const writer = new CodeBlockWriter({ useTabs: false, indentNumberOfSpaces: 4 });
    writer.setIndentationLevel(level);
    writer.write("s");
    expect(writer.toString()).to.equal(expected + `s`);
  }

  it("should indent a quarter of an indent when using spaces and specifying a quarter", () => {
    doPortionTest(0.25, " ");
  });

  it("should indent half an indent when using spaces and specifying halfway", () => {
    doPortionTest(0.5, "  ");
  });

  it("should indent three quarters of an indent when using spaces and specifying three quarters", () => {
    doPortionTest(0.75, "   ");
  });

  it("should round the indent when specifying a position between two indexes", () => {
    doPortionTest(0.125, " ");
  });
});

describe("#withIndentationLevel", () => {
  it("should use the provided indentation level within the block", () => {
    const writer = new CodeBlockWriter();
    writer.withIndentationLevel(2, () => {
      expect(writer.getIndentationLevel()).to.equal(2);
    });
    expect(writer.getIndentationLevel()).to.equal(0);
  });

  it("should use the provided indentation level within the block when providing a string", () => {
    const writer = new CodeBlockWriter();
    writer.withIndentationLevel("    ", () => {
      expect(writer.getIndentationLevel()).to.equal(1);
    });
    expect(writer.getIndentationLevel()).to.equal(0);
  });

  it("should not be overridden by an outer hanging indent across newlines", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndent(() => {
      writer.withIndentationLevel(0, () => {
        writer.writeLine("line1");
        writer.writeLine("line2");
      });
      writer.write("line3");
    });
    expect(writer.toString()).to.equal("line1\nline2\n    line3");
  });

  it("should preserve an outer hanging indent when no newline is written inside", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndent(() => {
      writer.write("a");
      writer.withIndentationLevel(0, () => {
        writer.write("b");
      });
      writer.write("\nc");
    });
    expect(writer.toString()).to.equal("ab\n    c");
  });

  it("should track queued indentation of 0 across withIndentationLevel", () => {
    const writer = new CodeBlockWriter();
    writer.setIndentationLevel(2);
    writer.queueIndentationLevel(0);
    writer.withIndentationLevel(1, () => {
      writer.writeLine("a");
      writer.writeLine("b");
    });
    writer.write("c");
    expect(writer.toString()).to.equal("    a\n    b\nc");
  });

  it("should unwind saved indentation state if callback or argument validation throws", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndent(() => {
      expect(() => writer.withIndentationLevel(-1, () => {})).to.throw();
      expect(() =>
        writer.withIndentationLevel(0, () => {
          throw new Error("boom");
        })
      ).to.throw("boom");
      writer.write("a\nb");
    });
    expect(writer.toString()).to.equal("a\n    b");
    expect(writer.getIndentationLevel()).to.equal(0);
  });
});

describe("#queueIndentationLevel", () => {
  it("should throw when providing a negative number", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.queueIndentationLevel(-1)).to.throw();
  });

  it("should throw when providing NaN or Infinity", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.queueIndentationLevel(NaN)).to.throw("Passed in indentation level should be a finite number.");
    expect(() => writer.queueIndentationLevel(Infinity)).to.throw("Passed in indentation level should be a finite number.");
    expect(() => writer.queueIndentationLevel(-Infinity)).to.throw("Passed in indentation level should be a finite number.");
  });

  it("should throw when not providing a number or string", () => {
    const writer = new CodeBlockWriter();
    // deno-lint-ignore no-explicit-any
    expect(() => writer.queueIndentationLevel({} as any)).to.throw();
  });

  it("should not throw when providing an empty string", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.queueIndentationLevel("")).to.not.throw();
  });

  it("should throw when providing a string that doesn't contain only spaces and tabs", () => {
    const writer = new CodeBlockWriter();
    expect(() => writer.queueIndentationLevel("  \ta")).to.throw();
  });

  it("should write with indentation when queuing and immediately doing a newline", () => {
    const writer = new CodeBlockWriter();
    writer.queueIndentationLevel(1);
    writer.newLine().write("t");

    expect(writer.toString()).to.equal("\n    t");
  });

  it("should be able to queue the indentation level", () => {
    const writer = new CodeBlockWriter();
    writer.queueIndentationLevel(1);
    writer.writeLine("t");
    writer.writeLine("t");

    expect(writer.toString()).to.equal("t\n    t\n");
  });

  it("should be able to queue the indentation mid line and it will write the next line with indentation", () => {
    const writer = new CodeBlockWriter();
    writer.write("t");
    writer.queueIndentationLevel(1);
    writer.write("t");
    writer.writeLine("t");

    expect(writer.toString()).to.equal("tt\n    t\n");
  });

  it("should be able to set and queue an indentation", () => {
    const writer = new CodeBlockWriter();
    writer.setIndentationLevel(1);
    writer.queueIndentationLevel(2);
    writer.writeLine("t");
    writer.writeLine("t");

    expect(writer.toString()).to.equal("    t\n        t\n");
  });

  it("should be able to set after queueng an indentation", () => {
    const writer = new CodeBlockWriter();
    writer.queueIndentationLevel(1);
    writer.writeLine("t");
    writer.writeLine("t");
    writer.setIndentationLevel(2);
    writer.writeLine("t");
    writer.writeLine("t");

    expect(writer.toString()).to.equal("t\n    t\n        t\n        t\n");
  });

  it("should clear queued indentation when setIndentationLevel is called before a newline", () => {
    const writer = new CodeBlockWriter();
    writer.queueIndentationLevel(1);
    writer.setIndentationLevel(0);
    writer.writeLine("line1");
    writer.writeLine("line2");

    expect(writer.toString()).to.equal("line1\nline2\n");
  });

  it("should not dequeue on the deferred newline after a block", () => {
    const writer = new CodeBlockWriter();
    writer.block(() => writer.write("a"));
    writer.queueIndentationLevel(1);
    writer.write("b\nc");

    expect(writer.toString()).to.equal("{\n    a\n}\nb\n    c");
  });

  it("should apply a pending queued indent before re-queuing after an indent block", () => {
    const writer = new CodeBlockWriter();
    writer.queueIndentationLevel(1);
    writer.indent(() => writer.write("a"));
    expect(() => writer.queueIndentationLevel(-1)).to.throw();
    writer.hangingIndent(() => {
      writer.write("b\nc");
    });

    expect(writer.toString()).to.equal("    a\n    b\n        c");
  });
});

describe("#hangingIndent", () => {
  it("should queue an indent +1 when using newLine() and writing text", () => {
    function doTest(action: (writer: CodeBlockWriter) => void) {
      const writer = new CodeBlockWriter();
      writer.setIndentationLevel(2);
      writer.hangingIndent(() => {
        expect(writer.getIndentationLevel()).to.equal(2);
        action(writer);
        expect(writer.getIndentationLevel()).to.equal(3);
      });
      expect(writer.getIndentationLevel()).to.equal(2);
    }

    doTest(writer => writer.newLine());
    doTest(writer => writer.write("testing\nthis"));
  });

  it("should handle nested indentations", () => {
    const writer = new CodeBlockWriter();
    writer.write("(");
    writer.hangingIndent(() => {
      writer.write("p");
      writer.hangingIndent(() => {
        writer.write(": string\n| number");
      });
    });
    writer.write(")");
    expect(writer.toString()).to.equal("(p: string\n    | number)");
  });

  it("should handle if a block occurs within a hanging indent", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndent(() => {
      writer.block();
    });
    expect(writer.toString()).to.equal("{\n    }");
  });

  it("should not indent if within a string", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndent(() => {
      writer.quote("t\nu").newLine().write("t");
    });
    expect(writer.toString()).to.equal(`"t\\n\\\nu"\n    t`);
  });

  it("should not indent the first line when called after a block or indent block", () => {
    const afterBlock = new CodeBlockWriter();
    afterBlock.block(() => afterBlock.write("a"));
    afterBlock.hangingIndent(() => {
      afterBlock.write("b\nc");
    });
    expect(afterBlock.toString()).to.equal("{\n    a\n}\nb\n    c");

    const afterBlockWriteLine = new CodeBlockWriter();
    afterBlockWriteLine.block(() => afterBlockWriteLine.write("a"));
    afterBlockWriteLine.hangingIndent(() => {
      afterBlockWriteLine.writeLine("b");
      afterBlockWriteLine.writeLine("c");
    });
    expect(afterBlockWriteLine.toString()).to.equal("{\n    a\n}\nb\n    c\n");

    const afterBlockEmpty = new CodeBlockWriter();
    afterBlockEmpty.block(() => afterBlockEmpty.write("a"));
    afterBlockEmpty.hangingIndent(() => {});
    expect(afterBlockEmpty.toString()).to.equal("{\n    a\n}");

    const afterIndent = new CodeBlockWriter();
    afterIndent.write("a").indent(() => afterIndent.write("b"));
    afterIndent.hangingIndent(() => {
      afterIndent.write("c\nd");
    });
    expect(afterIndent.toString()).to.equal("a\n    b\nc\n    d");
  });

  it("should keep hanging indentation after a nested hangingIndent writes a newline", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndent(() => {
      writer.write("p");
      writer.hangingIndent(() => {
        writer.write(": string\n| number\n");
      });
      writer.write("q");
    });
    expect(writer.toString()).to.equal("p: string\n    | number\n    q");
  });

  it("should handle nested hangingIndent after an indent block with pending outer hanging indent", () => {
    const atStart = new CodeBlockWriter();
    atStart.hangingIndent(() => {
      atStart.indent(() => atStart.write("a"));
      atStart.hangingIndent(() => {
        atStart.write("b\nc");
      });
      atStart.write("\nd");
    });
    expect(atStart.toString()).to.equal("    a\n    b\n        c\n    d");

    const afterNewLine = new CodeBlockWriter();
    afterNewLine.writeLine("x");
    afterNewLine.hangingIndent(() => {
      afterNewLine.indent(() => afterNewLine.write("a"));
      afterNewLine.hangingIndentUnlessBlock(() => {
        afterNewLine.write("b").block(() => afterNewLine.write("c"));
      });
    });
    expect(afterNewLine.toString()).to.equal("x\n    a\n    b {\n        c\n    }");

    const emptyInner = new CodeBlockWriter();
    emptyInner.hangingIndent(() => {
      emptyInner.indent(() => emptyInner.write("a"));
      emptyInner.hangingIndent(() => {});
    });
    expect(emptyInner.toString()).to.equal("    a");
  });

  it("should handle newLineIfLastNot and blankLine after a block inside hangingIndent", () => {
    const withNewLineIfLastNot = new CodeBlockWriter();
    withNewLineIfLastNot.block(() => withNewLineIfLastNot.write("a"));
    withNewLineIfLastNot.hangingIndent(() => {
      withNewLineIfLastNot.newLineIfLastNot().write("b\nc");
    });
    expect(withNewLineIfLastNot.toString()).to.equal("{\n    a\n}\nb\n    c");

    const withBlankLine = new CodeBlockWriter();
    withBlankLine.block(() => withBlankLine.write("a"));
    withBlankLine.hangingIndent(() => {
      withBlankLine.blankLine().write("b");
    });
    expect(withBlankLine.toString()).to.equal("{\n    a\n}\n\n    b");
  });
});

describe("#hangingIndentUnlessBlock", () => {
  it("should write with hanging indentation when not a brace", () => {
    const writer = new CodeBlockWriter();
    writer.setIndentationLevel(2);
    writer.hangingIndentUnlessBlock(() => {
      expect(writer.getIndentationLevel()).to.equal(2);
      writer.write("t").newLine();
      expect(writer.getIndentationLevel()).to.equal(3);
    });
    expect(writer.getIndentationLevel()).to.equal(2);
  });

  it("should not write with hanging indentation when it's a block and using \n newlines", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndentUnlessBlock(() => {
      writer.write("t").block(() => {
        writer.write("f");
      });
    });
    expect(writer.toString()).to.equal(`t {\n    f\n}`);
  });

  it("should not write with hanging indentation when it's a block and using \r\n newlines", () => {
    const writer = new CodeBlockWriter({ newLine: "\r\n" });
    writer.hangingIndentUnlessBlock(() => {
      writer.write("t").block(() => {
        writer.write("f");
      });
    });
    expect(writer.toString()).to.equal(`t {\r\n    f\r\n}`);
  });

  it("should write blocks at the same hanging indentation once past the first line with hanging indenation", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndentUnlessBlock(() => {
      writer.writeLine("t");
      writer.write("u").block(() => {
        writer.write("f");
      });
      writer.write("v");
    });
    expect(writer.toString()).to.equal(`t\n    u {\n        f\n    }\n    v`);
  });

  it("should ignore blocks written in a string", () => {
    // this would be strange to happen... but this behaviour seems ok
    const writer = new CodeBlockWriter();
    writer.hangingIndentUnlessBlock(() => {
      writer.writeLine("`t{");
      writer.write("v`");
      writer.block(() => writer.write("u"));
    });
    expect(writer.toString()).to.equal("`t{\nv` {\n    u\n}");
  });

  it("should not indent the first line or trigger hanging indent on a block after a previous block", () => {
    const writer = new CodeBlockWriter();
    writer.block(() => writer.write("a"));
    writer.hangingIndentUnlessBlock(() => {
      writer.write("b").block(() => writer.write("c"));
    });
    expect(writer.toString()).to.equal("{\n    a\n}\nb {\n    c\n}");

    const crlfWriter = new CodeBlockWriter({ newLine: "\r\n" });
    crlfWriter.block(() => crlfWriter.write("a"));
    crlfWriter.hangingIndentUnlessBlock(() => {
      crlfWriter.write("b").block(() => crlfWriter.write("c"));
    });
    expect(crlfWriter.toString()).to.equal("{\r\n    a\r\n}\r\nb {\r\n    c\r\n}");
  });

  it("should keep hanging indentation for a block after a nested hangingIndent writes a newline", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndentUnlessBlock(() => {
      writer.write("p");
      writer.hangingIndent(() => {
        writer.write(": string\n| number");
      });
      writer.block(() => {
        writer.write("x");
      });
    });
    expect(writer.toString()).to.equal("p: string\n    | number {\n        x\n    }");

    const crlfWriter = new CodeBlockWriter({ newLine: "\r\n" });
    crlfWriter.hangingIndentUnlessBlock(() => {
      crlfWriter.write("p");
      crlfWriter.hangingIndent(() => {
        crlfWriter.write(": string\r\n| number");
      });
      crlfWriter.block(() => {
        crlfWriter.write("x");
      });
    });
    expect(crlfWriter.toString()).to.equal("p: string\r\n    | number {\r\n        x\r\n    }");
  });

  it("should cancel outer hangingIndentUnlessBlock when an indent block ends with an open brace", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndentUnlessBlock(() => {
      writer.indent(() => writer.write("a {"));
      writer.hangingIndent(() => {
        writer.write("b\nc");
      });
    });
    expect(writer.toString()).to.equal("    a {\nb\n    c");
  });

  it("should update outer hangingIndentUnlessBlock across withIndentationLevel", () => {
    const blockOnFirstLine = new CodeBlockWriter();
    blockOnFirstLine.hangingIndentUnlessBlock(() => {
      blockOnFirstLine.write("a");
      blockOnFirstLine.withIndentationLevel(0, () => {
        blockOnFirstLine.block(() => blockOnFirstLine.write("b"));
      });
      blockOnFirstLine.write("c");
    });
    expect(blockOnFirstLine.toString()).to.equal("a {\n    b\n}\nc");

    const normalFirstLine = new CodeBlockWriter();
    normalFirstLine.hangingIndentUnlessBlock(() => {
      normalFirstLine.withIndentationLevel(0, () => {
        normalFirstLine.writeLine("a");
      });
      normalFirstLine.write("b").block(() => normalFirstLine.write("c"));
    });
    expect(normalFirstLine.toString()).to.equal("a\n    b {\n        c\n    }");
  });

  it("should still cancel hanging indentation for a block when a nested hangingIndent writes no newline", () => {
    const writer = new CodeBlockWriter();
    writer.hangingIndentUnlessBlock(() => {
      writer.write("p");
      writer.hangingIndent(() => {
        writer.write(": string");
      });
      writer.block(() => {
        writer.write("x");
      });
    });
    expect(writer.toString()).to.equal("p: string {\n    x\n}");
  });
});

describe("#endsWith", () => {
  function doTest(str: string, text: string, expectedValue: boolean) {
    const writer = new CodeBlockWriter();
    writer.write(str);
    expect(writer.endsWith(text)).to.equal(expectedValue);
  }

  it("should be true when checking for an empty string", () => {
    doTest("", "", true);
    doTest("test", "", true);
  });

  it("should be true when equal", () => {
    doTest("test", "test", true);
  });

  it("should be true when it ends with", () => {
    doTest("test", "st", true);
  });

  it("should be false when the provided text is greater than the length", () => {
    doTest("test", "test1", false);
  });

  it("should be false when the provided text does not end with", () => {
    doTest("test", "rt", false);
  });
});

describe("#iterateLastChars", () => {
  it("should iterate over the past characters until the end", () => {
    const writer = new CodeBlockWriter();
    writer.write("test\n");
    const expected: [string, number][] = [
      ["\n", 4],
      ["t", 3],
      ["s", 2],
      ["e", 1],
      ["t", 0],
    ];
    const result: typeof expected = [];
    const returnValue = writer.iterateLastChars((char, index) => {
      result.push([char, index]);
    });
    expect(result).to.deep.equal(expected);
    expect(returnValue).to.equal(undefined);
  });

  it("should stop and return the value when returning a non-null value", () => {
    const writer = new CodeBlockWriter();
    writer.write("test");
    const returnValue = writer.iterateLastChars(char => {
      if (char !== "t") {
        throw new Error("It didn't stop for some reason.");
      }
      return false;
    });
    expect(returnValue).to.equal(false);
  });
});

describe("#getIndentationLevel", () => {
  it("should get the indentation level", () => {
    const writer = new CodeBlockWriter();
    writer.setIndentationLevel(5);
    expect(writer.getIndentationLevel()).to.equal(5);
  });
});

describe("#isInString", () => {
  function doTest(str: string, expectedValues: boolean[]) {
    expect(str.length + 1).to.equal(expectedValues.length);
    const writer = new CodeBlockWriter();
    expect(writer.isInString()).to.equal(expectedValues[0]);
    for (let i = 0; i < str.length; i++) {
      writer.write(str[i]);
      expect(writer.isInString()).to.equal(expectedValues[i + 1], `at expected position ${i + 1}`);
    }
  }

  it("should be in a string while in double quotes", () => {
    doTest(`s"y"`, [false, false, true, true, false]);
  });

  it("should be in a string while in single quotes", () => {
    doTest(`s'y'`, [false, false, true, true, false]);
  });

  it("should be in a string while in backticks", () => {
    doTest("s`y`", [false, false, true, true, false]);
  });

  it("should not be in a string after a new line and not closing the double quote", () => {
    doTest(`s"y\nt`, [false, false, true, true, false, false]);
  });

  it("should be in a string after a new line and not closing the double quote, but escaping the new line", () => {
    doTest(`s"y\\\nt`, [false, false, true, true, true, true, true]);
  });

  it("should not be in a string after a new line and not closing the single quote", () => {
    doTest(`s'y\nt`, [false, false, true, true, false, false]);
  });

  it("should be in a string after a new line and not closing the single quote, but escaping the new line", () => {
    doTest(`s'y\\\nt`, [false, false, true, true, true, true, true]);
  });

  it("should be in a string after a new line and not closing the back tick", () => {
    doTest("s\`y\nt", [false, false, true, true, true, true]);
  });

  it("should not be affected by other string quotes while in double quotes", () => {
    doTest(`"'\`\${}"`, [false, true, true, true, true, true, true, false]);
  });

  it("should not be affected by other string quotes while in single quotes", () => {
    doTest(`'"\`\${}'`, [false, true, true, true, true, true, true, false]);
  });

  it("should not be affected by other string quotes while in back ticks", () => {
    doTest(`\`'"\``, [false, true, true, true, false]);
  });

  it("should not be in a string while in backticks within braces", () => {
    doTest("`y${t}`", [false, true, true, true, false, false, true, false]);
  });

  it("should be in a string while in backticks within braces within a single quote string", () => {
    doTest("`${'t'}`", [false, true, true, false, true, true, false, true, false]);
  });

  it("should be in a string while in backticks within braces within a double quote string", () => {
    doTest("`${\"t\"}`", [false, true, true, false, true, true, false, true, false]);
  });

  it("should be in a string while in backticks within braces within back ticks", () => {
    doTest("`${`t`}`", [false, true, true, false, true, true, false, true, false]);
  });

  it("should not be in a string while in backticks within braces within back ticks within braces", () => {
    doTest("`${`${t}`}`", [false, true, true, false, true, true, false, false, true, false, true, false]);
  });

  it("should handle nested braces inside template spans", () => {
    doTest("`${{a:1}}`", [false, true, true, false, false, false, false, false, false, true, false]);
    doTest("`${{a:{b:1}}}`", [false, true, true, false, false, false, false, false, false, false, false, false, false, true, false]);
    doTest("`${{a:`}`}}`", [false, true, true, false, false, false, false, true, true, false, false, true, false]);
    doTest("`${{a:\"}\"}}`", [false, true, true, false, false, false, false, true, true, false, false, true, false]);
    doTest("`${\"{\"}`", [false, true, true, false, true, true, false, true, false]);
    doTest("`${`{`}`", [false, true, true, false, true, true, false, true, false]);
    doTest("`${/*{*/a}`", [false, true, true, false, false, false, false, false, false, false, true, false]);

    const writer = new CodeBlockWriter();
    writer.block(() => {
      writer.write("const s = `${{ a: 1 }\n.a}`;");
    });
    expect(writer.toString()).to.equal("{\n    const s = `${{ a: 1 }\n    .a}`;\n}");

    const nestedTemplateWriter = new CodeBlockWriter();
    nestedTemplateWriter.block(() => {
      nestedTemplateWriter.write("const s = `${{ a: 1 }.a + `hi\nthere`}`;");
    });
    expect(nestedTemplateWriter.toString()).to.equal("{\n    const s = `${{ a: 1 }.a + `hi\nthere`}`;\n}");

    const inlineBlockWriter = new CodeBlockWriter();
    inlineBlockWriter.write("`${").inlineBlock(() => inlineBlockWriter.write("a: 1"));
    expect(inlineBlockWriter.isInString()).to.equal(false);
    inlineBlockWriter.write("}");
    expect(inlineBlockWriter.isInString()).to.equal(true);
    inlineBlockWriter.write("`");
    expect(inlineBlockWriter.isInString()).to.equal(false);
  });

  it("should not be in a string while comments", () => {
    doTest("//'t'", [false, false, false, false, false, false]);
  });

  it("should be in a string while the previous line was a comment and now this is a string", () => {
    doTest("//t\n't'", [false, false, false, false, false, true, true, false]);
  });

  it("should not be in a string for star comments", () => {
    doTest("/*\n't'\n*/'t'", [false, false, false, false, false, false, false, false, false, false, true, true, false]);
  });

  it("should not be in a string for regex using a single quote", () => {
    doTest("/'test/", [false, false, false, false, false, false, false, false]);
  });

  it("should not be in a string for regex using a double quote", () => {
    doTest("/\"test/", [false, false, false, false, false, false, false, false]);
  });

  it("should not be in a string for regex using a back tick", () => {
    doTest("/`test/", [false, false, false, false, false, false, false, false]);
  });

  it("should be in a string for a string after a regex", () => {
    doTest("/`/'t'", [false, false, false, false, true, true, false]);
  });

  it("should handle regexes starting with non-special characters", () => {
    doTest("/a'test/", [false, false, false, false, false, false, false, false, false]);
    expect(new CodeBlockWriter().write("const r = /a'test/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("return /a'test/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("export default /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("export default /a'b/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const fn = () => /a'test/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const x = !/a'test/.test(s);").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = />'/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = />'/; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("/\\/'a/").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("/\\\\/'a").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("`${/}/").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("`${/}/}").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("`${/`/").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("`${/`/}").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("`${a / 2}").isInString()).to.equal(true);

    const writer = new CodeBlockWriter();
    writer.block(() => {
      writer.writeLine("const r = /a`test/;");
      writer.writeLine("const x = 1;");
    });
    expect(writer.toString()).to.equal("{\n    const r = /a`test/;\n    const x = 1;\n}");
  });

  it("should exit regex state before flags, trailing characters, and newlines", () => {
    expect(new CodeBlockWriter().write("const r = /'a/g; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const r = /'a/g;\nconst s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const r = /'a\nconst s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const r = /[a\nconst r2 = /'b/; const s = 'hi").isInString()).to.equal(true);

    const pendingSlashResetStar = new CodeBlockWriter();
    pendingSlashResetStar.write("a /").newLine().write("* b");
    expect(pendingSlashResetStar.isInComment()).to.equal(false);

    const pendingSlashResetLine = new CodeBlockWriter();
    pendingSlashResetLine.write("a /").newLine().write("/'a/;");
    expect(pendingSlashResetLine.isInComment()).to.equal(false);
    expect(pendingSlashResetLine.isInString()).to.equal(false);

    const writer = new CodeBlockWriter();
    writer.block(() => {
      writer.writeLine("const re = /\\r?\\n/;");
      writer.writeLine("const s = `hello\nworld`;");
    });
    expect(writer.toString()).to.equal("{\n    const re = /\\r?\\n/;\n    const s = `hello\nworld`;\n}");
  });

  it("should handle slashes inside regex character classes", () => {
    expect(new CodeBlockWriter().write("const r = /[/]'/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /[a/b]'/; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const r = /[\\]]'/; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const r = /[\\\\]/; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const r = /\\[a/; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const r = /").write("[/]'/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /\\").write("[a/; const s = 'hi").isInString()).to.equal(true);
  });

  it("should handle comments immediately following a regex", () => {
    const closedBlock = new CodeBlockWriter();
    closedBlock.write("/'a//* b */");
    expect(closedBlock.isInComment()).to.equal(false);
    expect(closedBlock.isInString()).to.equal(false);

    const openBlock = new CodeBlockWriter();
    openBlock.write("/'a//* 'b");
    expect(openBlock.isInComment()).to.equal(true);
    expect(openBlock.isInString()).to.equal(false);

    const adjacentLine = new CodeBlockWriter();
    adjacentLine.write("/'a/// comment");
    expect(adjacentLine.isInComment()).to.equal(true);

    const lineComment = new CodeBlockWriter();
    lineComment.write("const r = /a/g // comment");
    expect(lineComment.isInComment()).to.equal(true);
  });

  it("should classify a slash after a block comment by the token before the comment", () => {
    expect(new CodeBlockWriter().write("const r = /* c */ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("f(/** @type */ /\"a/, b);").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("return /* a */ /* b */ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /").write("* c */ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /* c */").write(" /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /* c *").write("/ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /**/ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /*").write("*/ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /*").write("*").write("/ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /* c */").space().write("/'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const r = /* c */ !/'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const x = a /* c */ / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = a /* c */ ! / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = /a*/ / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = /a*/ /* c */ / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const a = /* first */ /a*/ /* second */ / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <Comp\n  a={1}\n/* c */ /> || 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <Fade in /* c */ /> || 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("`${/* c */ /'a/}`").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("`${a /* c */ / 2}").isInString()).to.equal(true);

    const closedViaMethod = new CodeBlockWriter();
    closedViaMethod.write("const r = /* c").closeComment().write(" /'a/;");
    expect(closedViaMethod.isInString()).to.equal(false);

    const multilineComment = new CodeBlockWriter();
    multilineComment.block(() => {
      multilineComment.write("const r = /* line 1\nline 2 */ /`/;");
      multilineComment.writeLine("const x = 1;");
    });
    expect(multilineComment.isInString()).to.equal(false);
    expect(multilineComment.toString()).to.equal("{\n    const r = /* line 1\n    line 2 */ /`/;\n    const x = 1;\n}");

    const multilineCrlf = new CodeBlockWriter({ newLine: "\r\n" });
    multilineCrlf.write("const r = /* line 1\r\nline 2 */ /'a/;");
    expect(multilineCrlf.isInString()).to.equal(false);

    const afterUnsafeInsert = new CodeBlockWriter();
    afterUnsafeInsert.write("const r = /* c */");
    afterUnsafeInsert.unsafeInsert(0, "// header\n");
    afterUnsafeInsert.write(" /'a/;");
    expect(afterUnsafeInsert.isInString()).to.equal(false);

    const brokenByUnsafeInsert = new CodeBlockWriter();
    brokenByUnsafeInsert.write("const r = /* c */");
    brokenByUnsafeInsert.unsafeInsert(16, "x");
    brokenByUnsafeInsert.write(" /'a/;");
    expect(brokenByUnsafeInsert.isInString()).to.equal(true);

    const writer = new CodeBlockWriter();
    writer.block(() => {
      writer.writeLine("const r = /* c */ /`/;");
      writer.writeLine("const x = 1;");
    });
    expect(writer.toString()).to.equal("{\n    const r = /* c */ /`/;\n    const x = 1;\n}");
  });

  it("should not misclassify division, non-null assertions, or JSX as a regex", () => {
    expect(new CodeBlockWriter().write("const x = a / b; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = (a + b) / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = arr[0] / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = a! / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = foo()! / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = arr[0]! / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = a++ / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = a-- / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = this.return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = this.#return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = obj?.return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = a /= 2; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <div>hi</div>; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <Comp a={1} />; const s = 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <Comp\n  a={1}\n/> || 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <Fade in /> || 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <track default /> || 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const el = <track default /").write("> || 'hi").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = obj.\n  return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = obj.\r\n  return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = obj?.\n  default / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = 1.0.\n  return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = obj1.\n  return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = _1.return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = _1.\n  return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = 1e+2.return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = 1.\nreturn /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("const x = 1_000.\nreturn /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().writeLine("// Match quotes.").write("return /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().writeLine("// Match quotes.").blankLine().write("return /* c */ /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().writeLine("// See issue #").write("return /'a/;").isInString()).to.equal(false);
    const commentDotBeforeRegex = new CodeBlockWriter();
    commentDotBeforeRegex.block(() => {
      commentDotBeforeRegex.writeLine("// Match backticks.");
      commentDotBeforeRegex.writeLine("return /`/;");
      commentDotBeforeRegex.writeLine("const x = 1;");
    });
    expect(commentDotBeforeRegex.isInString()).to.equal(false);
    expect(commentDotBeforeRegex.toString()).to.equal("{\n    // Match backticks.\n    return /`/;\n    const x = 1;\n}");

    expect(new CodeBlockWriter().write("const x = a\\u{61}in / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("\\u{6A}in / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = a\\u{6").write("1}in / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("if (x) { a }else /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("{a}else /'a/;").isInString()).to.equal(false);
    const jsxInTemplate = new CodeBlockWriter();
    jsxInTemplate.write("`${<Comp\n  a={1}\n/>}");
    expect(jsxInTemplate.isInString()).to.equal(true);
    jsxInTemplate.write("`");
    expect(jsxInTemplate.isInString()).to.equal(false);
  });

  it("should not treat a keyword suffix of a non-ascii identifier as a keyword", () => {
    expect(new CodeBlockWriter().write("const x = éof / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = Δin / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = 𝑥do / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = é\u200Cnew / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = éinstanceof / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = café / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = \uD835").write("\uDC65do / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("const x = typeof /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("\u00A0return /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("\uFEFFreturn /'a/;").isInString()).to.equal(false);
  });

  it("should handle split writes around regex start and keywords", () => {
    const splitKeyword = new CodeBlockWriter();
    splitKeyword.write("ret").write("urn /a'b/;");
    expect(splitKeyword.isInString()).to.equal(false);

    const splitProp = new CodeBlockWriter();
    splitProp.write("this.").write("return / 2 + 'hi");
    expect(splitProp.isInString()).to.equal(true);

    const splitArrow = new CodeBlockWriter();
    splitArrow.write("=").write("> /a'b/;");
    expect(splitArrow.isInString()).to.equal(false);

    const splitSlash = new CodeBlockWriter();
    splitSlash.write("const r = /").write("a'b/;");
    expect(splitSlash.isInString()).to.equal(false);
  });

  it("should handle escaped single quotes", () => {
    doTest(`'\\''`, [false, true, true, true, false]);
  });

  it("should handle escaped double quotes", () => {
    doTest(`"\\""`, [false, true, true, true, false]);
  });

  it("should handle escaped back ticks", () => {
    doTest("`\\``", [false, true, true, true, false]);
  });

  it("should handle escaped template spans", () => {
    doTest("`\\${t}`", [false, true, true, true, true, true, true, false]);
  });

  it("should handle strings ending with escaped backslashes", () => {
    doTest(`"\\\\"`, [false, true, true, true, false]);
    doTest(`'\\\\'`, [false, true, true, true, false]);
    doTest("`\\\\`", [false, true, true, true, false]);
    doTest(`"\\\\\\""`, [false, true, true, true, true, true, false]);
  });

  it("should handle quote() with trailing backslash", () => {
    const writer = new CodeBlockWriter();
    writer.write("const p = ").quote("C:\\").write("; // dir");
    expect(writer.isInString()).to.equal(false);
    expect(writer.isInComment()).to.equal(true);
    writer.closeComment();
    expect(writer.toString()).to.equal(`const p = "C:\\\\"; // dir\n`);
  });

  it("should indent lines after a template literal ending in an escaped backslash", () => {
    const writer = new CodeBlockWriter();
    writer.block(() => {
      writer.writeLine("const a = `\\\\`;");
      writer.writeLine("const b = 1;");
    });
    expect(writer.toString()).to.equal("{\n    const a = `\\\\`;\n    const b = 1;\n}");
  });

  it("should handle escaped backslashes before quotes split across writes", () => {
    const writer = new CodeBlockWriter();
    writer.write(`"\\`).write(`\\"`);
    expect(writer.isInString()).to.equal(false);
  });

  it("should handle escaped backslash before template span", () => {
    doTest("`\\\\${t}`", [false, true, true, true, true, false, false, true, false]);
    doTest("`\\\\\\${t}`", [false, true, true, true, true, true, true, true, true, false]);

    expect(new CodeBlockWriter().write("`\\\\${t").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("`\\\\\\${t").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("`\\$").write("{").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("`\\\\$").write("{").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("`\\\\").write("${t").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("`\\").write("\\${t").isInString()).to.equal(false);
  });

  it("should end single/double quoted string on newline after escaped backslash", () => {
    doTest(`"a\\\\\nb`, [false, true, true, true, true, false, false]);
    doTest(`'a\\\\\nb`, [false, true, true, true, true, false, false]);
    doTest(`"a\\\\\\\nb`, [false, true, true, true, true, true, true, true]);

    expect(new CodeBlockWriter({ newLine: "\r\n" }).write(`"a\\\\\r\nb`).isInString()).to.equal(false);
    expect(new CodeBlockWriter({ newLine: "\r\n" }).write(`"a\\\\\\\r\nb`).isInString()).to.equal(true);
    expect(new CodeBlockWriter().write(`"\\`).write(`\\`).newLine().isInString()).to.equal(false);

    // split CRLF line continuations
    const splitCrlfEscaped = new CodeBlockWriter();
    splitCrlfEscaped.write(`"a\\\r`).write(`\nb"`);
    expect(splitCrlfEscaped.isInString()).to.equal(false);

    const splitCrlfBlock = new CodeBlockWriter();
    splitCrlfBlock.block(() => {
      splitCrlfBlock.write(`"a\\\r`).write(`\nb"`);
    });
    expect(splitCrlfBlock.toString()).to.equal(`{\n    "a\\\r\nb"\n}`);
    expect(splitCrlfBlock.isInString()).to.equal(false);

    const splitCrlfDoubleBackslash = new CodeBlockWriter();
    splitCrlfDoubleBackslash.write(`"a\\\\\r`).write(`\nb`);
    expect(splitCrlfDoubleBackslash.isInString()).to.equal(false);

    const splitCrlfTripleBackslash = new CodeBlockWriter();
    splitCrlfTripleBackslash.write(`"a\\\\\\\r`).write(`\nb`);
    expect(splitCrlfTripleBackslash.isInString()).to.equal(true);

    const splitCrlfSingleQuote = new CodeBlockWriter();
    splitCrlfSingleQuote.write(`'a\\\r`).write(`\nb'`);
    expect(splitCrlfSingleQuote.isInString()).to.equal(false);

    const splitCrlfAcrossChunk = new CodeBlockWriter();
    splitCrlfAcrossChunk.write(`"` + "a".repeat(4094) + `\\`).write(`\r`).write(`\nb"`);
    expect(splitCrlfAcrossChunk.isInString()).to.equal(false);
  });

  it("should handle escaped slashes and backslashes in regex", () => {
    doTest(`/'\\/'a'`, [false, false, false, false, false, false, false, false]);
    doTest(`/'\\\\/'a'`, [false, false, false, false, false, false, true, true, false]);
    doTest(`/'\\\\\\/'a'`, [false, false, false, false, false, false, false, false, false, false]);

    expect(new CodeBlockWriter().write(`/'\\\\/'a`).isInString()).to.equal(true);
    expect(new CodeBlockWriter().write(`/'\\\\\\/'a`).isInString()).to.equal(false);
    expect(new CodeBlockWriter().write(`/'\\\\/`).write(`'a`).isInString()).to.equal(true);
    expect(new CodeBlockWriter().write(`/'\\\\`).write(`/'a`).isInString()).to.equal(true);
    expect(new CodeBlockWriter().write(`/'\\`).write(`\\/'a`).isInString()).to.equal(true);
  });
});

function runSequentialCheck<T>(
  str: string,
  expectedValues: T[],
  func: (writer: CodeBlockWriter) => T,
  writer = new CodeBlockWriter(),
) {
  expect(str.length + 1).to.equal(expectedValues.length);
  expect(func(writer)).to.equal(expectedValues[0]);
  for (let i = 0; i < str.length; i++) {
    writer.write(str[i]);
    expect(func(writer)).to.equal(expectedValues[i + 1], `For char: ${JSON.stringify(str[i])} (${i})`);
  }
}

describe("#isInComment", () => {
  function doTest(str: string, expectedValues: boolean[]) {
    runSequentialCheck(str, expectedValues, writer => writer.isInComment());
  }

  it("should be in a comment for star comments", () => {
    doTest("/*\nt\n*/", [false, false, true, true, true, true, true, false]);
  });

  it("should be in a comment for line comments", () => {
    doTest("// t\nt", [false, false, true, true, true, false, false]);
  });

  it("should not close a star comment on /*/", () => {
    doTest("/*/", [false, false, true, true]);
    doTest("/**/", [false, false, true, true, false]);
    doTest("/*/*/", [false, false, true, true, true, false]);

    const splitWriter = new CodeBlockWriter();
    splitWriter.write("/*").write("/");
    expect(splitWriter.isInComment()).to.equal(true);
    splitWriter.write("*/");
    expect(splitWriter.isInComment()).to.equal(false);

    const splitSlashStar = new CodeBlockWriter();
    splitSlashStar.write("/").write("*/");
    expect(splitSlashStar.isInComment()).to.equal(true);

    const singleWrite = new CodeBlockWriter();
    singleWrite.write("/*/");
    expect(singleWrite.isInComment()).to.equal(true);
  });

  it("should not treat adjacent block comments or trailing * as a new comment", () => {
    doTest("/*a*//*b*/", [false, false, true, true, true, false, false, true, true, true, false]);
    doTest("1 /*a*/* 2", [false, false, false, false, true, true, true, false, false, false, false]);
    doTest("1 /*a*// 2", [false, false, false, false, true, true, true, false, false, false, false]);
    doTest("/*a*///b", [false, false, true, true, true, false, false, true, true]);

    const adjacent = new CodeBlockWriter();
    adjacent.write("/* a *//* b */");
    expect(adjacent.isInComment()).to.equal(false);
    expect(adjacent.closeComment().toString()).to.equal("/* a *//* b */");

    const adjacentSplit = new CodeBlockWriter();
    adjacentSplit.write("/* a */").write("/* b */");
    expect(adjacentSplit.isInComment()).to.equal(false);

    const adjacentMidSplit = new CodeBlockWriter();
    adjacentMidSplit.write("/* a *").write("//* b */");
    expect(adjacentMidSplit.isInComment()).to.equal(false);

    const mult = new CodeBlockWriter();
    mult.write("1 /* a */* 2");
    expect(mult.isInComment()).to.equal(false);
    expect(mult.closeComment().toString()).to.equal("1 /* a */* 2");

    const multSplit = new CodeBlockWriter();
    multSplit.write("1 /* a */").write("* 2");
    expect(multSplit.isInComment()).to.equal(false);

    const div = new CodeBlockWriter();
    div.write("1 /* a *// 2");
    expect(div.isInComment()).to.equal(false);

    const spacedLineComment = new CodeBlockWriter();
    spacedLineComment.write("/* a */ // b");
    expect(spacedLineComment.isInComment()).to.equal(true);
  });
});

describe("#isLastSpace", () => {
  function doTest(str: string, expectedValues: boolean[]) {
    runSequentialCheck(str, expectedValues, writer => writer.isLastSpace());
  }

  it("should be true when a space", () => {
    doTest("t t\t\r\n", [false, false, true, false, false, false, false]);
  });
});

describe("#isLastTab", () => {
  function doTest(str: string, expectedValues: boolean[]) {
    runSequentialCheck(str, expectedValues, writer => writer.isLastTab());
  }

  it("should be true when a tab", () => {
    doTest("t t\t\r\n", [false, false, false, false, true, false, false]);
  });
});

describe("#isOnFirstLineOfBlock", () => {
  function doTest(str: string, expectedValues: boolean[]) {
    runSequentialCheck(str, expectedValues, writer => writer.isOnFirstLineOfBlock());
  }

  it("should be true up until the new line", () => {
    doTest("t \t\n", [true, true, true, true, false]);
  });

  it("should be true when on a new block", () => {
    const writer = new CodeBlockWriter();
    assertState(true);
    writer.writeLine("testing");
    assertState(false);
    writer.inlineBlock(() => {
      assertState(true);
      writer.newLine();
      assertState(false);
      writer.indent(() => {
        assertState(true);
        writer.write("testing\n");
        assertState(false);
        writer.write("more\n");
        assertState(false);
      });
      assertState(false);
      writer.block(() => {
        assertState(true);
      });
      assertState(false);
    });
    assertState(false);

    function assertState(state: boolean) {
      expect(writer.isOnFirstLineOfBlock()).to.equal(state);
    }
  });
});

describe("#isAtStartOfFirstLineOfBlock", () => {
  function doTest(str: string, expectedValues: boolean[]) {
    runSequentialCheck(str, expectedValues, writer => writer.isAtStartOfFirstLineOfBlock());
  }

  it("should be true only for the first", () => {
    doTest("t \t\n", [true, false, false, false, false]);
  });

  it("should be true when on a new block at the start", () => {
    const writer = new CodeBlockWriter();
    assertState(true);
    writer.writeLine("testing");
    assertState(false);
    writer.inlineBlock(() => {
      assertState(true);
      writer.write(" ");
      assertState(false);
      writer.newLine();
      assertState(false);
      writer.indent(() => {
        assertState(true);
        writer.write("testing\n");
        assertState(false);
        writer.write("more\n");
        assertState(false);
      });
      assertState(false);
      writer.block(() => {
        assertState(true);
      });
      assertState(false);
    });
    assertState(false);

    function assertState(state: boolean) {
      expect(writer.isAtStartOfFirstLineOfBlock()).to.equal(state);
    }
  });
});

describe("#isLastNewLine", () => {
  function doTest(str: string, expectedValues: boolean[], customWriter?: CodeBlockWriter) {
    runSequentialCheck(str, expectedValues, writer => writer.isLastNewLine(), customWriter);
  }

  it("should be true when a new line", () => {
    doTest(" \nt", [false, false, true, false]);
  });

  it("should be true for \\n when specifying \\r\\n", () => {
    const writer = new CodeBlockWriter({ newLine: "\r\n" });
    doTest(" \nt", [false, false, true, false], writer);
  });
});

describe("#isLastBlankLine", () => {
  function doTest(str: string, expectedValues: boolean[], customWriter?: CodeBlockWriter) {
    runSequentialCheck(str, expectedValues, writer => writer.isLastBlankLine(), customWriter);
  }

  it("should be true when a blank line", () => {
    doTest(" \n\nt", [false, false, false, true, false]);
  });

  it("should be true when using \\r\\n", () => {
    doTest(" \n\r\nt", [false, false, false, false, true, false]);
  });
});

describe("#getLastChar", () => {
  function doTest(str: string, expectedValues: (string | undefined)[]) {
    runSequentialCheck(str, expectedValues, writer => writer.getLastChar());
  }

  it("should get the last char", () => {
    doTest(" \nt", [undefined, " ", "\n", "t"]);
  });
});

describe("#_getLastCharWithOffset", () => {
  function doTest(strs: string[], offset: number, expectedValue: string | undefined) {
    const writer = new CodeBlockWriter();
    for (const str of strs) {
      writer.write(str);
    }
    expect(writer._getLastCharCodeWithOffset(offset)).to.equal(expectedValue?.charCodeAt(0));
  }

  it("should return undefined for a negative number", () => {
    doTest(["values"], -1, undefined);
  });

  it("should return undefined for the text length", () => {
    doTest(["1", "2", "3"], 3, undefined);
  });

  it("should get when getting the first index", () => {
    doTest(["2", "1", "0"], 0, "0");
  });

  it("should get when getting the last index", () => {
    doTest(["3", "21", "0"], 3, "3");
  });

  it("should get when getting the last index of a write", () => {
    doTest(["3", "21", "0"], 2, "2");
  });

  it("should get when getting the first index of a write", () => {
    doTest(["3", "21", "0"], 1, "1");
  });
});

describe("indentNumberOfSpaces", () => {
  it("should indent 2 spaces", () => {
    const writer = new CodeBlockWriter({ indentNumberOfSpaces: 2 });
    writer.write("do").block(() => {
      writer.write("something");
    });

    const expected = `do {
  something
}`;

    expect(writer.toString()).to.equal(expected);
  });
});

describe("useTabs", () => {
  it("should use tabs", () => {
    const writer = new CodeBlockWriter({ useTabs: true });
    writer.write("do").block(() => {
      writer.write("do").block(() => {
        writer.write("something");
      });
    });

    const expected = `do {
\tdo {
\t\tsomething
\t}
}`;

    expect(writer.toString()).to.equal(expected);
  });
});

describe("#getOptions", () => {
  it("should have the options that were passed in", () => {
    const writer = new CodeBlockWriter({
      indentNumberOfSpaces: 8,
      newLine: "\r\n",
      useTabs: true,
      useSingleQuote: false,
    });
    expect(writer.getOptions()).to.deep.equal({
      indentNumberOfSpaces: 8,
      newLine: "\r\n",
      useTabs: true,
      useSingleQuote: false,
    });
  });
});

describe("chunk boundaries and optimization edge cases", () => {
  it("should preserve toString, endsWith, iterateLastChars, and _getLastCharCodeWithOffset across chunk boundaries", () => {
    const writer = new CodeBlockWriter();
    const blockA = "a".repeat(4090);
    const blockB = "1234567890";
    const blockC = "b".repeat(4100);
    const tail = "xyz";
    writer.write(blockA).write(blockB).write(blockC).write(tail);

    const expected = blockA + blockB + blockC + tail;
    expect(writer.getLength()).to.equal(expected.length);
    expect(writer.endsWith("z")).to.equal(true);
    expect(writer.endsWith("y")).to.equal(false);
    expect(writer.endsWith(tail)).to.equal(true);
    expect(writer.endsWith("bbb" + tail)).to.equal(true);
    expect(writer.endsWith("a" + blockB + blockC + tail)).to.equal(true);
    expect(writer.endsWith("x" + blockB + blockC + tail)).to.equal(false);
    expect(writer.endsWith("0".repeat(expected.length + 1))).to.equal(false);

    expect(writer._getLastCharCodeWithOffset(0)).to.equal("z".charCodeAt(0));
    expect(writer._getLastCharCodeWithOffset(tail.length)).to.equal("b".charCodeAt(0));
    expect(writer._getLastCharCodeWithOffset(tail.length + blockC.length)).to.equal("0".charCodeAt(0));
    expect(writer._getLastCharCodeWithOffset(expected.length - 1)).to.equal("a".charCodeAt(0));
    expect(writer._getLastCharCodeWithOffset(expected.length)).to.equal(undefined);

    const visited: [string, number][] = [];
    writer.iterateLastChars((ch, idx) => {
      visited.push([ch, idx]);
      if (visited.length === 5) {
        return true;
      }
    });
    expect(visited).to.deep.equal([
      ["z", expected.length - 1],
      ["y", expected.length - 2],
      ["x", expected.length - 3],
      ["b", expected.length - 4],
      ["b", expected.length - 5],
    ]);

    expect(writer.toString()).to.equal(expected);
    // calling toString twice and writing again after toString
    expect(writer.toString()).to.equal(expected);
    writer.write("!");
    expect(writer.endsWith("xyz!")).to.equal(true);
    expect(writer.toString()).to.equal(expected + "!");
  });

  it("should handle endsWith for medium unchunked buffers (> 256 chars) and small buffers", () => {
    const small = new CodeBlockWriter();
    small.write("hello world");
    expect(small.endsWith("world")).to.equal(true);
    expect(small.endsWith("worle")).to.equal(false);

    const medium = new CodeBlockWriter();
    medium.write("a".repeat(300) + "suffix");
    expect(medium.endsWith("suffix")).to.equal(true);
    expect(medium.endsWith("aaasuffix")).to.equal(true);
    expect(medium.endsWith("bsuffix")).to.equal(false);
    medium.write("2");
    expect(medium.endsWith("suffix2")).to.equal(true);
  });

  it("should track isLastBlankLine across chunk boundaries, carriage returns, and unsafeInsert", () => {
    const acrossChunk = new CodeBlockWriter();
    acrossChunk.write("a".repeat(4095)).newLine();
    expect(acrossChunk.isLastNewLine()).to.equal(true);
    expect(acrossChunk.isLastBlankLine()).to.equal(false);
    acrossChunk.newLine();
    expect(acrossChunk.isLastBlankLine()).to.equal(true);

    const trailingCr = new CodeBlockWriter();
    trailingCr.write("\n\n").write("\r");
    expect(trailingCr.isLastBlankLine()).to.equal(true);
    trailingCr.write("\r\r");
    expect(trailingCr.isLastBlankLine()).to.equal(true);
    trailingCr.write("a\r");
    expect(trailingCr.isLastBlankLine()).to.equal(false);

    const insertBeforeNewLine = new CodeBlockWriter();
    insertBeforeNewLine.write("\n").unsafeInsert(0, "\n");
    expect(insertBeforeNewLine.isLastBlankLine()).to.equal(true);

    const insertBreaksBlankLine = new CodeBlockWriter();
    insertBreaksBlankLine.write("\n\n").unsafeInsert(1, "a");
    expect(insertBreaksBlankLine.isLastBlankLine()).to.equal(false);

    const insertBeforeCr = new CodeBlockWriter();
    insertBeforeCr.write("\r").unsafeInsert(0, "\n\n");
    expect(insertBeforeCr.isLastBlankLine()).to.equal(true);

    const insertAcrossChunks = new CodeBlockWriter();
    const part1 = "a".repeat(4096);
    const part2 = "b".repeat(4096);
    insertAcrossChunks.write(part1).write(part2);
    insertAcrossChunks.unsafeInsert(0, "START:");
    insertAcrossChunks.unsafeInsert(6 + 4096, ":MID:");
    insertAcrossChunks.unsafeInsert(insertAcrossChunks.getLength(), ":END");
    expect(insertAcrossChunks.toString()).to.equal("START:" + part1 + ":MID:" + part2 + ":END");
  });

  it("should track escaped quotes and template spans across chunk boundaries", () => {
    const escapedQuote = new CodeBlockWriter();
    escapedQuote.write(`"` + "a".repeat(4094) + `\\`).write(`\\"`);
    expect(escapedQuote.isInString()).to.equal(false);

    const stillInString = new CodeBlockWriter();
    stillInString.write(`"` + "a".repeat(4095) + `\\`).write(`"`);
    expect(stillInString.isInString()).to.equal(true);

    const escapedSpan = new CodeBlockWriter();
    escapedSpan.write("`" + "a".repeat(4094) + "\\$").write("{");
    expect(escapedSpan.isInString()).to.equal(true);

    const unescapedSpan = new CodeBlockWriter();
    unescapedSpan.write("`" + "a".repeat(4093) + "\\\\$").write("{");
    expect(unescapedSpan.isInString()).to.equal(false);

    // three-segment traversal across str -> _currentText -> _texts
    const threeSegmentQuote = new CodeBlockWriter();
    threeSegmentQuote.write(`"` + "a".repeat(4094) + `\\`).write(`\\`).write(`"`);
    expect(threeSegmentQuote.isInString()).to.equal(false);

    // skip === _currentText.length (1) traversing into _texts
    const skipCurrentTextSpan = new CodeBlockWriter();
    skipCurrentTextSpan.write("`" + "a".repeat(4094) + "\\").write("$").write("{");
    expect(skipCurrentTextSpan.isInString()).to.equal(true);
  });

  it("should handle block comments and regexes across split writes and chunk boundaries", () => {
    const splitStarSlash = new CodeBlockWriter();
    splitStarSlash.write("/*").write("/");
    expect(splitStarSlash.isInComment()).to.equal(true);

    const splitStarStarSlash = new CodeBlockWriter();
    splitStarStarSlash.write("/*").write("*").write("/");
    expect(splitStarStarSlash.isInComment()).to.equal(false);

    const commentCloseAcrossChunk = new CodeBlockWriter();
    commentCloseAcrossChunk.write("/*" + "a".repeat(4093) + "*").write("/");
    expect(commentCloseAcrossChunk.isInComment()).to.equal(false);

    const regexKeywordAcrossChunk = new CodeBlockWriter();
    regexKeywordAcrossChunk.write(" ".repeat(4090) + "return").write(" /'a/");
    expect(regexKeywordAcrossChunk.isInString()).to.equal(false);

    const escapedRegexSlashAcrossChunk = new CodeBlockWriter();
    escapedRegexSlashAcrossChunk.write("const r = /" + "a".repeat(4084) + "\\").write("/'b");
    expect(escapedRegexSlashAcrossChunk.isInString()).to.equal(false);
  });

  it("should handle quote() fast paths, multiline strings, hangingIndent, and trailing backslashes", () => {
    const firstLine = new CodeBlockWriter();
    firstLine.block(() => {
      firstLine.quote("single \"line\"");
      expect(firstLine.isOnFirstLineOfBlock()).to.equal(true);
      firstLine.quote("multi\nline");
      expect(firstLine.isOnFirstLineOfBlock()).to.equal(false);
    });

    const crlfQuote = new CodeBlockWriter({ newLine: "\r\n" });
    crlfQuote.block(() => {
      crlfQuote.quote("a\nb\r\nc");
    });
    expect(crlfQuote.toString()).to.equal("{\r\n    \"a\\n\\\r\nb\\r\\n\\\r\nc\"\r\n}");

    const hangingLf = new CodeBlockWriter();
    hangingLf.hangingIndent(() => {
      hangingLf.quote("a\nb").newLine().write("c");
    });
    expect(hangingLf.toString()).to.equal("\"a\\n\\\nb\"\n    c");

    const savedStateLf = new CodeBlockWriter();
    savedStateLf.queueIndentationLevel(1);
    savedStateLf.withIndentationLevel(0, () => {
      savedStateLf.quote("a\nb");
    });
    expect(savedStateLf.getIndentationLevel()).to.equal(1);
    expect(savedStateLf.toString()).to.equal("\"a\\n\\\nb\"");

    const quoteInComment = new CodeBlockWriter();
    quoteInComment.write("// ").quote("a\nb");
    expect(quoteInComment.isInComment()).to.equal(false);
    // the opening quote is inside the line comment, so the closing quote on line 2 opens a string
    expect(quoteInComment.isInString()).to.equal(true);
    expect(quoteInComment.toString()).to.equal("// \"a\\n\\\nb\"");

    const quoteAfterPendingSlash = new CodeBlockWriter();
    quoteAfterPendingSlash.write("const r = /").quote("a");
    expect(quoteAfterPendingSlash.isInString()).to.equal(false);
    quoteAfterPendingSlash.write("'");
    expect(quoteAfterPendingSlash.isInString()).to.equal(false);
    quoteAfterPendingSlash.write("/'");
    expect(quoteAfterPendingSlash.isInString()).to.equal(true);

    const hangingCrlf = new CodeBlockWriter({ newLine: "\r\n" });
    hangingCrlf.hangingIndent(() => {
      hangingCrlf.quote("a\nb").newLine().write("c");
    });
    expect(hangingCrlf.toString()).to.equal("\"a\\n\\\r\nb\"\r\n    c");

    const afterBackslash = new CodeBlockWriter();
    afterBackslash.write("\\").quote("hello");
    expect(afterBackslash.isInString()).to.equal(true);
    expect(afterBackslash.toString()).to.equal(`\\"hello"`);

    const inTemplateSpan = new CodeBlockWriter();
    inTemplateSpan.write("`${").quote("hi").write("}`");
    expect(inTemplateSpan.isInString()).to.equal(false);
    expect(inTemplateSpan.toString()).to.equal("`${\"hi\"}`");

    const emptyQuoteIndented = new CodeBlockWriter();
    emptyQuoteIndented.block(() => {
      emptyQuoteIndented.quote("");
    });
    expect(emptyQuoteIndented.toString()).to.equal(`{\n    ""\n}`);
  });

  it("should update state when space, tab, or indent follows a pending slash or /*", () => {
    const regexSpace = new CodeBlockWriter();
    regexSpace.write("const r = /").space().write("'a/");
    expect(regexSpace.isInString()).to.equal(false);

    const regexTab = new CodeBlockWriter();
    regexTab.write("const r = /").tab().write("'a/");
    expect(regexTab.isInString()).to.equal(false);

    const regexIndent = new CodeBlockWriter();
    regexIndent.write("const r = /").indent(1).write("'a/");
    expect(regexIndent.isInString()).to.equal(false);

    const starSpace = new CodeBlockWriter();
    starSpace.write("/*").space().write("/");
    expect(starSpace.isInComment()).to.equal(true);
    starSpace.write("*/");
    expect(starSpace.isInComment()).to.equal(false);
  });

  it("should handle long top-level lines (>= 32 chars), deep indentation, and custom indent widths", () => {
    const longPlain = new CodeBlockWriter();
    longPlain.writeLine("const someVeryLongIdentifierName = computeSomething(alpha, beta, gamma);");
    expect(longPlain.isInString()).to.equal(false);
    expect(longPlain.isInComment()).to.equal(false);

    const longWithOpenString = new CodeBlockWriter();
    longWithOpenString.write("const someVeryLongIdentifierName = computeSomething() + \"open");
    expect(longWithOpenString.isInString()).to.equal(true);

    const longWithComment = new CodeBlockWriter();
    longWithComment.write("const someVeryLongIdentifierName = computeSomething(); // 'not a string");
    expect(longWithComment.isInComment()).to.equal(true);
    expect(longWithComment.isInString()).to.equal(false);

    const longWithRegex = new CodeBlockWriter();
    longWithRegex.write("const someVeryLongIdentifierName = /'not a string/;");
    expect(longWithRegex.isInString()).to.equal(false);

    const deepIndent = new CodeBlockWriter();
    deepIndent.setIndentationLevel(35).write("x");
    expect(deepIndent.toString()).to.equal(" ".repeat(35 * 4) + "x");

    const customWidth = new CodeBlockWriter({ indentNumberOfSpaces: 3 });
    customWidth.setIndentationLevel(2).write("x");
    expect(customWidth.toString()).to.equal("      x");
  });

  it("should restore indentation state if hangingIndent, hangingIndentUnlessBlock, or withIndentationLevel throws", () => {
    const w1 = new CodeBlockWriter();
    w1.setIndentationLevel(1);
    expect(() =>
      w1.hangingIndent(() => {
        w1.writeLine("a");
        throw new Error("boom");
      })
    ).to.throw("boom");
    expect(w1.getIndentationLevel()).to.equal(1);

    const w2 = new CodeBlockWriter();
    w2.setIndentationLevel(1);
    expect(() =>
      w2.hangingIndentUnlessBlock(() => {
        w2.writeLine("a");
        throw new Error("boom");
      })
    ).to.throw("boom");
    expect(w2.getIndentationLevel()).to.equal(1);

    const w3 = new CodeBlockWriter();
    w3.setIndentationLevel(1);
    expect(() =>
      w3.withIndentationLevel(3, () => {
        w3.queueIndentationLevel(5);
        throw new Error("boom");
      })
    ).to.throw("boom");
    expect(w3.getIndentationLevel()).to.equal(1);
    w3.newLine().write("after");
    expect(w3.toString()).to.equal("\n    after");

    const crBeforeBlock = new CodeBlockWriter();
    crBeforeBlock.hangingIndentUnlessBlock(() => {
      crBeforeBlock.write("{\r").newLine().write("a");
    });
    expect(crBeforeBlock.toString()).to.equal("{\r\na");

    const nestedHanging = new CodeBlockWriter();
    nestedHanging.setIndentationLevel(1);
    nestedHanging.hangingIndent(() => {
      nestedHanging.write("outer");
      nestedHanging.hangingIndent(() => {
        nestedHanging.write(" inner\nline2");
      });
      nestedHanging.newLine().write("line3");
    });
    expect(nestedHanging.getIndentationLevel()).to.equal(1);
    expect(nestedHanging.toString()).to.equal("    outer inner\n        line2\n        line3");
  });

  it("should handle carriage-return combinations and empty writeLine at nonzero indentation", () => {
    const crCombinations = new CodeBlockWriter();
    crCombinations.block(() => {
      crCombinations.write("a\r\r\nb\n\r\nc\rd");
    });
    expect(crCombinations.toString()).to.equal("{\n    a\r\n    b\n\n    c\rd\n}");

    const emptyWriteLine = new CodeBlockWriter();
    emptyWriteLine.setIndentationLevel(1).writeLine("");
    expect(emptyWriteLine.toString()).to.equal("    \n");

    const commentWithTrailingCr = new CodeBlockWriter();
    commentWithTrailingCr.block(() => {
      commentWithTrailingCr.write("// comment\r");
      commentWithTrailingCr.writeLine("const s = `a");
      commentWithTrailingCr.writeLine("b`;");
      commentWithTrailingCr.writeLine("const x = 1;");
    });
    expect(commentWithTrailingCr.isInString()).to.equal(false);
    expect(commentWithTrailingCr.toString()).to.equal("{\n    // comment\r\n    const s = `a\nb`;\n    const x = 1;\n}");

    const splitStandaloneCr = new CodeBlockWriter();
    splitStandaloneCr.setIndentationLevel(1).write("a\r").write("b");
    expect(splitStandaloneCr.toString()).to.equal("    a\rb");

    const spaceAfterCr = new CodeBlockWriter();
    spaceAfterCr.setIndentationLevel(1).write("a\r").space();
    expect(spaceAfterCr.toString()).to.equal("    a\r ");

    const quoteAfterCr = new CodeBlockWriter();
    quoteAfterCr.setIndentationLevel(1).write("a\r").quote("b");
    expect(quoteAfterCr.toString()).to.equal("    a\r\"b\"");

    const blankLineAfterCr = new CodeBlockWriter();
    blankLineAfterCr.write("a\r").blankLine();
    expect(blankLineAfterCr.toString()).to.equal("a\r\n\n");
    expect(blankLineAfterCr.isLastBlankLine()).to.equal(true);

    const firstLineAfterCr = new CodeBlockWriter();
    firstLineAfterCr.write("a");
    expect(firstLineAfterCr.isAtStartOfFirstLineOfBlock()).to.equal(false);
    firstLineAfterCr.write("\r");
    expect(firstLineAfterCr.isAtStartOfFirstLineOfBlock()).to.equal(false);
    expect(firstLineAfterCr.isLastNewLine()).to.equal(false);
  });

  it("should validate constructor indentNumberOfSpaces and space/tab/indent counts", () => {
    expect(new CodeBlockWriter({ indentNumberOfSpaces: 0 }).getOptions().indentNumberOfSpaces).to.equal(4);
    expect(() => new CodeBlockWriter({ useTabs: true, indentNumberOfSpaces: -2 })).to.throw();
    expect(() => new CodeBlockWriter({ indentNumberOfSpaces: 2.5 })).to.throw();
    expect(() => new CodeBlockWriter({ indentNumberOfSpaces: NaN })).to.throw();
    expect(() => new CodeBlockWriter({ indentNumberOfSpaces: Infinity })).to.throw();
    expect(() => new CodeBlockWriter({ indentNumberOfSpaces: -Infinity })).to.throw();

    const writer = new CodeBlockWriter();
    expect(() => writer.space(-0.5)).to.throw(RangeError);
    expect(() => writer.space(NaN)).to.throw(RangeError);
    expect(() => writer.space(Infinity)).to.throw(RangeError);
    expect(() => writer.tab(-0.5)).to.throw(RangeError);
    expect(() => writer.tab(NaN)).to.throw(RangeError);
    expect(() => writer.tab(Infinity)).to.throw(RangeError);
    expect(() => writer.indent(-0.5)).to.throw(RangeError);
    expect(() => writer.indent(NaN)).to.throw(RangeError);
    expect(() => writer.indent(Infinity)).to.throw(RangeError);
    expect(writer.toString()).to.equal("");
  });

  it("should handle endsWith without fragmenting chunks and unsafeInsert(0) on small writers", () => {
    const interleaved = new CodeBlockWriter();
    for (let i = 0; i < 600; i++) {
      interleaved.write("identifier").spaceIfLastNot().write("=");
      expect(interleaved.endsWith("identifier =")).to.equal(true);
      expect(interleaved.endsWith("=\nidentifier =")).to.equal(i > 0);
      expect(interleaved.endsWith("nope")).to.equal(false);
      interleaved.newLine();
    }
    expect(interleaved.toString().endsWith("identifier =\n")).to.equal(true);

    const prependSmall = new CodeBlockWriter();
    prependSmall.write("world");
    prependSmall.unsafeInsert(0, "hello ");
    expect(prependSmall.endsWith("hello world")).to.equal(true);
    expect(prependSmall.toString()).to.equal("hello world");

    const prependOverChunk = new CodeBlockWriter();
    prependOverChunk.write("tail");
    prependOverChunk.unsafeInsert(0, "a".repeat(4100));
    expect(prependOverChunk.endsWith("aaatail")).to.equal(true);
    expect(prependOverChunk.toString()).to.equal("a".repeat(4100) + "tail");

    const prependNewLineOnNewLine = new CodeBlockWriter();
    prependNewLineOnNewLine.write("\n").unsafeInsert(0, "\n");
    expect(prependNewLineOnNewLine.isLastBlankLine()).to.equal(true);

    const repeatedPrepend = new CodeBlockWriter();
    repeatedPrepend.write("body\n");
    for (let i = 0; i < 40; i++) {
      repeatedPrepend.unsafeInsert(0, "import x;\n");
    }
    expect(repeatedPrepend.isLastNewLine()).to.equal(true);
    expect(repeatedPrepend.isLastBlankLine()).to.equal(false);
    expect(repeatedPrepend.toString()).to.equal("import x;\n".repeat(40) + "body\n");
  });

  it("should handle plain multiline fast paths, block() state fallbacks, and blankLine() fast paths", () => {
    const indentZero = new CodeBlockWriter();
    indentZero.write("a\nb\n\nc\n");
    expect(indentZero.isLastNewLine()).to.equal(true);
    expect(indentZero.isLastBlankLine()).to.equal(false);
    indentZero.write("\n");
    expect(indentZero.isLastBlankLine()).to.equal(true);
    expect(indentZero.toString()).to.equal("a\nb\n\nc\n\n");

    const indentZeroDouble = new CodeBlockWriter();
    indentZeroDouble.write("a\n\n");
    expect(indentZeroDouble.isLastBlankLine()).to.equal(true);

    const indentedCrlf = new CodeBlockWriter({ newLine: "\r\n", indentNumberOfSpaces: 20 });
    indentedCrlf.block(() => {
      indentedCrlf.write("a\n\nb\r\nc\rd");
    });
    const pad = " ".repeat(20);
    expect(indentedCrlf.toString()).to.equal(`{\r\n${pad}a\r\n\r\n${pad}b\r\n${pad}c\rd\r\n}`);

    const blockEndsInComment = new CodeBlockWriter();
    blockEndsInComment.write("fn()").block(() => {
      blockEndsInComment.write("// open line comment");
    });
    expect(blockEndsInComment.isInComment()).to.equal(false);
    expect(blockEndsInComment.toString()).to.equal("fn() {\n    // open line comment\n}");

    const blockEndsInTemplate = new CodeBlockWriter();
    blockEndsInTemplate.write("fn()").block(() => {
      blockEndsInTemplate.write("`unclosed");
    });
    expect(blockEndsInTemplate.isInString()).to.equal(true);
    expect(blockEndsInTemplate.toString()).to.equal("fn() {\n    `unclosed\n}");

    const blankFast = new CodeBlockWriter({ newLine: "\r\n" });
    blankFast.write("a").blankLine().write("b").newLine().blankLine();
    expect(blankFast.isLastBlankLine()).to.equal(true);
    expect(blankFast.toString()).to.equal("a\r\n\r\nb\r\n\r\n");
  });

  it("should handle long template spans, indented JSDoc, and all 15 regex-preceding keywords", () => {
    const longTemplate = new CodeBlockWriter();
    longTemplate.write("const s = `0123456789abcdef\\`\\${notSpan}\\\\${'inner' + `${1 + 2}`}0123456789abcdef`;");
    expect(longTemplate.isInString()).to.equal(false);

    const splitDollarLong = new CodeBlockWriter();
    splitDollarLong.write("`0123456789abcdef\\").write("${notSpan}0123456789abcdef`");
    expect(splitDollarLong.isInString()).to.equal(false);

    const indentedBofComment = new CodeBlockWriter();
    indentedBofComment.setIndentationLevel(1).write("/* c */ /'a/;");
    expect(indentedBofComment.isInString()).to.equal(false);

    const indentedJsdocRegex = new CodeBlockWriter();
    indentedJsdocRegex.block(() => {
      indentedJsdocRegex.writeLine("/**");
      indentedJsdocRegex.writeLine(" * Doc.");
      indentedJsdocRegex.writeLine(" */");
      indentedJsdocRegex.writeLine("const r = /'a/;");
    });
    expect(indentedJsdocRegex.isInString()).to.equal(false);

    const keywords = ["void", "yield", "else", "case", "delete", "typeof", "of", "instanceof", "return", "in", "do", "await", "default", "new", "throw"];
    for (const kw of keywords) {
      expect(new CodeBlockWriter().write(`${kw} /'a/;`).isInString()).to.equal(false, `keyword ${kw}`);
      expect(new CodeBlockWriter().write(`x${kw} / 2 + 'px`).isInString()).to.equal(true, `prefixed ${kw}`);
    }
    for (const ident of ["totalAmount", "basePrice", "avoid", "cof", "win", "todo", "knew"]) {
      expect(new CodeBlockWriter().write(`const x = ${ident} / 2 + 'px`).isInString()).to.equal(true, `ident ${ident}`);
    }

    // split-write keyword matching through cross-chunk and startIdx === 0 boundaries
    expect(new CodeBlockWriter().write("re").write("turn /'a/;").isInString()).to.equal(false);
    expect(new CodeBlockWriter().write("x").write("return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("α").write("return / 2 + 'px").isInString()).to.equal(true);
    expect(new CodeBlockWriter().write("instance").write("of /'a/;").isInString()).to.equal(false);

    // writeLine("// ...") fast path: _lineCommentEndPos and hangingIndentUnlessBlock
    const unindentedCommentDot = new CodeBlockWriter();
    unindentedCommentDot.writeLine("// comment.").write("return /'a/;");
    expect(unindentedCommentDot.isInString()).to.equal(false);

    const indentedCommentDot = new CodeBlockWriter();
    indentedCommentDot.block(() => {
      indentedCommentDot.writeLine("// comment.");
      indentedCommentDot.writeLine("return /'a/;");
    });
    expect(indentedCommentDot.isInString()).to.equal(false);

    const hangingCommentBrace = new CodeBlockWriter();
    hangingCommentBrace.hangingIndentUnlessBlock(() => {
      hangingCommentBrace.writeLine("// {\r");
      hangingCommentBrace.write("a");
    });
    expect(hangingCommentBrace.toString()).to.equal("// {\r\na");

    // writeLine CR edge cases
    const writeLineCr = new CodeBlockWriter();
    writeLineCr.writeLine("a").writeLine("\r");
    expect(writeLineCr.isLastBlankLine()).to.equal(true);

    const hangingBraceCr = new CodeBlockWriter();
    hangingBraceCr.hangingIndentUnlessBlock(() => {
      hangingBraceCr.writeLine("{\r");
      hangingBraceCr.write("a");
    });
    expect(hangingBraceCr.toString()).to.equal("{\r\na");

    // block(), inlineBlock(), and multiline quote() inside template span `${...}`
    const templateBlockAndQuote = new CodeBlockWriter();
    templateBlockAndQuote.write("`${").inlineBlock(() => {
      templateBlockAndQuote.quote("a\nb");
    }).write("}`");
    expect(templateBlockAndQuote.isInString()).to.equal(false);
    expect(templateBlockAndQuote.toString()).to.equal("`${{\n    \"a\\n\\\nb\"\n}}`");

    const templateCrlfQuote = new CodeBlockWriter({ newLine: "\r\n" });
    templateCrlfQuote.write("`${").block(() => {
      templateCrlfQuote.quote("a\nb");
    }).write("}`");
    expect(templateCrlfQuote.isInString()).to.equal(false);
    expect(templateCrlfQuote.toString()).to.equal("`${ {\r\n    \"a\\n\\\r\nb\"\r\n}\r\n}`");
  });
});
