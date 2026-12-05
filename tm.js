(() => {
  "use strict";

  const blank = "□";
  const name = id => "q" + String(id).replace(/\d/g, d => "₀₁₂₃₄₅₆₇₈₉"[d]);

  function blocks(expression) {
    if ([...expression].length > 256) throw new RangeError("Use at most 256 characters in a pattern.");
    let source = expression.replace(/\s/gu, "").replace(/[ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ]/gu, c => "^" + c.normalize("NFKC"));
    while (source.startsWith("(") && source.endsWith(")")) source = source.slice(1, -1);
    const token = /([\p{L}\p{Nd}])\^(?:\{([a-z])\}|([a-z]))/uy;
    const alphabet = [];
    let variable;
    while (token.lastIndex < source.length) {
      const match = token.exec(source);
      if (!match || match[1] === "ε") {
        throw new SyntaxError("Give each letter or digit a count, as in a^nb^nc^n or aⁿbⁿcⁿ.");
      }
      const [, symbol, braced, plain] = match;
      const count = braced || plain;
      if (variable && count !== variable) throw new SyntaxError("Use the same count on every block.");
      if (alphabet.includes(symbol)) throw new SyntaxError("Use distinct symbols for each block.");
      variable = count;
      alphabet.push(symbol);
    }
    if (alphabet.length < 2) throw new SyntaxError("Enter at least two counted blocks, as in a^nb^n.");
    if (alphabet.length > 12) throw new RangeError("Use at most 12 counted blocks.");
    return alphabet;
  }

  function counted(expression, minOne = false) {
    const alphabet = blocks(expression);
    // Keep work symbols disjoint from the input, including uppercase inputs.
    const markers = [..."XYZABCDEFGHIJKLMNOPQRSTUVW"].filter(c => !alphabet.includes(c));
    const marks = alphabet.map((symbol, i) => ({ symbol, marker: markers[i] }));
    const back = marks.length;
    const scan = back + 1;
    const end = back + 2;
    const reject = back + 3;
    const size = reject + 1;
    const names = Array.from({ length: size }, (_, i) => name(i));
    const labels = [];
    const rules = [];
    function rule(from, to, read, move, write = read) {
      rules.push({ from, to, read, write, move });
    }
    const first = marks[0];
    labels.push("Mark the next " + first.symbol + " with " + first.marker + ", or start the final scan.");
    rule(0, 1, first.symbol, "R", first.marker);
    rule(0, scan, marks[1].marker, "R");
    rule(0, minOne ? reject : end, blank, "S");

    // A scan can skip only the previous block's unmarked suffix and the
    // current block's marked prefix. It cannot cross any later block.
    for (let i = 1; i < marks.length; i++) {
      const { symbol, marker } = marks[i];
      labels.push("Find the next " + symbol + " and replace it with " + marker + ".");
      rule(i, i, marks[i - 1].symbol, "R");
      rule(i, i, marker, "R");
      rule(i, i + 1, symbol, i + 1 === back ? "L" : "R", marker);
      rule(i, reject, blank, "S");
    }

    labels.push("Return to the most recent " + first.marker + " and move right to start another round.");
    for (const { symbol } of marks.slice(0, -1)) rule(back, back, symbol, "L");
    for (const { marker } of marks.slice(1)) rule(back, back, marker, "L");
    rule(back, 0, first.marker, "R");

    // Accept only if every remaining cell up to the blank is marked.
    labels.push("Check that all remaining symbols are marked.", "Halt and accept.", "Halt and reject.");
    for (const { marker } of marks.slice(1)) rule(scan, scan, marker, "R");
    rule(scan, end, blank, "S");
    return { start: 0, end, reject, size, rules, blank, alphabet, names, labels, marks };
  }

  function program(source) {
    if ([...source].length > 8192) throw new RangeError("Use at most 8,192 characters in a program.");
    const lines = source.split(/\r\n?|\n/u);
    const parsed = [];
    const states = new Set(["q0"]);
    const reads = new Set();
    const seen = new Set();
    let input;
    for (const [lineNumber, raw] of lines.entries()) {
      const line = raw.trim();
      if (!line) continue;
      function fail(message) {
        throw new SyntaxError(message + " (line " + (lineNumber + 1) + ")");
      }
      function symbol(text) {
        if ([...text].length !== 1) fail("Use one character for each symbol.");
        return text;
      }
      function state(text) {
        if (text === "accept" || text === "reject") return text;
        const key = text.replace(/[₀-₉]/gu, digit => digit.normalize("NFKC"));
        if (!/^q(?:0|[1-9]\d{0,2})$/.test(key)) {
          fail("Use q0 to q999, accept or reject for a state name.");
        }
        states.add(key);
        return key;
      }

      if (/^input(?:\s|$)/u.test(line)) {
        if (input) fail("List the input alphabet on a single line.");
        input = new Set(line.split(/\s+/u).slice(1).map(symbol));
        if (input.has(blank)) fail("□ is the tape blank. Remove it from the input alphabet.");
        continue;
      }
      const match = /^(\S+)\s+(\S+)\s*(?:->|→)\s*(\S+)\s+(\S+)\s+(\S+)$/u.exec(line);
      if (!match) fail("Write one rule per line, as in q0 a -> q1 X R.");
      const from = state(match[1]);
      const read = symbol(match[2]);
      const to = state(match[3]);
      const write = symbol(match[4]);
      const move = match[5].toUpperCase();
      if (from === "accept" || from === "reject") fail("Halting states cannot have outgoing rules.");
      if (!["L", "R", "S"].includes(move)) fail("Use L for left, R for right or S to stay.");
      const key = from + ":" + read;
      if (seen.has(key)) fail("Duplicate rule for " + from + " reading “" + read + "”. Keep only one.");
      seen.add(key);
      if (read !== blank) reads.add(read);
      parsed.push({ from, to, read, write, move });
    }
    if (!parsed.some(rule => rule.from === "q0")) throw new SyntaxError("Add a rule for the start state q0.");
    if (parsed.length > 256) throw new RangeError("Use at most 256 rules.");
    if (states.size > 64) throw new RangeError("Use at most 64 nonhalting states.");
    const alphabet = [...(input || reads)];
    if (alphabet.length > 64) throw new RangeError("Use at most 64 distinct input symbols.");

    // Sparse names such as q0, q99 still map to dense indices on the diagram.
    const numbered = [...states].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    const names = [...numbered.map(s => name(s.slice(1))), "accept", "reject"];
    const labels = numbered.map((_, i) => i === 0 ? "Start the program." : "Follow the rules for " + names[i] + ".");
    labels.push("Halt and accept.", "Halt and reject.");
    const ids = new Map([...numbered, "accept", "reject"].map((s, i) => [s, i]));
    const rules = parsed.map(rule => ({ ...rule, from: ids.get(rule.from), to: ids.get(rule.to) }));
    return {
      start: 0, end: ids.get("accept"), reject: ids.get("reject"), size: names.length,
      rules, blank, alphabet, names, labels, marks: []
    };
  }

  function compile(expression, minOne = false) {
    return /->|→|^\s*input(?:\s|$)/mu.test(expression)
      ? program(expression) : counted(expression, minOne);
  }

  // The head starts on the first input cell. All other integer addresses,
  // including negative ones, initially contain the blank. Trace entries
  // store just the applied rule and the resulting state and head position.
  function run(machine, word) {
    const chars = [...word];
    if (chars.length > 512) throw new RangeError("Test strings can contain up to 512 symbols.");
    const tape = new Map(chars.entries());
    let head = 0;
    let state = machine.start;
    const trace = [{ state, head, rule: null }];
    const result = (status, reason) => ({ status, reason, trace });
    const outside = chars.findIndex(ch => !machine.alphabet.includes(ch));
    if (outside !== -1) {
      return result("rejected", "“" + chars[outside] + "” at position " + (outside + 1) +
        " is outside the input alphabet. The machine did not start.");
    }

    const lookup = Array.from({ length: machine.size }, () => new Map());
    machine.rules.forEach(({ from, read }, index) => lookup[from].set(read, index));
    for (;;) {
      if (state === machine.end) return result("accepted", "The machine halted in the accepting state.");
      if (state === machine.reject) {
        if (machine.marks.length) {
          if (!chars.length) return result("rejected", "Each block needs at least one symbol.");
          const previous = trace[trace.length - 2].state;
          return result("rejected", "The head reached a blank before finding another “" + machine.marks[previous].symbol + "”.");
        }
        return result("rejected", "The machine halted in the rejecting state.");
      }
      const read = tape.get(head) ?? machine.blank;
      const index = lookup[state].get(read);
      if (index === undefined) {
        return result("rejected", "No rule applies in " + machine.names[state] + " on “" + read +
          "” at cell " + head + ". The machine halted.");
      }
      if (trace.length > 200000) {
        return result("limit", "The machine ran for 200,000 steps without halting. Acceptance is undetermined.");
      }
      const { to, write, move } = machine.rules[index];
      if (write === machine.blank) tape.delete(head);
      else tape.set(head, write);
      if (move === "L") head--;
      if (move === "R") head++;
      state = to;
      trace.push({ state, head, rule: index });
    }
  }

  globalThis.TM = { compile, counted, program, run };
})();
