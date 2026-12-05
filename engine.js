(() => {
  "use strict";

  const maxLength = 256;
  const maxStates = 512;
  const maxTransitions = 16384;
  const unions = new Set(["+", "∪", "|"]);

  function syntax(position, message) {
    const error = new SyntaxError(message + " (position " + position + ")");
    error.position = position;
    throw error;
  }

  function tokenize(chars) {
    // Count characters by Unicode code point, as in the string tester.
    if (chars.length > maxLength) {
      throw new RangeError("Shorten the expression to " + maxLength + " characters or fewer.");
    }
    const tokens = [];
    for (let i = 0; i < chars.length; i++) {
      const position = i + 1;
      const ch = chars[i];
      if (/\s/u.test(ch)) continue;
      if (ch === "\\") {
        if (++i === chars.length) syntax(position, "Add a literal symbol after the backslash.");
        tokens.push({ type: "literal", value: chars[i], position, escaped: true });
      } else if (unions.has(ch) || "()·*ε∅".includes(ch)) {
        tokens.push({ type: ch, position });
      } else if (/[\p{L}\p{N}]/u.test(ch)) {
        tokens.push({ type: "literal", value: ch, position });
      } else {
        syntax(position, "“" + ch + "” is unsupported. Use \\" + ch + " to match it literally.");
      }
    }
    tokens.push({ type: "end", position: chars.length + 1 });
    return tokens;
  }

  // Thompson construction. Each fragment has one entry and one exit.
  // A state has epsilon edges and at most one symbol edge.
  function parse(expression, extraSymbols) {
    if ([...extraSymbols].length > 64) {
      throw new RangeError("Shorten the extra alphabet symbols to 64 characters or fewer.");
    }
    const chars = [...expression];
    const tokens = tokenize(chars);
    const states = [];
    const fragments = [];
    const symbols = new Set(extraSymbols.replace(/\s/gu, ""));
    let i = 0;
    const peek = () => tokens[i].type;
    const startsAtom = () => ["(", "literal", "ε", "∅"].includes(peek());

    function text(first) {
      const last = tokens[i - 1];
      return chars.slice(tokens[first].position - 1, last.position + (last.escaped ? 1 : 0)).join("");
    }

    // Each step records only the states and edges it adds. Child indices
    // refer to earlier steps, so a fragment can be reconstructed by itself.
    function build(kind, first, children = []) {
      const [a, b] = children.map(id => fragments[id]);
      const newStates = [];
      const edges = [];
      function state() {
        const id = states.length;
        states.push({ epsilon: [] });
        newStates.push(id);
        return id;
      }
      function edge(from, to, symbol = null) {
        edges.push({ from, to, symbol });
        if (symbol === null) {
          states[from].epsilon.push(to);
        } else {
          symbols.add(symbol);
          states[from].symbol = symbol;
          states[from].target = to;
        }
      }
      const start = kind === "concat" ? a.start : state();
      const end = kind === "concat" ? b.end : state();
      switch (kind) {
        case "literal":
          edge(start, end, tokens[first].value);
          break;
        case "ε":
          edge(start, end);
          break;
        case "∅":
          break;
        case "star":
          edge(start, a.start);
          edge(start, end);
          edge(a.end, a.start);
          edge(a.end, end);
          break;
        case "concat":
          edge(a.end, b.start);
          break;
        case "union":
          edge(start, a.start);
          edge(start, b.start);
          edge(a.end, end);
          edge(b.end, end);
          break;
      }
      fragments.push({ kind, text: text(first), start, end, children, states: newStates, edges });
      return fragments.length - 1;
    }

    function atom() {
      const first = i;
      if (!startsAtom()) syntax(tokens[i].position, "Add an expression before " + peek() + ".");
      const token = tokens[i++];
      if (token.type === "(") {
        if (peek() === ")") syntax(token.position, "Empty group. Use ε for the empty string.");
        if (peek() === "end") syntax(token.position, "Add an expression and close this group with ).");
        const group = union();
        if (peek() !== ")") syntax(token.position, "Add ) to close this group.");
        i++;
        fragments[group].text = text(first);
        return group;
      }
      return build(token.type, first);
    }

    function repeat() {
      const first = i;
      let part = atom();
      while (peek() === "*") {
        i++;
        part = build("star", first, [part]);
      }
      return part;
    }

    function consumeOperator() {
      const op = tokens[i++];
      if (!startsAtom()) {
        syntax(op.position, "Add an expression after " + op.type + ".");
      }
    }

    function concat() {
      const first = i;
      let left = repeat();
      while (peek() === "·" || startsAtom()) {
        if (peek() === "·") consumeOperator();
        left = build("concat", first, [left, repeat()]);
      }
      return left;
    }

    function union() {
      const first = i;
      let left = concat();
      while (unions.has(peek())) {
        consumeOperator();
        left = build("union", first, [left, concat()]);
      }
      return left;
    }

    if (peek() === "end") syntax(1, "Enter an expression. Use ε for the empty string.");
    if (peek() === ")") syntax(tokens[i].position, "This ) has no matching (.");
    const { start, end } = fragments[union()];
    if (peek() !== "end") syntax(tokens[i].position, "This ) has no matching (.");
    const alphabet = [...symbols].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
    return { nfa: { states, alphabet, start, end }, fragments };
  }

  function determinize({ states, alphabet, start, end }) {
    const ids = new Map();
    const subsets = [];
    const accepting = [];
    const transitions = [];

    // Intern the epsilon closure of every destination, including the empty
    // subset, which acts as the sink when a transition has no destination.
    function intern(destinations) {
      const closure = new Set(destinations);
      for (const id of closure) {
        for (const next of states[id].epsilon) closure.add(next);
      }
      const subset = [...closure].sort((a, b) => a - b);
      const key = subset.join(",");
      if (ids.has(key)) return ids.get(key);
      const id = subsets.length;
      if (id >= maxStates) {
        throw new RangeError("More than 512 states are needed before minimization. Simplify the expression.");
      }
      if ((id + 1) * alphabet.length > maxTransitions) {
        throw new RangeError("More than 16,384 transitions are needed before minimization. Try fewer distinct symbols.");
      }
      ids.set(key, id);
      subsets.push(subset);
      accepting.push(closure.has(end));
      return id;
    }

    intern([start]);
    for (const subset of subsets) {
      const moves = new Map();
      for (const id of subset) {
        const { symbol, target } = states[id];
        if (symbol === undefined) continue;
        if (!moves.has(symbol)) moves.set(symbol, []);
        moves.get(symbol).push(target);
      }
      transitions.push(alphabet.map(symbol => intern(moves.get(symbol))));
    }
    return { dfa: { alphabet, transitions, accepting }, subsets };
  }

  // Split groups until every state in a group agrees on the next group for
  // each symbol. Starting from accepting/nonaccepting yields the minimal DFA.
  function minimizeDFA({ alphabet, transitions, accepting }, partitions) {
    // Number groups by first occurrence, even if the initial state accepts.
    let groups = accepting.map(value => Number(value !== accepting[0]));
    for (;;) {
      if (partitions) {
        const blocks = [];
        groups.forEach((group, id) => {
          if (!blocks[group]) blocks[group] = [];
          blocks[group].push(id);
        });
        partitions.push(blocks);
      }
      const signatures = new Map();
      const refined = transitions.map((row, id) => {
        const key = [groups[id], ...row.map(next => groups[next])].join(",");
        if (!signatures.has(key)) signatures.set(key, signatures.size);
        return signatures.get(key);
      });
      if (refined.every((group, id) => group === groups[id])) break;
      groups = refined;
    }

    // Groups are numbered by first occurrence in the breadth-first input.
    const rows = [];
    const finals = [];
    for (let id = 0; id < groups.length; id++) {
      if (groups[id] < rows.length) continue;
      rows.push(transitions[id].map(next => groups[next]));
      finals.push(accepting[id]);
    }
    return { alphabet, transitions: rows, accepting: finals };
  }

  function compile(expression, minimize = true, extraSymbols = "") {
    const { nfa } = parse(expression, extraSymbols);
    const { dfa } = determinize(nfa);
    return minimize ? minimizeDFA(dfa) : dfa;
  }

  function explain(expression, extraSymbols = "") {
    const { nfa, fragments } = parse(expression, extraSymbols);
    const { dfa, subsets } = determinize(nfa);
    const partitions = [];
    const minimal = minimizeDFA(dfa, partitions);
    const groups = partitions[partitions.length - 1];
    return { nfa, dfa, minimal, fragments, subsets, groups, partitions };
  }

  globalThis.DFA = { compile, explain };
})();
