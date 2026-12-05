"use strict";
importScripts("engine.js","pattern.js","pda.js?v=6","tm.js?v=6","grammar.js","cfg.js","manual-cfg.js","checker.js");
self.onmessage=({data:{type,machine,source,reference,kind,one,bound}})=>{
  try {
    let result;
    if(type==="finite")result=Checker.finite(machine,reference);
    else if(type==="grammar")result=kind==="syntax"?Checker.validate(source):Checker.grammar(source,reference,kind,one,bound);
    else result=Checker.machine(machine,type,reference,kind,one,bound);
    self.postMessage(result);
  }catch(err){self.postMessage({error:err.message});}
};

