(() => {
  "use strict";

  const blank = "□";
  const name = id => "q" + String(id).replace(/\d/g, d => "₀₁₂₃₄₅₆₇₈₉"[d]);

  function counted(expression, minOne = false) {
    const blocks = Pattern.parse(expression);
    const alphabet = blocks.map(b => b.symbol);
    if (alphabet.length < 2) throw new SyntaxError("Enter at least two blocks, as in a^nb^n.");
    if (alphabet.length > 12) throw new RangeError("Use at most 12 counted or fixed blocks.");
    if (new Set(alphabet).size !== alphabet.length) throw new SyntaxError("Use distinct symbols for each block.");
    // Keep work symbols disjoint from the input, including uppercase inputs.
    const markers = [..."XYZABCDEFGHIJKLMNOPQRSTUVW"].filter(c => !alphabet.includes(c));
    const marks = alphabet.map((symbol, i) => ({ symbol, marker: markers[i] }));
    const sameCount = blocks.every(b => !b.constant && b.terms.length === 1 &&
      b.terms[0].coefficient === 1 && b.terms[0].variable === blocks[0].terms[0].variable);
    if (sameCount) return equal(alphabet, marks, minOne);

    const anchors = new Map();
    blocks.forEach(({ terms }, i) => {
      if (terms.length === 1 && !anchors.has(terms[0].variable)) anchors.set(terms[0].variable, i);
    });
    for (const block of blocks) {
      for (const { variable } of block.terms) {
        if (!anchors.has(variable)) {
          throw new SyntaxError("Count “" + variable + "” needs a block using that variable alone, as in a^" + variable + ".");
        }
      }
    }
    const last = blocks.length - 1;
    // Special case for a final weighted sum of the independent prefix counts.
    if (anchors.size === last && blocks[last].terms.length === last &&
        blocks.every((b, i) => !b.constant && (i === last ||
          (b.terms.length === 1 && anchors.get(b.terms[0].variable) === i)))) {
      return sum(blocks, marks, minOne);
    }
    return linear(blocks, marks, anchors, minOne);
  }

  function equal(alphabet, marks, minOne) {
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

  function builder(marks, family) {
    const labels = [];
    const rules = [];
    function state(label) {
      if (labels.length >= 64) throw new RangeError("This pattern needs over 64 nonhalting states. Use smaller counts or fewer blocks.");
      return labels.push(label) - 1;
    }
    function rule(from, to, read, move, write = read) {
      if (rules.length >= 512) throw new RangeError("This pattern needs over 512 rules. Use fewer blocks.");
      rules.push({ from, to, read, write, move });
    }
    function finish() {
      const end = labels.push("Halt and accept.") - 1;
      const reject = labels.push("Halt and reject.") - 1;
      const size = labels.length;
      for (const r of rules) {
        if (r.to === "accept") r.to = end;
        if (r.to === "reject") r.to = reject;
      }
      const names = labels.map((_, i) => name(i));
      const alphabet = marks.map(m => m.symbol);
      return { start: 0, end, reject, size, rules, blank, alphabet, names, labels, marks, family };
    }
    return { state, rule, finish };
  }

  // Take one group from an input block, then its contribution from the
  // last block. The nearest marked input symbol tells the return scan
  // which phase to resume. Phases only advance, enforcing block order.
  function sum(blocks, marks, minOne) {
    const { state, rule, finish } = builder(marks, "sum");
    const sources = marks.slice(0, -1);
    const last = sources.length;
    const target = marks[last];
    const positiveStart = minOne && last > 1;
    if (positiveStart) state("Require the first " + sources[0].symbol + " to start a positive count.");
    const phases = sources.map(({ symbol }, i) => {
      const count = blocks[i].terms[0].coefficient;
      const action = count === 1 ? "Mark the next " + symbol : "Start a group of " + count + " " + symbol + " symbols";
      return state(action + " or advance to the next block.");
    });
    const wanted = new Map(blocks[last].terms.map(t => [t.variable, t.coefficient]));
    const searches = new Map();
    const needed = sources.map(({ symbol }, i) => {
      const { variable, coefficient } = blocks[i].terms[0];
      const count = wanted.get(variable);
      if (!searches.has(count)) {
        searches.set(count, Array.from({ length: count }, (_, k) =>
          state(count === 1 ? "Find the next " + target.symbol + " and mark it " + target.marker + "." :
            "Mark " + target.symbol + " number " + (k + 1) + " of " + count + " for this group.")));
      }
      let next = searches.get(count)[0];
      for (let k = coefficient; k > 1; k--) {
        const more = state("Mark " + symbol + " " + k + " of " + coefficient + " for this group.");
        rule(more, next, symbol, "R", marks[i].marker);
        next = more;
      }
      return next;
    });
    const back = state("Return to the most recent marked source symbol and resume its block.");
    const scan = state("Check that every remaining symbol is a marked " + target.symbol + ".");

    if (positiveStart) rule(0, needed[0], sources[0].symbol, "R", sources[0].marker);
    rule(0, minOne ? "reject" : "accept", blank, "S");
    sources.forEach(({ symbol, marker }, i) => {
      for (let j = i; j < last && (!minOne || j <= i + 1); j++) {
        rule(phases[i], needed[j], sources[j].symbol, "R", sources[j].marker);
      }
      if (!minOne || i === last - 1) rule(phases[i], scan, target.marker, "R");
      rule(back, back, symbol, "L");
      rule(back, phases[i], marker, "R");
    });
    for (const chain of searches.values()) {
      for (const { symbol } of sources) rule(chain[0], chain[0], symbol, "R");
      rule(chain[0], chain[0], target.marker, "R");
      chain.forEach((id, k) => {
        const next = chain[k + 1] ?? back;
        rule(id, next, target.symbol, next === back ? "L" : "R", target.marker);
        rule(id, "reject", blank, "S");
      });
    }
    rule(back, back, target.marker, "L");
    rule(scan, scan, target.marker, "R");
    rule(scan, "accept", blank, "S");
    return finish();
  }

  // One round for variable v crosses out its coefficient in every block
  // that mentions v. A single-variable block tells the machine whether
  // another such round is required, including when a sum comes first.
  function linear(blocks, marks, anchors, minOne) {
    const { state, rule, finish } = builder(marks, "linear");
    const byVar = new Map();
    blocks.forEach((block, i) => {
      for (const { variable, coefficient } of block.terms) {
        if (!byVar.has(variable)) byVar.set(variable, []);
        byVar.get(variable).push({ i, coefficient });
      }
    });

    // Subtract the constant offset and, for positive counts, one unit of
    // every variable. All remaining counts can then start at zero.
    const entries = [];
    const passes = [];
    const independent = new Set();
    blocks.forEach(({ symbol, terms, constant }, i) => {
      const base = constant + (minOne ? terms.reduce((sum, t) => sum + t.coefficient, 0) : 0);
      const required = [];
      for (let k = 1; k <= base; k++) {
        required.push(state("Mark required " + symbol + " " + k + " of " + base + "."));
      }
      const pass = state("Check the order of the " + symbol + " block.");
      entries.push(required[0] ?? pass);
      passes.push(pass);
      required.forEach((id, k) => rule(id, required[k + 1] ?? pass, symbol, "R", marks[i].marker));
      if (!terms.length) return;
      if (terms.length === 1 && byVar.get(terms[0].variable).length === 1) {
        // An independent count needs only a divisibility check. Mark
        // complete groups on the first pass to avoid repeated scans.
        independent.add(i);
        let next = pass;
        for (let k = terms[0].coefficient; k > 1; k--) {
          const more = state("Mark " + symbol + " " + k + " of " + terms[0].coefficient + ".");
          rule(more, next, symbol, "R", marks[i].marker);
          next = more;
        }
        rule(pass, next, symbol, "R", marks[i].marker);
      } else rule(pass, pass, symbol, "R");
    });

    const back = state("Rewind to the left end of the input.");
    passes.forEach((pass, i) => {
      for (const { symbol } of marks.slice(i + 1)) rule(pass, entries[i + 1], symbol, "S");
      if (i + 1 < marks.length) rule(pass, entries[i + 1], blank, "S");
      else rule(pass, back, blank, "L");
    });

    const pick = state("Check for remaining input and choose the next count to match.");
    const find = state("Find a single-variable block that can account for the unmarked symbols.");
    function rewind(from, to) {
      for (const { symbol, marker } of marks) {
        rule(from, from, symbol, "L");
        rule(from, from, marker, "L");
      }
      rule(from, to, blank, "R");
    }
    rewind(back, pick);
    rule(pick, "accept", blank, "S");
    rule(find, "reject", blank, "S");
    const sourceAt = new Map([...anchors].map(([v, id]) => [id, v]));
    marks.forEach(({ marker, symbol }, i) => {
      rule(pick, pick, marker, "R");
      rule(find, find, marker, "R");
      if (!blocks[i].terms.length || independent.has(i)) return;
      const variable = sourceAt.get(i);
      if (variable === undefined) {
        rule(pick, find, symbol, "R");
        rule(find, find, symbol, "R");
        return;
      }
      const plan = byVar.get(variable);
      const chain = [];
      for (const { i: block, coefficient } of plan) {
        for (let k = 1; k <= coefficient; k++) {
          const id = state("For " + variable + ", mark " + marks[block].symbol + " " + k + " of " + coefficient + ".");
          chain.push({ block, id, k });
        }
      }
      const earlier = plan[0].i !== i;
      const begin = earlier ? state("Rewind to match the earlier blocks that contain " + variable + ".") : chain[0].id;
      if (earlier) rewind(begin, chain[0].id);
      for (const from of [pick, find]) rule(from, begin, symbol, earlier ? "L" : "S");

      chain.forEach(({ block, id, k }, j) => {
        const target = marks[block];
        if (k === 1 && (j || earlier)) {
          const previous = j ? chain[j - 1].block : 0;
          for (const m of marks.slice(previous, block)) {
            rule(id, id, m.symbol, "R");
            rule(id, id, m.marker, "R");
          }
          rule(id, id, target.marker, "R");
        }
        const next = chain[j + 1]?.id ?? back;
        rule(id, next, target.symbol, next === back ? "L" : "R", target.marker);
      });
    });
    return finish();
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
        if (machine.family === "linear") {
          return result("rejected", "Unmarked symbols remain, but no single-variable block can account for them.");
        }
        if (machine.marks.length) {
          if (!chars.length) return result("rejected", "Each block needs at least one symbol.");
          const previous = trace[trace.length - 2].state;
          const index = machine.family === "sum" ? machine.marks.length - 1 : previous;
          return result("rejected", "The head reached a blank before finding another “" + machine.marks[index].symbol + "”.");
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
