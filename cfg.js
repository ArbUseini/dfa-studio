(() => {
  "use strict";

  // Nest the opening and closing blocks of each pair. A node with no
  // closing symbols is an independent count. Strings are fixed terminals.
  function tree(phases) {
    const root = { body: [] };
    const stack = [root];
    for (const { symbol, closes, fixed, width, weight } of phases) {
      const parent = stack[stack.length - 1];
      if (closes) {
        for (let i = 0; i < closes.length; i++) {
          const node = stack.pop();
          node.right = Array(node.weight).fill(symbol);
        }
      } else if (fixed) {
        parent.body.push(...Array(width).fill(symbol));
      } else {
        const node = { left: Array(width).fill(symbol), body: [], right: [], weight };
        parent.body.push(node);
        if (weight) stack.push(node);
      }
    }
    return root.body;
  }

  // An adjacent fixed offset commutes with repetitions of the same
  // symbol. Move it to the base case, e.g. a^n b^(n+1) gives aSb | b.
  function simplify(body) {
    const result = [];
    for (let i = 0; i < body.length; i++) {
      const node = body[i];
      if (typeof node !== "string") {
        while (result[result.length - 1] === node.left[0]) node.body.unshift(result.pop());
        if (node.right.length) {
          while (body[i + 1] === node.right[0]) node.body.push(body[++i]);
        } else {
          // Independent repetitions can lead into the rest of a sequence.
          node.body.push(...body.slice(i + 1));
          i = body.length;
        }
        node.body = simplify(node.body);
      }
      result.push(node);
    }
    return result;
  }

  function generate(expression, minOne = false) {
    const phases = globalThis.PDA.phasesFor(globalThis.Pattern.parse(expression));
    const root = simplify(tree(phases));
    const names = "STUVWXYZABCDEFGHIJKLMNOPQR";
    const rules = [];
    const repetitions = new Map();
    function newRule() {
      const id = rules.length;
      const name = names[id] || "V" + String(id + 1).replace(/\d/g, d => "₀₁₂₃₄₅₆₇₈₉"[d]);
      const rule = { name, alternatives: [] };
      rules.push(rule);
      return rule;
    }
    function sequence(body) {
      return body.map(node => typeof node === "string" ? node : repeat(node));
    }
    function repeat(node) {
      // Identical sublanguages can share a variable. Separate occurrences
      // expand independently, as required for separate count variables.
      const key = JSON.stringify(node);
      if (repetitions.has(key)) return repetitions.get(key);
      const {left, right, body} = node;
      const rule = newRule();
      repetitions.set(key, rule);
      const base = sequence(body);
      rule.alternatives = [
        [...left, rule, ...right],
        minOne ? [...left, ...base, ...right] : base
      ];
      return rule;
    }
    if (root.length === 1 && typeof root[0] !== "string") repeat(root[0]);
    else {
      const start = newRule();
      start.alternatives.push(sequence(root));
    }

    // Keep long alternatives readable by factoring out their tails.
    // Array iteration includes the newly appended rules.
    for (const rule of rules) {
      for (const option of rule.alternatives) {
        if (option.length > 32) {
          const tail = newRule();
          tail.alternatives.push(option.splice(31));
          option.push(tail);
        }
      }
    }

    let quoted = false;
    function render(option) {
      const tokens = option.map(token => {
        if (typeof token !== "string") return token.name;
        if (/[\p{Lu}\p{Lt}]/u.test(token)) {
          quoted = true;
          return '"' + token + '"';
        }
        return token;
      });
      return tokens.join(tokens.some(t => t.startsWith('"')) ? " " : "") || "ε";
    }
    const text = rules.map(r => r.name + " → " + r.alternatives.map(render).join(" | ")).join("\n");
    const reasons = [];
    if (quoted) reasons.push("Quoted uppercase letters are terminals. The grammar editor reserves uppercase letters for variables.");
    if (rules.length > names.length) reasons.push("This grammar uses more than the 26 single-letter variables allowed by the editor.");
    if (!reasons.length) {
      try {
        globalThis.Grammar.compile(text);
      } catch (e) {
        if (!(e instanceof RangeError || e instanceof SyntaxError)) throw e;
        reasons.push("The grammar exceeds an editor limit. " + e.message);
      }
    }
    return reasons.length ? {text, loadable: false, reason: reasons.join(" ")} : {text, loadable: true};
  }

  globalThis.CFG = Object.freeze({ generate });
})();
