"use strict";

const checkView=(()=>{
  const $=id=>document.getElementById(id);
  const answer=$("answerKind"),reference=$("reference"),kind=$("refKind"),source=$("source"),report=$("report");
  const confirmed=$("confirmed");
  const drafts={
    finite:{kind:"regex",regex:"a*b"},
    grammar:{kind:"pattern",pattern:"a^nb^n",source:"S → aSb | ε"},
    pda:{kind:"pattern",pattern:"a^nb^n",source:"final q2\nq0 a ε → q0 a\nq0 ε ε → q1 ε\nq1 b a → q1 ε\nq1 ε ⊥ → q2 ε"},
    tm:{kind:"regex",regex:"(0+1)*",source:"input 0 1\nq0 0 → q0 1 R\nq0 1 → q0 0 R\nq0 □ → accept □ S"}
  };
  const labels={regex:"Regular expression",pattern:"Language pattern",grammar:"Reference grammar"};
  const formats={
    grammar:"Use one uppercase letter per variable and → or -> before its alternatives. Separate alternatives with |. Use ε for the empty string. The first rule gives the start variable.",
    pda:"Start in q0 with ⊥ on the stack. Declare one final state. Each line gives state, read, pop → next state, push. Use ε to skip an action. The first pushed symbol goes on top. Accept in the final state after the whole input.",
    tm:"Start at q0. Each rule gives state, read → next state, write, move. L moves left, R right and S stays. Use □ for blank. Halt in accept or reject."
  };
  let type="finite",view="solution",job,timeout,redraw,path,step=0,previous;
  let model={states:[{final:false},{final:true}],start:0,edges:[
    {from:0,to:0,label:"a"},{from:0,to:1,label:"b"}
  ]};
  function el(tag,value="",cls="") {
    const elem=document.createElement(tag);
    if(cls)elem.className=cls;
    if(value)elem.textContent=value;
    return elem;
  }
  const previews=[...document.querySelectorAll("[data-preview]")];
  const screenSize=matchMedia("(max-width:760px)");
  const mobile=()=>screenSize.matches;
  function placeReview(){
    (mobile()?$("rows").lastElementChild:$("importPhoto")).append($("reviewPhoto"));
  }
  screenSize.addEventListener("change",placeReview);
  placeReview();
  function invalidate() {
    job?.terminate();job=null;
    clearTimeout(timeout);clearTimeout(redraw);
    report.hidden=true;path=null;graph.mark();
    $("compare").replaceChildren(icon("check"),"Check answer");
  }
  function changed(immediate=true) {
    confirmed.checked=false;
    invalidate();
    if(view==="regex")view="solution";
    if(immediate)draw();
    else redraw=setTimeout(draw,250);
  }
  function focusFrame() {
    if(!path||view==="photo")return;
    const key=view==="regex"?"expected":"actual";
    const current=path.frames[step][key];
    let pairs=[];
    if(step){
      const from=path.frames[step-1][key];
      if(key==="expected"&&from.length&&current.length)pairs=[[from[0],current[0]]];
      if(key==="actual")pairs=AnswerModel.finite(model).edges
        .filter(e=>e.symbol===path.chars[step-1]&&from.includes(e.from)&&current.includes(e.to))
        .map(e=>[e.from,e.to]);
    }
    graph.mark(current,pairs);
    const states=current.length?current.map(stateName).join(", "):"∅ (no state)";
    path.info.textContent=(step?"Read "+symbolName(path.chars[step-1]):"Start")+" · "+states;
    path.counter.textContent=step+" / "+path.chars.length;
    path.back.disabled=step===0;path.next.disabled=step===path.chars.length;
  }
  function draw() {
    clearTimeout(redraw);
    const finite=type==="finite";
    $("previews").hidden=!finite;
    $("photoHelp").hidden=!(finite&&view==="photo");
    $("reviewPhoto").hidden=!model.photo;
    if(path)path.controls.hidden=view==="photo";
    previews.forEach(btn=>{
      btn.hidden=btn.dataset.preview==="photo"&&!model.photo;
      btn.setAttribute("aria-pressed",btn.dataset.preview===view);
    });
    let n,name;
    try {
      if(!finite) {
        const m=written();name=type==="tm"?"Your TM":type==="grammar"?"PDA for your grammar":"Your PDA";
        n=m.size;
        if(type==="tm")graph.drawTM(m);else graph.drawPda(m);
      }else if(view==="photo") {
        graph.photo(model.photo,model.states,model.start);
        n=model.states.length;name="Photo";
      }else if(view==="regex"){
        const d=DFA.compile(reference.value);
        n=d.transitions.length;name="Regex DFA";graph.draw(d);
      }else{
        const m=AnswerModel.finite(model,true);
        graph.drawFinite(m);name="Your automaton";n=m.size;
      }
      $("machine").textContent=name;
      $("count").textContent=n+(n===1?" state":" states");
      focusFrame();
    }catch(error){
      graph.draw(null);$("machine").textContent="Preview";$("count").textContent="";
      $("drawingStatus").textContent=error.message;
    }
  }
  function written() {
    if(type==="grammar")return Grammar.compile(source.value);
    return type==="pda"?AnswerModel.pda(source.value):TM.program(source.value);
  }
  previews.forEach(btn=>btn.onclick=()=>{view=btn.dataset.preview;draw();});

  const maxStates=64,maxEdges=256;
  function removeButton(title,remove) {
    const btn=el("button","","iconBtn");
    btn.title=title;btn.setAttribute("aria-label",title);
    btn.append(icon("x"));btn.onclick=remove;return btn;
  }
  function rowHeader(id,labels) {
    const header=el("div","","rowTitle");
    for(const label of labels)header.append(el("span",label));
    $(id).replaceChildren(header);
  }
  function stateRows() {
    rowHeader("stateRows",["State","Start","Accepting"]);
    model.states.forEach((s,i)=>{
      const row=el("div");
      const code=el("code",stateName(i));
      const start=el("input");start.type="radio";start.name="start";start.checked=model.start===i;
      start.setAttribute("aria-label","Start q"+i);
      start.onchange=()=>{model.start=i;changed();};
      const accept=el("input");accept.type="checkbox";accept.checked=s.final;
      accept.setAttribute("aria-label","Accepting q"+i);
      accept.onchange=()=>{s.final=accept.checked;changed();};
      const del=removeButton("Remove q"+i+" and its arrows",()=>{
        model.states.splice(i,1);
        model.edges=model.edges.filter(e=>e.from!==i&&e.to!==i);
        for(const e of model.edges){
          if(e.from>i)e.from--;
          if(e.to>i)e.to--;
        }
        if(i===model.start)model.start=0;
        else if(i<model.start)model.start--;
        refresh();
      });
      row.append(code,start,accept,del);$("stateRows").append(row);
    });
    $("addState").disabled=model.states.length>=maxStates;
  }
  function edges() {
    rowHeader("edgeRows",["From","Read","To"]);
    model.edges.forEach((e,i)=>{
      const row=el("div");
      function dropdown(key) {
        const wrap=el("div","","choose");
        const sel=el("select");
        sel.setAttribute("aria-label","Transition "+(i+1)+" "+key);
        model.states.forEach((s,j)=>sel.add(new Option(stateName(j),j)));
        sel.value=e[key];
        sel.onchange=()=>{e[key]=Number(sel.value);changed();};
        wrap.append(sel);return wrap;
      }
      const label=el("input");
      label.value=e.label;label.placeholder="?";label.spellcheck=false;label.autocapitalize="none";label.maxLength=256;
      label.setAttribute("aria-label","Transition "+(i+1)+" symbol");
      label.oninput=()=>{e.label=label.value;changed(false);};
      row.append(dropdown("from"),label,dropdown("to"),removeButton("Remove transition "+(i+1),()=>{
        model.edges.splice(i,1);edges();changed();
      }));
      $("edgeRows").append(row);
    });
    $("addEdge").disabled=!model.states.length||model.edges.length>=maxEdges;
  }
  function refresh() {stateRows();edges();changed();}
  function addState(s) {
    if(model.states.length>=maxStates)return;
    model.states.push(s);refresh();
    $("stateRows").scrollTop=$("stateRows").scrollHeight;
  }
  $("addState").onclick=()=>addState({final:false});
  $("addEdge").onclick=()=>{
    const from=model.edges.at(-1)?.from??model.start;
    model.edges.push({from,to:from,label:""});
    edges();changed();
    $("edgeRows").lastElementChild.querySelector("input").focus();
  };
  function restore(next) {
    model=next;
    view=model.photo?"photo":"solution";$("scanStatus").textContent=model.note||"";
    refresh();
  }
  $("newAnswer").onclick=()=>{
    scan.leave();previous=model;restore({states:[{final:false}],start:0,edges:[]});
    $("undoReset").hidden=false;
  };
  function undo(){
    if(!previous)return;
    scan.leave();
    const old=previous;previous=model;restore(old);$("undoReset").hidden=true;
  }
  $("undoReset").onclick=$("undoPhoto").onclick=undo;
  function importPhoto(photo,detected) {
    previous=model;
    const found=detected?.states||[];
    const order=found.map((s,i)=>i).sort((a,b)=>
      Number(b===detected.start)-Number(a===detected.start)||found[a].x-found[b].x).slice(0,maxStates);
    const states=order.map(i=>found[i]);
    const edges=(detected?.edges||[]).filter(e=>order.includes(e.from)&&order.includes(e.to)).slice(0,maxEdges)
      .map(({from,to,symbol})=>({from:order.indexOf(from),to:order.indexOf(to),
        label:symbol===null?"ε":symbol===","?"\\,":symbol==="\\"?"\\\\":symbol||""}))
      .sort((a,b)=>a.from-b.from||a.label.localeCompare(b.label)||a.to-b.to);
    const note=!states.length?"No circles found. Tap the states in the photo, then add the arrows in Transitions.":
      "Suggested "+states.length+" states and "+edges.length+" transitions. Check for missing arrows and correct any ? labels.";
    restore({photo,states,edges,start:0,note});
    $("undoReset").hidden=true;
    if(mobile())$("previews").scrollIntoView();
  }
  // A tap adds a missed circle. A drag remains a normal canvas pan.
  let pointer;
  $("surface").addEventListener("pointerdown",e=>{
    pointer=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;
  });
  $("surface").addEventListener("pointerup",e=>{
    if(!pointer || !model.photo || mode!=="check"||type!=="finite"||view!=="photo")return;
    if(Math.hypot(e.clientX-pointer[0],e.clientY-pointer[1])>5)return;
    const svg=$("surface").firstElementChild;
    const pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const {width,height}=model.photo;
    if(pos.x<0||pos.x>width||pos.y<0||pos.y>height)return;
    const i=model.states.findIndex(s=>s.x!=null && Math.hypot(s.x-pos.x,s.y-pos.y)<s.r);
    if(i>=0) {
      if(!$("graphCard").classList.contains("big")) $("stateRows").children[i+1].querySelector("[type=checkbox]").focus();
    } else {
      const circle={x:pos.x,y:pos.y,r:model.states.find(s=>s.r)?.r||Math.min(width,height)/14};
      const unplaced=model.states.find(s=>s.x==null);
      if(unplaced){Object.assign(unplaced,circle);changed();}
      else addState({...circle,final:false});
    }
  });
  function options() {
    const finite=type==="finite",syntax=kind.value==="syntax";
    $("refOptions").hidden=finite;
    $("refLabel").hidden=!finite;
    reference.hidden=syntax;
    reference.placeholder=labels[kind.value]||"";
    reference.rows=kind.value==="grammar"?4:2;
    $("checkMin").hidden=kind.value!=="pattern";
    $("checkBound").hidden=$("bound").disabled=finite||syntax;
    $("importPhoto").hidden=$("rows").hidden=!finite;
    $("written").hidden=finite;
    $("customGrammar").hidden=type!=="pda";
    $("sourceTitle").textContent=type==="grammar"?"Your grammar":"Your "+type.toUpperCase()+" rules";
    $("format").textContent=formats[type]||"";
    $("scope").textContent=finite?"Compare every string. If the languages differ, see a shortest counterexample.":
      syntax?"Check the rules and flag unreachable variables or ones that cannot produce a word.":
      type!=="tm"?"Use an exact check when possible. Otherwise search for a counterexample up to this length.":
      "Search for a counterexample up to this length. A bounded search cannot prove equivalence.";
    invalidate();draw();
  }
  function init() {
    const d=drafts[type];
    kind.querySelector('[value=syntax]').disabled=type!=="grammar";
    kind.value=d.kind;reference.value=d[d.kind]??"";
    source.value=d.source||"";
    $("refOne").value=d.one||"0";
    view=type==="finite"&&model.photo?"photo":"solution";
    stateRows();edges();options();
    document.querySelector("aside").scrollTop=0;
  }
  answer.onchange=()=>{scan.leave();type=answer.value;init();};
  kind.onchange=()=>{
    const d=drafts[type];d.kind=kind.value;
    reference.value=d[d.kind]??"";options();
  };
  source.oninput=()=>{drafts[type].source=source.value;invalidate();redraw=setTimeout(draw,300);};
  reference.oninput=()=>{
    drafts[type][kind.value]=reference.value;invalidate();
    redraw=setTimeout(draw,300);
  };
  $("bound").oninput=confirmed.onchange=()=>{invalidate();draw();};
  $("refOne").onchange=()=>{drafts[type].one=$("refOne").value;invalidate();draw();};

  function frameControls(result) {
    const controls=el("div","","frames");
    const back=el("button","Previous","secondary"),next=el("button","Next","secondary");
    const counter=el("span"),info=el("span");
    path={frames:result.path,chars:[...result.word],back,next,counter,info,controls};
    step=0;
    back.onclick=()=>{step--;focusFrame();};next.onclick=()=>{step++;focusFrame();};
    controls.append(back,counter,next,info);report.append(controls);
    focusFrame();
  }
  function show(result) {
    invalidate();
    const status=result.error?"error":result.status;
    const titles={error:"Check the input",equivalent:"Equivalent",different:"Different languages",
      bounded:"No difference within the limit",limit:"Inconclusive",valid:"Valid grammar"};
    report.hidden=false;report.dataset.status=status;report.replaceChildren(el("h2",titles[status]));
    if(status==="different") {
      const line=el("div","","exampleWord");
      line.append(el("strong","Shortest counterexample"),el("code",result.word===""?"ε (empty string)":
        [...result.word].map(ch=>ch===" "?"␣":ch==="ε"?"\\ε":ch).join("")));
      report.append(line);
    }
    report.append(el("p",result.error||result.message));
    if(result.method==="bounded"){
      const completed=result.completedLength>=0?" All lengths through "+result.completedLength+" completed.":"";
      report.append(el("p",result.tested.toLocaleString()+" strings tested."+completed,"help"));
    }
    if(result.warnings?.length)report.append(el("p",result.warnings.join(" "),"help"));
    if(status!=="error") {view="solution";draw();}
    if(type==="finite"&&result.path)frameControls(result);
    report.scrollTop=0;
    if(mobile())report.scrollIntoView({block:"start"});
  }
  $("checkForm").onsubmit=e=>{
    e.preventDefault();
    if($("compare").disabled)return;
    if(job){invalidate();return;}
    invalidate();draw();
    try {
      if(type==="finite"&&model.photo&&!confirmed.checked)throw new Error("Review the photo and tick the confirmation box before checking the transcription.");
      const machine=type==="finite"?AnswerModel.finite(model):type==="grammar"?null:written();
      const work=job=new Worker("check-worker.js");
      $("compare").textContent="Cancel check";
      work.onmessage=e=>{if(work===job)show(e.data);};
      work.onerror=()=>{if(work===job)show({status:"limit",message:"Could not run the check. Reload the page and try again."});};
      timeout=setTimeout(()=>{if(work===job)show({status:"limit",message:"The check timed out without a verdict. Try a shorter search."});},15000);
      work.postMessage({type,machine,source:source.value,kind:kind.value,reference:reference.value,
        one:$("refOne").value==="1",bound:$("bound").valueAsNumber});
    }catch(err){show({error:err.message});}
  };
  function enter() {
    $("target").hidden=$("comparison").hidden=$("answer").hidden=false;
    $("waiting").hidden=$("inspect").hidden=$("learnPanel").hidden=$("stages").hidden=true;
    $("graphCard").hidden=document.querySelector("aside").hidden=document.querySelector(".canvasTools").hidden=false;
    init();
  }
  function leave() {
    scan.leave();invalidate();
    $("target").hidden=$("comparison").hidden=$("answer").hidden=true;
  }
  $("viewGrammar").onclick=()=>{
    if(expr.value!==built)generate();
    if(!pda)return;
    const input=built,one=$("one").value;
    const fromRules=$("counts").hidden;
    const cfg=fromRules?{text:input,loadable:true}:CFG.generate(input,one==="1");
    const intro=fromRules?"This grammar generated the displayed PDA.":
      "This grammar generates the same strings as "+input+" with a minimum count of "+one+".";
    displayGrammar(cfg,intro,{kind:fromRules?"syntax":"pattern",one,pattern:fromRules?"":input});
  };
  $("customGrammar").onclick=()=>{
    try {
      const cfg=ManualCFG.generate(written());
      displayGrammar(cfg,cfg.empty?"No finite word reaches the final state.":
        "This grammar generates the strings accepted by your PDA rules.",drafts.pda);
    }catch(err){show({error:err.message});}
  };
  function displayGrammar(cfg,intro,referenceDraft) {
    $("grammarIntro").textContent=intro;
    $("productions").textContent=cfg.text;
    $("grammarLimit").textContent=cfg.reason||"";
    $("copyGrammar").textContent="Copy grammar";
    $("copyGrammar").onclick=async()=>{
      try{await navigator.clipboard.writeText(cfg.text);$("copyGrammar").textContent="Copied";}
      catch{getSelection().selectAllChildren($("productions"));$("copyGrammar").textContent="Select Copy";}
    };
    $("sendGrammar").disabled=!cfg.loadable;
    $("sendGrammar").onclick=()=>{
      $("grammarDialog").close();
      type=answer.value="grammar";
      drafts.grammar={...referenceDraft,source:cfg.text};
      changeMode("check");
    };
    $("grammarDialog").showModal();
  }
  return {enter,leave,importPhoto,invalidate};
})();

