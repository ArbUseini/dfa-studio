(() => {
  "use strict";

  const ordered = symbols => [...new Set(symbols)].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
  const variable = symbol => /^[A-Z]$/.test(symbol);

  function regexLanguage(source) {
    const { alphabet, transitions, accepting } = DFA.compile(source);
    const columns = new Map(alphabet.map((symbol, i) => [symbol, i]));
    // State -1 denotes the empty set if a symbol lies outside this alphabet.
    const finite = {
      start: 0,
      step: (id, symbol) => transitions[id]?.[columns.get(symbol)] ?? -1,
      final: id => accepting[id] === true,
      members: id => id < 0 ? [] : [id]
    };
    return { alphabet, finite };
  }

  // Intern epsilon-closed state sets on demand. In particular a missing
  // transition goes to the empty set, which is a rejecting sink.
  function finiteLanguage({ size, start, accepting, edges, alphabet = [] }) {
    if (!Number.isInteger(size) || size < 1 || size > 4096) throw new RangeError("Use 1 to 4,096 states.");
    if (edges.length > 20000) throw new RangeError("Use at most 20,000 edges.");
    function state(id) {
      if (!Number.isInteger(id) || id < 0 || id >= size) throw new SyntaxError("Unknown state in the automaton.");
    }
    state(start);
    if (accepting.length !== size || Array.from(accepting).some(x => typeof x !== "boolean")) {
      throw new SyntaxError("Specify which states are accepting.");
    }
    const outgoing = Array.from({ length: size }, () => new Map());
    const symbols = new Set(alphabet);
    for (const { from, to, symbol } of edges) {
      state(from);
      state(to);
      if (symbol !== null) symbols.add(symbol);
      if (!outgoing[from].has(symbol)) outgoing[from].set(symbol, []);
      outgoing[from].get(symbol).push(to);
    }
    for (const symbol of symbols) {
      if (typeof symbol !== "string" || [...symbol].length !== 1) {
        throw new SyntaxError("Each edge must read one symbol or use an epsilon move.");
      }
    }

    const subsets = [];
    const ids = new Map();
    let work = 0;
    function intern(set) {
      for (const id of set) {
        const epsilon = outgoing[id].get(null) ?? [];
        for (const next of epsilon) set.add(next);
        work += epsilon.length + 1;
      }
      if (work > 2000000) throw new RangeError("The state-set search reached its work limit.");
      const members = [...set].sort((a, b) => a - b);
      const key = members.join(",");
      if (ids.has(key)) return ids.get(key);
      const id = subsets.length;
      ids.set(key, id);
      subsets.push({ members, final: members.some(q => accepting[q]), moves: new Map() });
      return id;
    }
    function step(id, symbol) {
      const { members, moves } = subsets[id];
      if (!moves.has(symbol)) {
        const dest = new Set();
        for (const q of members) {
          const next = outgoing[q].get(symbol) ?? [];
          work += next.length + 1;
          for (const to of next) dest.add(to);
        }
        moves.set(symbol, intern(dest));
      }
      return moves.get(symbol);
    }
    return {
      alphabet: ordered(symbols),
      finite: { start: intern(new Set([start])), step, final: id => subsets[id].final, members: id => subsets[id].members }
    };
  }

  // Right-linear A -> w B becomes A --w--> B. For left-linear
  // A -> B w the path is B --w--> A and the root is the final state.
  // The terminals of w stay in their original order in both cases.
  function regularGrammar(productions, root, alphabet) {
    let right = true;
    let left = true;
    for (const { push } of productions) {
      push.forEach((symbol, i) => {
        if (!variable(symbol)) return;
        if (i !== push.length - 1) right = false;
        if (i !== 0) left = false;
      });
    }
    if (!right && !left) return null;
    const ids = new Map();
    let size = 0;
    function id(v) {
      if (!ids.has(v)) ids.set(v, size++);
      return ids.get(v);
    }
    const start = right ? id(root) : id(null);
    const end = right ? id(null) : id(root);
    const edges = [];
    for (const { pop, push } of productions) {
      const link = push.find(variable) ?? null;
      const word = push.filter(c => !variable(c));
      let from = right ? id(pop) : id(link);
      const to = right ? id(link) : id(pop);
      if (!word.length) edges.push({ from, to, symbol: null });
      word.forEach((symbol, i) => {
        const next = i === word.length - 1 ? to : size++;
        edges.push({ from, to: next, symbol });
        from = next;
      });
    }
    const accepting = Array.from({ length: size }, (_, i) => i === end);
    return finiteLanguage({ size, start, edges, accepting, alphabet }).finite;
  }

  function grammarLanguage(source, reference = false) {
    const machine = Grammar.compile(source);
    const { rules, alphabet, minLength } = machine;
    const root = rules[0].push[0];
    const productions = rules.filter(r => r.from === 1 && r.to === 1 && r.read === null);
    const vars = [...new Set(productions.map(r => r.pop))];
    const productive = v => minLength[v] !== Infinity;
    function reachable(rules) {
      const seen = new Set([root]);
      for (const v of seen) {
        for (const r of rules) {
          if (r.pop === v) r.push.filter(variable).forEach(x => seen.add(x));
        }
      }
      return seen;
    }
    const found = reachable(productions);
    const warnings = [];
    const lead = reference ? "In the reference grammar, " : "";
    for (const v of vars) {
      if (!found.has(v)) warnings.push(lead + v + " is unreachable from " + root + ".");
      if (!productive(v)) warnings.push(lead + v + " cannot derive a terminal string.");
    }
    // Useless rules may be nonlinear even if every successful derivation
    // is regular. Remove only rules that cannot participate in a derivation.
    const possible = productions.filter(r => r.push.every(productive));
    const usable = reachable(possible);
    const finite = regularGrammar(possible.filter(r => usable.has(r.pop)), root, alphabet);
    const signature = JSON.stringify([root, productions.map(r => r.pop + r.push.join("")).sort()]);
    return {
      alphabet, warnings, finite, signature, root, variables: vars.length, productions: productions.length,
      accepts: word => Grammar.path(machine, word) !== null
    };
  }

  function machineLanguage(machine, type) {
    if (type !== "tm" && type !== "pda") throw new TypeError("Choose a PDA or a Turing machine.");
    const alphabet = machine.alphabet;
    const symbols = new Set(alphabet);
    function accepts(word) {
      if ([...word].some(c => !symbols.has(c))) return false;
      if (type === "pda") return PDA.run(machine, word).accepted;
      const result = TM.run(machine, word);
      if (result.status === "limit") throw new RangeError(result.reason);
      return result.status === "accepted";
    }
    return { alphabet, accepts };
  }

  function target(source, kind, minOne) {
    if (kind === "regex") return regexLanguage(source);
    if (kind === "grammar") return grammarLanguage(source, true);
    if (kind !== "pattern") throw new TypeError("Choose a regex, a counted pattern or a grammar.");
    try {
      return machineLanguage(TM.counted(source, minOne), "tm");
    } catch (tmError) {
      if (!(tmError instanceof SyntaxError || tmError instanceof RangeError)) throw tmError;
      try {
        return machineLanguage(PDA.compile(source, minOne), "pda");
      } catch (pdaError) {
        if (tmError.message === pdaError.message) throw tmError;
        throw new SyntaxError("Neither counted machine accepts this pattern. " + tmError.message + " " + pdaError.message);
      }
    }
  }

  function difference(word, actual, expected, path = null) {
    const message = actual
      ? "Your solution accepts this string. The reference rejects it."
      : "Your solution rejects this string. The reference accepts it.";
    return { status: "different", word, actual, expected, path, message };
  }

  // Breadth-first traversal over the union alphabet yields a shortest
  // distinguishing word. Every possible future depends only on the pair.
  function product(a, b, stats, checkTime) {
    const queue = [];
    const seen = new Set();
    function add(x, y, prev, symbol) {
      const key = x + "," + y;
      if (seen.has(key)) return;
      if (seen.size >= 30000) throw new RangeError("The search reached 30,000 state pairs.");
      seen.add(key);
      queue.push({ x, y, prev, symbol, depth: prev ? prev.depth + 1 : 0 });
    }
    add(a.start, b.start, null, null);
    let work = 0;
    for (const node of queue) {
      checkTime();
      stats.completedLength = node.depth - 1;
      stats.tested++;
      const actual = a.final(node.x);
      const expected = b.final(node.y);
      if (actual !== expected) {
        const history = [];
        for (let n = node; n; n = n.prev) history.push(n);
        history.reverse();
        const word = history.map(n => n.symbol ?? "").join("");
        const path = history.length > 1024 ? null :
          history.map(n => ({ actual: a.members(n.x), expected: b.members(n.y) }));
        return difference(word, actual, expected, path);
      }
      for (const symbol of stats.alphabet) {
        if (++work > 500000) throw new RangeError("The search reached 500,000 transitions.");
        add(a.step(node.x, symbol), b.step(node.y, symbol), node, symbol);
      }
    }
    stats.completedLength++;
    return { status: "equivalent", message: "Both languages agree on every string. All reachable state pairs were checked." };
  }

  function contains(language, word) {
    if (!language.finite) return language.accepts(word);
    let id = language.finite.start;
    for (const symbol of word) id = language.finite.step(id, symbol);
    return language.finite.final(id);
  }

  // Enumerate strings length first, then by Unicode code point. Never
  // advance completedLength before the entire layer has been decided.
  function bounded(a, b, stats, maxLength, checkTime) {
    if (!Number.isInteger(maxLength) || maxLength < 0 || maxLength > 64) {
      throw new TypeError("Choose a search length from 0 to 64.");
    }
    const { alphabet } = stats;
    function visit(word, remaining) {
      if (remaining > 0) {
        for (const symbol of alphabet) {
          const result = visit(word + symbol, remaining - 1);
          if (result) return result;
        }
        return;
      }
      checkTime();
      if (stats.tested >= 40000) throw new RangeError("The search reached 40,000 test strings.");
      const actual = contains(a, word);
      const expected = contains(b, word);
      stats.tested++;
      if (actual !== expected) return difference(word, actual, expected);
    }
    for (let length = 0; length <= maxLength; length++) {
      const result = visit("", length);
      if (result) return result;
      stats.completedLength = length;
    }
    return {
      status: "bounded",
      message: "Both languages agree through length " + maxLength + ". Equivalence for longer strings is unproven."
    };
  }

  function compare(a, b, maxLength) {
    const identity = a.signature !== undefined && a.signature === b.signature;
    const exact = identity || !!(a.finite && b.finite);
    const stats = {
      word: null, actual: null, expected: null, path: null,
      exact, method: identity ? "identity" : exact ? "product" : "bounded",
      tested: 0, completedLength: -1,
      alphabet: ordered([...a.alphabet, ...b.alphabet]), warnings: [...(a.warnings ?? []), ...(b.warnings ?? [])]
    };
    if (identity) {
      const message = b.generated
        ? "The start variable and productions match the grammar generated from the pattern."
        : "Both grammars have the same start variable and productions.";
      return { ...stats, status: "equivalent", message };
    }
    const deadline = Date.now() + 4000;
    function checkTime() {
      if (Date.now() > deadline) throw new RangeError("The search reached its four-second time limit.");
    }
    try {
      const result = stats.exact
        ? product(a.finite, b.finite, stats, checkTime)
        : bounded(a, b, stats, maxLength, checkTime);
      return { ...stats, ...result };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { ...stats, status: "limit", message: error.message + " Equivalence is undetermined." };
    }
  }

  function finite(machine, regex) {
    return compare(finiteLanguage(machine), regexLanguage(regex));
  }
  function referenceFor(candidate, reference, kind, minOne) {
    if (kind === "pattern" && globalThis.CFG?.generate) {
      // Some patterns (for example three equal blocks) have no generated
      // CFG. They can still be compared with a counted Turing machine.
      let generated;
      try {
        generated = CFG.generate(reference, minOne);
      } catch (error) {
        if (!(error instanceof SyntaxError || error instanceof RangeError)) throw error;
      }
      if (generated?.loadable) {
        const other = grammarLanguage(generated.text, true);
        if (other.signature === candidate.signature || (other.finite && candidate.finite))
          return { ...other, generated: true };
      }
    }
    return target(reference, kind, minOne);
  }
  function grammar(source, reference, kind = "regex", minOne = false, maxLength = 6) {
    const candidate = grammarLanguage(source);
    return compare(candidate, referenceFor(candidate, reference, kind, minOne), maxLength);
  }
  function machine(model, type, reference, kind = "regex", minOne = false, maxLength = 6) {
    if (type === "pda" && globalThis.ManualCFG) {
      let generated;
      try { generated = ManualCFG.generate(model); }
      catch (err) { if (!(err instanceof RangeError)) throw err; }
      if (generated?.loadable) {
        const candidate = grammarLanguage(generated.text);
        const other = referenceFor(candidate, reference, kind, minOne);
        if (candidate.signature === other.signature || (candidate.finite && other.finite)) {
          const result = compare(candidate, other, maxLength);
          result.message = "Your PDA was converted to a grammar. " + result.message;
          return result;
        }
        return compare(machineLanguage(model, type), other, maxLength);
      }
    }
    return compare(machineLanguage(model, type), target(reference, kind, minOne), maxLength);
  }

  function validate(source) {
    const { variables, productions, root, alphabet, warnings, finite } = grammarLanguage(source);
    return {
      status: "valid", variables, productions, root, alphabet, warnings, regular: !!finite,
      message: "The grammar syntax is valid. No reference language was checked."
    };
  }

  globalThis.Checker = { finite, grammar, machine, validate };
})();
