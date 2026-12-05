(() => {
  "use strict";

  function limit(label) {
    throw new RangeError("PDA to grammar conversion exceeded " + label + ". Try fewer rules or shorter pushes.");
  }

  // Split each replacement into a pop (if any) and single pushes in
  // reverse order. Private states prevent another rule from intervening.
  // Start with a protected empty base and install the real bottom above it.
  // Leaving the final state for cleanup is optional. Cleanup only pops.
  function normalize(machine) {
    const edges = [];
    let size = machine.size;
    function state() {
      if (size >= 256) limit("256 intermediate and original states");
      return size++;
    }
    function edge(from, to, read, pop = null, push = null) {
      edges.push({from, to, read, pop, push});
    }
    const start = state(), end = state();
    const observed = machine.rules.some(r => r.pop !== null);
    const stackSymbols = new Set([machine.bottom]);
    edge(start, machine.start, null, null, observed ? machine.bottom : null);
    edge(machine.end, end, null);
    for (const r of machine.rules) {
      if (!observed || !r.push.length) {
        edge(r.from, r.to, r.read, r.pop);
        continue;
      }
      let from = r.from, read = r.read;
      if (r.pop !== null) {
        const next = state();
        edge(from, next, read, r.pop);
        from = next;
        read = null;
      }
      for (let i = r.push.length - 1; i >= 0; i--) {
        const next = i ? state() : r.to;
        edge(from, next, read, null, r.push[i]);
        stackSymbols.add(r.push[i]);
        from = next;
        read = null;
      }
    }
    if (observed) for (const symbol of stackSymbols) edge(end, end, null, symbol);
    return {size, start, end, edges};
  }

  // B(p,q) generates paths from p to q that leave the stack unchanged
  // without touching anything below the initial height. First compute
  // productive pairs by concatenation and by matching a push with a pop.
  function balanced({size, start, end, edges}, spend) {
    const index = make => Array.from({length:size}, make);
    const before = index(() => new Set());
    const after = index(() => new Set());
    const pushes = index(() => []);
    const pops = index(() => new Map());
    const moves = index(() => []);
    const pairs = [];
    const key = (p,q) => p*size+q;
    function add(p,q) {
      spend();
      if (after[p].has(q)) return;
      if (pairs.length >= 12000) limit("12,000 balanced state pairs");
      after[p].add(q);
      before[q].add(p);
      pairs.push([p,q]);
    }
    for (let p=0; p<size; p++) add(p,p);
    for (const edge of edges) {
      const {from,to,push,pop} = edge;
      if (pop !== null) {
        if (!pops[from].has(pop)) pops[from].set(pop, []);
        pops[from].get(pop).push(edge);
      } else {
        moves[from].push(edge);
        if (push !== null) pushes[to].push(edge);
        else add(from,to);
      }
    }
    for (const [p,q] of pairs) {
      for (const left of before[p]) add(left,q);
      for (const right of after[q]) add(p,right);
      for (const open of pushes[p]) {
        spend();
        for (const close of pops[q].get(open.push) || []) add(open.from,close.to);
      }
    }
    if (!after[start].has(end)) return null;

    // Only construct variables reachable from B(start,end). Decompose
    // paths at their first neutral edge or first matching push/pop. A
    // variable is a numeric pair ID. All terminals are literal strings.
    const root = key(start,end);
    const needed = new Set([root]);
    const grammar = new Map();
    let productions = 0;
    for (const id of needed) {
      const p = Math.floor(id/size), q = id%size;
      const alternatives = new Map();
      function emit(...tokens) {
        const rhs = tokens.filter(t => t !== null);
        if (rhs.length === 1 && rhs[0] === id) return;
        const signature = JSON.stringify(rhs);
        if (alternatives.has(signature)) return;
        if (++productions > 8192) limit("8,192 intermediate productions");
        alternatives.set(signature, rhs);
        for (const v of rhs) if (typeof v === "number") needed.add(v);
      }
      for (const step of moves[p]) {
        spend();
        if (step.push === null) {
          if (after[step.to].has(q)) emit(step.read,key(step.to,q));
        } else {
          for (const via of after[step.to]) {
            spend();
            for (const close of pops[via].get(step.push) || []) {
              spend();
              if (after[close.to].has(q)) {
                emit(step.read,key(step.to,via),close.read,key(close.to,q));
              }
            }
          }
        }
      }
      if (p === q) emit();
      grammar.set(id, [...alternatives.values()]);
    }
    return grammar;
  }

  const variable = token => typeof token === "number";
  const unit = rhs => rhs.length === 1 && variable(rhs[0]);
  const startOf = grammar => grammar.keys().next().value;

  // Since every variable is productive, it generates a nonempty word
  // exactly when its dependencies lead to a terminal.
  function removeEmptyCycles(grammar) {
    const nonempty = new Set();
    const parents = new Map();
    for (const [id, alternatives] of grammar) {
      for (const rhs of alternatives) for (const t of rhs) {
        if (!variable(t)) nonempty.add(id);
        else {
          if (!parents.has(t)) parents.set(t, new Set());
          parents.get(t).add(id);
        }
      }
    }
    for (const id of nonempty) for (const p of parents.get(id) || []) nonempty.add(p);
    for (const id of grammar.keys()) if (!nonempty.has(id)) grammar.set(id, [[]]);
  }

  function compact(grammar, spend) {
    let changed;
    do {
      changed = false;
      let root = startOf(grammar);
      while (grammar.get(root).length === 1 && unit(grammar.get(root)[0])) {
        spend();
        root = grammar.get(root)[0][0];
      }
      const needed = new Set([root]);
      const result = new Map();
      for (const id of needed) {
        const unique = new Map();
        for (const rhs of grammar.get(id)) {
          spend(rhs.length+1);
          const option = [];
          for (let i=0; i<rhs.length; i++) {
            const t = rhs[i];
            const defs = grammar.get(t);
            // Inline single alternatives, keeping each right side within
            // the editor's width. A productive deterministic chain is finite.
            if (defs?.length === 1 && option.length+defs[0].length+rhs.length-i-1 <= 32) {
              option.push(...defs[0]);
              changed = true;
            } else option.push(t);
          }
          if (unit(option) && option[0] === id) continue;
          unique.set(JSON.stringify(option),option);
          for (const t of option) if (variable(t)) needed.add(t);
        }
        result.set(id,[...unique.values()]);
      }
      grammar = result;
    } while (changed);
    return grammar;
  }

  // Replace unit chains and cycles with the non-unit productions they
  // reach. Traverse only the variables still needed after replacement.
  function units(grammar, spend) {
    const result = new Map(), needed = new Set([startOf(grammar)]);
    let count = 0;
    for (const id of needed) {
      const closure = new Set([id]), unique = new Map();
      for (const child of closure) for (const rhs of grammar.get(child)) {
        spend(rhs.length+1);
        if (unit(rhs)) closure.add(rhs[0]);
        else {
          unique.set(JSON.stringify(rhs),rhs);
          for (const v of rhs) if (variable(v)) needed.add(v);
        }
      }
      count += unique.size;
      if (count > 8192) limit("8,192 intermediate productions");
      result.set(id,[...unique.values()]);
    }
    return result;
  }

  function render(grammar) {
    const letters = "STUVWXYZABCDEFGHIJKLMNOPQR";
    const names = new Map();
    const reasons = [];
    let quoted = false, productions = 0;
    for (const [id,rhs] of grammar) {
      if (names.size >= 96) limit("96 displayed variables");
      productions += rhs.length;
      if (productions > 512) limit("512 displayed productions");
      names.set(id, letters[names.size] || "V"+String(names.size+1).replace(/\d/g,d=>"₀₁₂₃₄₅₆₇₈₉"[d]));
    }
    function show(rhs) {
      let spaces = false;
      const tokens = rhs.map(t => {
        if (variable(t)) return names.get(t);
        if (!/^[\p{Ll}\p{Lo}\p{N}\p{P}\p{S}]$/u.test(t) || /[|;ε⊥∅∪→"'“”‘’\\]/u.test(t)) {
          quoted = spaces = true;
          return JSON.stringify(t);
        }
        return t;
      });
      if (!tokens.length) return "ε";
      const joined = tokens.join("");
      return spaces || joined.includes("->") || names.size > 26 ? tokens.join(" ") : joined;
    }
    const text = Array.from(grammar, ([id,rhs]) => names.get(id)+" → "+rhs.map(show).join(" | ")).join("\n");
    if (quoted) reasons.push("Quoted symbols are literal terminals. The grammar editor cannot represent them.");
    if (names.size > 26) reasons.push("This grammar uses more than the 26 single-letter variables allowed by the editor.");
    if (!reasons.length) {
      try { globalThis.Grammar.compile(text); }
      catch (e) {
        if (!(e instanceof RangeError || e instanceof SyntaxError)) throw e;
        reasons.push("The grammar exceeds an editor limit. " + e.message);
      }
    }
    return reasons.length ? {text,loadable:false,reason:reasons.join(" ")} : {text,loadable:true};
  }

  function generate(machine) {
    let budget = 1000000;
    function spend(n=1) {
      if ((budget -= n) < 0) limit("1,000,000 conversion steps");
    }
    let grammar = balanced(normalize(machine),spend);
    if (!grammar) return {text:"S → S", loadable:true, empty:true};
    removeEmptyCycles(grammar);
    grammar = compact(grammar,spend);
    return render(compact(units(grammar,spend),spend));
  }

  globalThis.ManualCFG = Object.freeze({generate});
})();
