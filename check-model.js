"use strict";
const AnswerModel=(()=>{
  function symbols(text) {
    const list=[];
    let current=[];
    function finish() {
      if(current.length!==1)throw new SyntaxError("Enter a symbol or a comma-separated list such as a,b. Use ε for an empty move.");
      list.push(current[0]);current=[];
    }
    const chars=[...text];
    for(let i=0;i<chars.length;i++) {
      const ch=chars[i];
      if(ch===",")finish();
      else if(ch==="\\") {
        if(++i===chars.length)throw new SyntaxError("Put a literal symbol after the backslash.");
        current.push(chars[i]);
      }else if(!/\s/u.test(ch))current.push(ch==="ε"?null:ch==="␣"?" ":ch);
    }
    finish();
    return list;
  }
  function finite({states,start,edges},preview=false) {
    if(!states.length)throw new Error("Add at least one state and mark the start state.");
    const expanded=[];
    for(const [i,{from,to,label}] of edges.entries()){
      let readings;
      try {readings=symbols(label);}
      catch(err) {
        if(preview)readings=["?"];
        else throw new SyntaxError("Transition "+(i+1)+" is incomplete. "+err.message);
      }
      for(const symbol of readings)expanded.push({from,to,symbol});
      if(expanded.length>1024)throw new RangeError("Use at most 1,024 labeled transitions.");
    }
    return {size:states.length,start,accepting:states.map(s=>s.final),edges:expanded};
  }
  function pda(text) {
    if(text.length>16384)throw new RangeError("Use a shorter PDA program.");
    let end, max=0;
    const rules=[], alphabet=new Set();
    function state(token) {
      if(!/^q(?:0|[1-9][0-9]?)$/.test(token)||Number(token.slice(1))>63)
        throw new SyntaxError("Use state names q0 to q63.");
      const n=Number(token.slice(1));
      max=Math.max(max,n);return n;
    }
    for(const [i,line] of text.split(/\r?\n/).entries()){
      if(!line.trim())continue;
      const tokens=line.trim().split(/\s+/);
      if(tokens[0]==="final"&&tokens.length===2) {
        if(end!==undefined)throw new SyntaxError("Declare one final state.");
        end=state(tokens[1]);continue;
      }
      const [src,input,popped,arrow,dest,output]=tokens;
      if(tokens.length!==6||!["→","->"].includes(arrow))
        throw new SyntaxError("Check line "+(i+1)+". Write each rule like q0 a ε → q0 a.");
      const read=input==="ε"?null:input, pop=popped==="ε"?null:popped;
      const push=output==="ε"?[]:[...output];
      if([...input].length!==1||[...popped].length!==1||push.length>32||push.includes("ε"))
        throw new SyntaxError("At line "+(i+1)+", read or pop one symbol, push up to 32 symbols, or write ε to skip an action.");
      if(read!==null)alphabet.add(read);
      rules.push({from:state(src),to:state(dest),read,pop,push});
    }
    if(end===undefined)throw new SyntaxError("Specify the accepting state on its own line, like final q2.");
    if(rules.length>256)throw new RangeError("Use no more than 256 PDA rules.");
    return {size:max+1,start:0,end,rules,alphabet:[...alphabet],bottom:"⊥"};
  }
  return {symbols,finite,pda};
})();

