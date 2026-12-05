(() => {
  "use strict";

  // Each pair consumes k opening symbols and j closing symbols per
  // unit of its variable. Close pairs in reverse order within each sum.
  function phasesFor(blocks) {
    const counts = new Map();
    blocks.forEach(({ terms }, i) => {
      for (const { variable, coefficient } of terms) {
        const count = counts.get(variable);
        if (!count) counts.set(variable, { first: i });
        else if (count.last === undefined) {
          count.last = i;
          count.weight = coefficient;
        } else {
          throw new SyntaxError("Count “" + variable + "” occurs more than twice. This PDA converter supports pairs or single occurrences.");
        }
      }
    });

    const open = [];
    const phases = [];
    blocks.forEach(({ symbol, constant, terms }, i) => {
      const closes = [];
      while (open.length && counts.get(open[open.length - 1]).last === i) {
        closes.push(open.pop());
      }
      if (open.some(v => counts.get(v).last === i)) {
        throw new SyntaxError("These count pairs cross. Nest them as in a^nb^mc^md^n or place them in sequence as in a^nb^nc^md^m.");
      }
      if (closes.length) phases.push({ symbol, closes, width: 1 });
      if (constant) phases.push({ symbol, fixed: true, width: constant });
      // Opening the pair with the latest closing block first also handles
      // a^(n+m)b^nc^m: push m markers below the n markers.
      const starts = terms.filter(t => counts.get(t.variable).first === i);
      starts.sort((a, b) => (counts.get(b.variable).last ?? i) - (counts.get(a.variable).last ?? i));
      for (const { variable, coefficient } of starts) {
        const { weight } = counts.get(variable);
        if (weight) open.push(variable);
        phases.push({ symbol, variable, weight, width: coefficient });
      }
    });
    return phases;
  }

  function compile(expression, minOne = false) {
    const blocks = globalThis.Pattern.parse(expression);
    const phases = phasesFor(blocks);
    const bottom = "⊥";
    const end = phases.reduce((n, phase) => n + phase.width, 0);
    if (end >= 128) throw new RangeError("This PDA needs more than 128 states. Use fewer blocks or smaller coefficients.");
    const rules = [];
    const alphabet = [...new Set(blocks.map(b => b.symbol))]
      .sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
    const markers = {};
    const openings = new Map();
    // Each input symbol is one code point. Adding a subscript therefore
    // creates a distinct stack symbol even for Unicode or numeric openings.
    function newMarker(symbol, variable) {
      const ordinal = (openings.get(symbol) || 0) + 1;
      openings.set(symbol, ordinal);
      if (ordinal === 1) return symbol;
      const subscript = "ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"["aehijklmnoprstuvx".indexOf(variable)];
      return symbol + (subscript || String(ordinal).replace(/\d/g, d => "₀₁₂₃₄₅₆₇₈₉"[d]));
    }
    function rule(from, to, read, pop = null, push = []) {
      rules.push({ from, to, read, pop, push });
    }

    // Every phase runs from state q to q + width. The final move pops
    // the bottom marker so no pair can leave unmatched symbols.
    let q = 0;
    phases.forEach(({symbol, width, variable, weight, closes, fixed}, i) => {
      const next = q + width;
      const finish = next === end ? bottom : null;
      // A coefficient k uses k-1 intermediate states. A partial group
      // cannot return to the loop or advance to another phase.
      for (let s = q; s < next - 1; s++) rule(s, s + 1, symbol);
      const last = next - 1;
      if (fixed) {
        rule(last, next, symbol, finish);
      } else if (closes) {
        // In a sum of closing terms the stack determines which to pop.
        for (const v of closes) rule(q, q, symbol, markers[v]);
        rule(q, next, null, finish);
      } else {
        if (weight) markers[variable] = newMarker(symbol, variable);
        const push = weight ? Array(weight).fill(markers[variable]) : [];
        rule(last, q, symbol, null, push);
        if (!minOne) rule(q, next, null, finish);
        else if (weight && phases[i + 1].closes?.[0] === variable) {
          // Popping the first marker on exit proves this count is positive.
          rule(q, next, phases[i + 1].symbol, markers[variable]);
        } else {
          // Exit while consuming the last symbol of a complete group.
          rule(last, next, symbol, finish, push);
        }
      }
      q = next;
    });
    return { start: 0, end, size: end + 1, alphabet, rules, bottom, markers };
  }

  const maxSteps = 4096;
  const maxDepth = 2048;

  function limit(message) {
    throw new RangeError(message + " Try a shorter string or a simpler machine.");
  }

  // Materialize complete stacks only for the chosen path. A null read or
  // pop imposes no condition. The first symbol of a push becomes the top.
  function replay(machine, chars, path, accepted, reason) {
    let state = machine.start;
    let position = 0;
    let stack = [machine.bottom];
    const trace = [{ state, position, stack, rule: null }];
    if (path.length > maxSteps) limit("The trace exceeds 4,096 steps.");
    let cells = 1;
    for (const index of path) {
      const { from, to, read, pop, push } = machine.rules[index];
      if (state !== from || (read !== null && read !== chars[position]) ||
          (pop !== null && pop !== stack[0])) throw new Error("Invalid PDA trace.");
      if (read !== null) position++;
      stack = push.concat(pop === null ? stack : stack.slice(1));
      cells += stack.length;
      if (stack.length > maxDepth || cells > 1500000) limit("The stack trace is too large to display.");
      state = to;
      trace.push({ state, position, stack, rule: index });
    }
    if (accepted && (state !== machine.end || position !== chars.length)) {
      throw new Error("Incomplete PDA trace.");
    }
    return { accepted, reason, trace };
  }

  function run(machine, word) {
    const chars = [...word];
    if (chars.length > 512) throw new RangeError("Test strings can contain up to 512 symbols.");
    const success = "The PDA consumed the entire string and reached the accepting state.";
    // A grammar parser can find finite paths even for nullable left recursion.
    // If it proves rejection, the search below only illustrates one attempt.
    let rejected = false;
    if (machine.grammar && globalThis.Grammar?.path) {
      const path = globalThis.Grammar.path(machine, chars);
      if (path !== null) return replay(machine, chars, path, true, success);
      rejected = true;
    }
    const byState = Array.from({ length: machine.size }, () => []);
    machine.rules.forEach((rule, i) => byState[rule.from].push(i));

    // Interned linked stacks share suffixes. Equality of stack IDs therefore
    // means equality of the entire stack, not just its top.
    const empty = { id: 0, depth: 0, required: 0 };
    const stacks = new Map();
    function put(top, tail) {
      const key = tail.id + ":" + top;
      if (!stacks.has(key)) {
        stacks.set(key, {
          id: stacks.size + 1, top, tail, depth: tail.depth + 1,
          required: tail.required + (machine.minLength?.[top] ?? 0)
        });
      }
      return stacks.get(key);
    }
    const queue = [];
    const seen = new Set();
    const maxConfigs = rejected ? 2048 : 50000;
    let truncated = false;
    function add(state, position, stack, prev, rule) {
      const key = state + ":" + position + ":" + stack.id;
      if (seen.has(key)) return;
      if (queue.length >= maxConfigs) {
        truncated = true;
        return;
      }
      seen.add(key);
      queue.push({ state, position, stack, prev, rule });
    }
    function result(node, accepted, reason) {
      const path = [];
      for (; node.prev; node = node.prev) path.push(node.rule);
      return replay(machine, chars, path.reverse(), accepted, reason);
    }
    add(machine.start, 0, put(machine.bottom, empty), null, null);
    let best = queue[0];
    let bestBlocked = false;
    for (const node of queue) {
      const { state, position, stack } = node;
      if (state === machine.end && position === chars.length) {
        return result(node, true, success);
      }
      let blocked = true;
      for (const i of byState[state]) {
        const { to, read, pop, push } = machine.rules[i];
        if (read !== null && read !== chars[position]) continue;
        if (pop !== null && pop !== stack.top) continue;
        blocked = false;
        const nextPos = read === null ? position : position + 1;
        let next = pop === null ? stack : stack.tail;
        // A counted pair requires one more input symbol per marker.
        // Keep small unsuccessful paths for the trace, but skip excessive
        // pushes that cannot possibly finish in a 512-symbol test string.
        if (machine.markers && next.depth + push.length > 513) continue;
        if (next.depth + push.length > (rejected ? 512 : maxDepth) ||
            stacks.size + push.length > 100000) {
          truncated = true;
          continue;
        }
        for (let j = push.length - 1; j >= 0; j--) next = put(push[j], next);
        if (machine.grammar && !rejected && next.required > chars.length - nextPos) continue;
        add(to, nextPos, next, node, i);
      }
      if (position > best.position || (position === best.position && blocked && !bestBlocked)) {
        best = node;
        bestBlocked = blocked;
      }
    }
    if (truncated && !rejected) limit("The search limit was reached. Acceptance is undetermined.");
    const { position, state } = best;
    let reason = "No path accepts the entire string. ";
    const outside = chars.findIndex(ch => !machine.alphabet.includes(ch));
    if (outside >= 0) {
      reason += "“" + chars[outside] + "” at position " + (outside + 1) + " is outside the alphabet.";
    } else if (position === chars.length && bestBlocked && best.stack.depth > 1) {
      reason += "This path ran out of input with “" + best.stack.top + "” still on top of the stack.";
    } else if (position === chars.length) {
      reason += "This path consumed the input but did not reach the accepting state.";
    } else if (state === machine.end) {
      reason += "This path reached the accepting state with unread input.";
    } else if (bestBlocked) {
      reason += "No rule applies before “" + chars[position] + "” at position " + (position + 1) + ".";
    } else {
      reason += "This attempt consumed " + position + " of " + chars.length + " symbols.";
    }
    return result(best, false, reason);
  }

  globalThis.PDA = { compile, run, phasesFor };
})();
