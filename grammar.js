(() => {
  "use strict";

  const bottom = "⊥";
  const variable = /^[A-Z]$/;
  const terminal = /^[\p{Ll}\p{Lo}\p{N}\p{P}\p{S}]$/u;

  function compile(expression) {
    if (typeof expression !== "string") throw new TypeError("Enter a grammar as text.");
    if (expression.length > 4096 || [...expression].length > 2048) {
      throw new RangeError("Use at most 2,048 characters in the grammar.");
    }

    const lines = expression.split(/[;\n\r\u2028\u2029]/u).map(s => s.trim()).filter(Boolean);
    if (!lines.length) throw new SyntaxError("Enter a rule such as S → aSb | ε.");
    const symbols = new Set();
    const productions = [];
    const defined = new Set();
    const seen = new Set();

    for (const [i, line] of lines.entries()) {
      function invalid(message) {
        throw new SyntaxError(message + " (rule " + (i + 1) + ")");
      }
      const match = /^([A-Z])\s*(?:→|->)(.*)$/u.exec(line);
      if (!match) invalid("Start each rule with one uppercase letter A–Z followed by → or ->.");
      const [, lhs, rhs] = match;
      defined.add(lhs);
      if (/(?:→|->)/u.test(rhs)) invalid("Separate rules with a new line or a semicolon.");
      for (const option of rhs.split("|")) {
        const value = option.replace(/\s/gu, "");
        if (!value) invalid("Write ε for an empty alternative.");
        if (value.includes("ε") && value !== "ε") invalid("Use ε on its own in an alternative.");
        const push = value === "ε" ? [] : [...value];
        if (push.length > 32) throw new RangeError("Use at most 32 symbols in each alternative.");
        for (const symbol of push) {
          if (variable.test(symbol)) continue;
          if (symbol === bottom) invalid("⊥ is reserved for the bottom of the stack.");
          if (symbol === "∪") invalid("Use | to separate grammar alternatives.");
          if (symbol === "∅") invalid("∅ is the empty language. Use ε if you mean the empty string.");
          if (/["'“”‘’\\]/u.test(symbol)) invalid("Write terminals directly without quotes or backslashes.");
          if (!terminal.test(symbol)) invalid("Unsupported symbol “" + symbol + "”. Use A–Z for variables.");
          symbols.add(symbol);
          if (symbols.size > 32) throw new RangeError("Use at most 32 distinct terminal symbols.");
        }
        const key = lhs + value;
        if (seen.has(key)) continue;
        seen.add(key);
        if (seen.size > 64) throw new RangeError("Use at most 64 distinct alternatives in total.");
        productions.push({ from: 1, to: 1, read: null, pop: lhs, push });
      }
    }
    for (const {pop, push} of productions) {
      for (const symbol of push) {
        if (variable.test(symbol) && !defined.has(symbol)) {
          throw new SyntaxError("Add a rule for " + symbol + ", which appears in a rule for " + pop + ".");
        }
      }
    }

    const alphabet = [...symbols].sort();
    // Minimum word lengths let the simulator skip stacks requiring too much
    // input. Variables with no finite derivation stay at Infinity.
    const minLength = { [bottom]: 0 };
    for (const c of symbols) minLength[c] = 1;
    for (const v of defined) minLength[v] = Infinity;
    let changed;
    do {
      changed = false;
      for (const {pop, push} of productions) {
        const length = push.reduce((n, c) => n + minLength[c], 0);
        if (length < minLength[pop]) {
          minLength[pop] = length;
          changed = true;
        }
      }
    } while (changed);

    // The initial stack already contains ⊥. Push arrays are top-first, so
    // expansion puts the leftmost grammar symbol on top for the next move.
    const rules = [
      { from: 0, to: 1, read: null, pop: null, push: [productions[0].pop] },
      ...productions,
      ...alphabet.map(c => ({ from: 1, to: 1, read: c, pop: c, push: [] })),
      { from: 1, to: 2, read: null, pop: bottom, push: [] }
    ];
    return { start: 0, end: 2, size: 3, alphabet, rules, bottom, grammar: true, minLength };
  }

  // Earley items remember a single witness per (rule, dot, start, end).
  // Keeping one witness suffices for membership, even with recursive cycles.
  // Return indices of actual PDA transitions, ready to replay on the stack.
  function path(machine, input) {
    const chars = [...input];
    if (chars.length > 512) throw new RangeError("Try a string of at most 512 symbols.");
    const {rules, minLength} = machine;
    const root = rules[0].push[0];
    if (minLength[root] > chars.length) return null;
    const expand = new Map();
    const consume = new Map();
    for (let id = 1; id < rules.length - 1; id++) {
      const {pop, read} = rules[id];
      if (read !== null) consume.set(read, id);
      else {
        if (!expand.has(pop)) expand.set(pop, []);
        expand.get(pop).push(id);
      }
    }
    if (chars.some(c => !consume.has(c))) return null;

    const chart = Array.from({length: chars.length + 1}, () => ({
      items: new Map(), waiting: new Map(), finished: new Map()
    }));
    let remaining = 120000;
    let work = 1000000;
    function add(i, id, dot, start, previous, child) {
      if (--work < 0) throw new RangeError("This grammar needs too many steps. Try a shorter string.");
      const items = chart[i].items;
      const key = id + "," + dot + "," + start;
      if (items.has(key)) return;
      if (--remaining < 0) throw new RangeError("This grammar needs too much memory. Try a shorter string.");
      items.set(key, {id, dot, start, previous, child});
    }
    function advance(i, item, child) {
      add(i, item.id, item.dot + 1, item.start, item, child);
    }

    for (const id of expand.get(root)) add(0, id, 0, 0);
    for (let i = 0; i < chart.length; i++) {
      const {items, waiting, finished} = chart[i];
      if (!items.size) return null;
      // Map iteration visits items added during prediction and completion.
      for (const item of items.values()) {
        const {pop, push} = rules[item.id];
        const symbol = push[item.dot];
        if (symbol === undefined) {
          if (i === chars.length && item.start === 0 && pop === root) {
            return trace(item, rules.length - 1);
          }
          const span = pop + item.start;
          if (finished.has(span)) continue;
          finished.set(span, item);
          for (const parent of chart[item.start].waiting.get(pop) || []) {
            advance(i, parent, item);
          }
        } else if (expand.has(symbol)) {
          if (minLength[symbol] > chars.length - i) continue;
          if (!waiting.has(symbol)) {
            waiting.set(symbol, []);
            for (const id of expand.get(symbol)) add(i, id, 0, i);
          }
          waiting.get(symbol).push(item);
          // A nullable rule may have finished before its caller was added.
          const empty = finished.get(symbol + i);
          if (empty) advance(i, item, empty);
        } else if (chars[i] === symbol) {
          advance(i + 1, item, consume.get(symbol));
        }
      }
    }
    return null;
  }

  function trace(item, finish) {
    const result = [0];
    const pending = [item];
    while (pending.length) {
      if (result.length + pending.length >= 4096) {
        throw new RangeError("The accepting path is too long to show. Simplify the grammar.");
      }
      let next = pending.pop();
      if (typeof next === "number") {
        result.push(next);
      } else {
        result.push(next.id);
        // Backpointers visit children right-to-left. Popping them gives
        // the leftmost derivation performed by the PDA.
        while (next.previous) {
          pending.push(next.child);
          next = next.previous;
        }
      }
    }
    result.push(finish);
    return result;
  }

  globalThis.Grammar = Object.freeze({ compile, path });
})();
