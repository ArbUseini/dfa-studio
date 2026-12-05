(() => {
  "use strict";

  // A repeated count requires a stack marker. Its second occurrence must
  // close the most recently opened pair of blocks.
  function parse(expression) {
    if ([...expression].length > 256) {
      throw new RangeError("Shorten the pattern to 256 characters or fewer.");
    }
    let source = expression.replace(/\s/gu, "").replace(/[ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ]/gu, c => "^" + c.normalize("NFKC"));
    while (source.startsWith("(") && source.endsWith(")")) source = source.slice(1, -1);
    if (!source) throw new SyntaxError("Enter a pattern such as a^nb^n.");
    const blocks = [];
    const counts = new Map();
    const token = /([\p{L}\p{Nd}])(?:\^(?:\{([a-z])\}|([a-z])))?/uy;
    while (token.lastIndex < source.length) {
      const at = source.slice(token.lastIndex);
      if (at.startsWith("^")) {
        throw new SyntaxError("Use a single lowercase count after a symbol, as in a^n or a^{n}.");
      }
      if (/^[()]/u.test(at)) {
        throw new SyntaxError("Parentheses may enclose the entire pattern. Each exponent must follow a single symbol.");
      }
      if (/^[⁰¹²³⁴⁵⁶⁷⁸⁹]/u.test(at)) {
        throw new SyntaxError("For a fixed number of repetitions, write out the symbols, as in aa for a².");
      }
      if (/^\p{Lm}/u.test(at)) {
        throw new SyntaxError("Write exponents with ^, as in a^nb^n.");
      }
      const match = token.exec(source);
      if (!match || match[1] === "ε") {
        throw new SyntaxError("“" + [...at][0] + "” is unsupported here. Use letters or digits with optional counts.");
      }
      const variable = match[2] || match[3];
      blocks.push({ symbol: match[1], variable });
      if (variable) counts.set(variable, (counts.get(variable) || 0) + 1);
      if (blocks.length > 64) throw new RangeError("Use no more than 64 fixed or counted symbols.");
    }
    const open = [];
    for (const { variable } of blocks) {
      if (!variable || counts.get(variable) === 1) continue;
      if (counts.get(variable) > 2) {
        throw new SyntaxError("Count “" + variable + "” occurs more than twice. This converter supports pairs or single occurrences.");
      }
      if (!open.includes(variable)) open.push(variable);
      else if (open.pop() !== variable) {
        throw new SyntaxError("These count pairs cross. Nest them as in a^nb^mc^md^n or place them in sequence as in a^nb^nc^md^m.");
      }
    }
    return { blocks, counts };
  }

  function compile(expression, minOne = false) {
    const { blocks, counts } = parse(expression);
    const bottom = "⊥";
    const end = blocks.length;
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

    // State i processes block i. Each pair has its own stack marker, so
    // surplus pushes can never be popped by another pair. The final move
    // requires the bottom marker and thus enforces every equality.
    blocks.forEach(({ symbol, variable }, i) => {
      const finish = i + 1 === end ? bottom : null;
      if (!variable) {
        rule(i, i + 1, symbol, finish);
      } else if (counts.get(variable) === 1) {
        rule(i, i, symbol);
        rule(i, i + 1, minOne ? symbol : null, finish);
      } else {
        if (markers[variable] !== undefined) {
          rule(i, i, symbol, markers[variable]);
          rule(i, i + 1, null, finish);
        } else {
          const marker = newMarker(symbol, variable);
          markers[variable] = marker;
          rule(i, i, symbol, null, [marker]);
          if (!minOne) rule(i, i + 1, null);
          else if (blocks[i + 1].variable === variable) {
            // Consuming the first closing symbol guarantees a positive count.
            rule(i, i + 1, blocks[i + 1].symbol, marker);
          } else {
            // Consume at least one opening symbol before entering inner blocks.
            rule(i, i + 1, symbol, null, [marker]);
          }
        }
      }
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

  globalThis.PDA = { compile, run };
})();
