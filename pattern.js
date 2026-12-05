"use strict";

// Common syntax for both machine builders. A block has one input symbol
// and a length given by an affine expression in nonnegative integers.
globalThis.Pattern=(()=>{
  const superscripts=/[ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/gu;
  const simple=/^(?:[0-9]+[*·×]?)?[a-z]/u;
  function power(source) {
    let constant=0;
    const terms=new Map();
    for(const part of source.split("+")) {
      if(/^[0-9]+$/.test(part)) {
        constant+=Number(part);
        if(constant>12)throw new RangeError("An exponent can add a constant up to 12.");
        continue;
      }
      const m=/^(?:([0-9]+)[*·×]?)?([a-z])$/u.exec(part);
      if(!m)throw new SyntaxError("Use sums of lowercase variables, positive multiples and constants, as in (2n+m+1).");
      const [,digits,v]=m, factor=Number(digits??1);
      if(factor===0)throw new SyntaxError("Leave out a term with a zero multiplier.");
      const value=(terms.get(v)||0)+factor;
      if(value>12)throw new RangeError("Use a multiplier from 1 to 12 for each variable in a block.");
      terms.set(v,value);
    }
    if(!terms.size)throw new SyntaxError("For a fixed number of repetitions, write out the symbols, as in aa.");
    return {constant,terms:Array.from(terms,([variable,coefficient])=>({variable,coefficient}))};
  }

  function parse(expression) {
    if([...expression].length>256)throw new RangeError("Use at most 256 characters in a pattern.");
    let source=expression.replace(/\s/gu,"").replace(superscripts,p=>"^("+p.normalize("NFKC")+")");
    while(source.startsWith("(")&&source.endsWith(")"))source=source.slice(1,-1);
    if(!source)throw new SyntaxError("Enter a pattern such as a^nb^(2n).");
    const blocks=[];
    for(let i=0;i<source.length;) {
      const symbol=String.fromCodePoint(source.codePointAt(i));
      if(symbol==="+")throw new SyntaxError("Enclose the whole sum in parentheses or braces, as in c^(n+m).");
      if(!/^[\p{L}\p{Nd}]$/u.test(symbol)||/^\p{Lm}$/u.test(symbol)||symbol==="ε") {
        throw new SyntaxError("Expected a single letter or digit before each exponent. Found “"+symbol+"”.");
      }
      i+=symbol.length;
      let exponent={terms:[],constant:1};
      if(source[i]==="^") {
        i++;
        const closing=source[i]==="("?")":source[i]==="{"?"}":null;
        if(closing) {
          const end=source.indexOf(closing,++i);
          if(end<0)throw new SyntaxError("Close the exponent of "+symbol+" with "+closing+".");
          exponent=power(source.slice(i,end));
          i=end+1;
        } else {
          const term=source.slice(i).match(simple)?.[0];
          if(!term)throw new SyntaxError("Write a lowercase count or a grouped exponent after ^, like n or (2n+m).");
          exponent=power(term);
          i+=term.length;
        }
      }
      blocks.push({symbol,...exponent});
      if(blocks.length>64)throw new RangeError("Use no more than 64 fixed or counted symbols.");
    }
    return blocks;
  }
  // Explanations never decide acceptance. Only substitute values when
  // ordered, distinct blocks expose each variable on its own.
  function explain(blocks,word,minimum) {
    const complex=b=>b.terms.length>1 ||
      b.terms.length===1 && (b.terms[0].coefficient>1 || b.constant>0);
    if(!blocks.some(complex))return null;
    const order=new Map(blocks.map((b,i)=>[b.symbol,i]));
    if(order.size!==blocks.length)return null;
    const sizes=blocks.map(()=>0);
    let prev=0;
    for(const symbol of word) {
      const i=order.get(symbol);
      if(i===undefined)return null;
      if(i<prev)return {problem:"The blocks must appear in this order — "+blocks.map(b=>b.symbol).join(", ")+"."};
      prev=i;sizes[i]++;
    }
    const values=new Map();
    // Prefer plain powers such as a^n to a multiple such as b^(2n).
    for(const calculated of [false,true])blocks.forEach((block,i)=>{
      if(block.terms.length!==1 || complex(block)!==calculated)return;
      const {variable,coefficient}=block.terms[0];
      const value=(sizes[i]-block.constant)/coefficient;
      if(Number.isInteger(value) && value>=0 && !values.has(variable))values.set(variable,value);
    });
    const assignments=[],equations=[];
    for(const [variable,value] of values) {
      assignments.push(variable+" = "+value);
      if(value<minimum)return {problem:variable+" = "+value+" is below the selected minimum of "+minimum+"."};
    }
    for(const [i,b] of blocks.entries()) {
      const pieces=[];
      let expected=b.constant;
      for(const {variable,coefficient} of b.terms) {
        if(!values.has(variable))return null;
        const number=values.get(variable);
        pieces.push(coefficient===1?String(number):coefficient+" × "+number);
        expected+=coefficient*number;
      }
      if(!complex(b) && expected===sizes[i])continue;
      if(b.constant)pieces.push(String(b.constant));
      const sum=pieces.join(" + ");
      equations.push({symbol:b.symbol,formula:sum===String(expected)?sum:sum+" = "+expected,expected,actual:sizes[i]});
    }
    return {assignments,equations};
  }
  return {parse,explain};
})();

