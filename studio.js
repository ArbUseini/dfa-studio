"use strict";
const $ = id=>document.getElementById(id);
const paths = {
  grid:"M3 3H21V21H3ZM3 9H21M3 15H21M9 3V21M15 3V21",
  stack:"M2 7 12 2 22 7 12 12ZM2 12 12 17 22 12M2 17 12 22 22 17",
  down:"M5 9 12 16 19 9",
  x:"M6 6 18 18M18 6 6 18",
  graph:"M8 14 11 8M15 8 18 14M9 17H16M16 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  download:"M12 3v12M7 10l5 5 5-5M3 15v5h18v-5",
  expand:"M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15",
  shrink:"M9 3V9H3M21 9H15V3M15 21V15H21M3 15H9V21",
  fit:"M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16M8 8h8v8H8Z",
  minus:"M5 12H19",plus:"M5 12H19M12 5V19",
  start:"M2 12H21M14 5 21 12 14 19",
  accept:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0",
  table:"M5 3H19Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19V5Q3 3 5 3ZM3 9H21M3 15H21M9 9V21",
  playCircle:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M10 8 16 12 10 16Z",
  play:"M6 4 19 12 6 20Z",check:"M4 12 10 18 20 6",
  trace:"M1 12h22M16 6l7 6-7 6"
};
function icon(name, i=document.createElement("i")) {
  i.setAttribute("aria-hidden","true");
  i.dataset.icon=name;
  i.innerHTML=`<svg viewBox="0 0 24 24" fill="${name==="play"?"currentColor":"none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  return i;
}
document.querySelectorAll("[data-icon]").forEach(i=>icon(i.dataset.icon,i));
const presets=[
  ["Ends in ab","(a+b)*ab","aab"],
  ["Ends in a","(a∪b)*a","aba"],
  ["Contains 01","(0+1)*01(0+1)*","1011"],
  ["Even number of a’s","b*(ab*ab*)*","aba"],
  ["Optional b after a","a(ε+b)","a"],
  ["Pairs of 0 or 1","(00+11)*","0011"]
];
let expr=$("regex"), pushdown=false, pda;
const word=$("word"), min=$("minimize");
let dfa, built, extra="", debounce, selected, tested=false, stage="", construction;

function table() {
  const t=$("table");
  t.replaceChildren();
  const row=t.createTHead().insertRow();
  for(const name of ["State",...dfa.alphabet.map(symbolName)]) {
    const th=document.createElement("th");
    th.scope="col"; th.textContent=name; row.append(th);
  }
  const body=t.createTBody();
  dfa.transitions.forEach((dests,n)=>{
    const r=body.insertRow(), th=document.createElement("th");
    const flags=document.createElement("span");
    flags.className="flags";th.scope="row";
    if(n===0) flags.append(icon("start"));
    if(dfa.accepting[n]) {th.className="final";flags.append(icon("accept"));}
    const title=[n===0?"Start":"",dfa.accepting[n]?"Accepting":dests.every(s=>s===n)?"Trap":""].filter(Boolean).join(", ");
    if(title) {th.title=title;th.setAttribute("aria-label",title+" state q"+n);}
    th.append(flags,stateName(n));
    r.append(th);
    for(const dest of dests) r.insertCell().textContent=stateName(dest);
  });
  t.parentElement.scrollTo(0,0);
}

function select(button,to,from) {
  const same=button===selected;
  selected?.setAttribute("aria-pressed","false");
  $("table").querySelector(".current")?.classList.remove("current");
  selected=same?null:button;
  if(!selected) {graph.highlight();return;}
  selected.setAttribute("aria-pressed","true");
  graph.highlight(to,from);
  const row=$("table").tBodies[0].rows[to], scroll=$("table").parentElement;
  row.classList.add("current");
  scroll.scrollTop+=row.getBoundingClientRect().top-scroll.getBoundingClientRect().top-scroll.clientHeight/2;
}
function resetTest() {
  select(null); tested=false;
  stackView.clear();
  $("verdict").replaceChildren(); $("trace").replaceChildren();
  $("testHint").textContent="Leave blank to test the empty string (ε).";
}
function testWord() {
  resetTest();
  const trace=$("trace"), hint=$("testHint"), verdict=$("verdict");
  if(!dfa && !pda) return;
  if([...word.value].length>512) {
    hint.textContent="Shorten the test string to 512 symbols or fewer.";
    return;
  }
  tested=true;
  if(pda) {stackView.test(pda,word.value);return;}
  const columns=new Map(dfa.alphabet.map((symbol,n)=>[symbol,n]));
  function visit(q,prev,step) {
    const btn=document.createElement("button");
    btn.textContent=stateName(q);
    btn.title="Highlight step "+step;
    btn.setAttribute("aria-label",btn.title+", q"+q);
    btn.setAttribute("aria-pressed","false");
    btn.onclick=()=>select(btn,q,prev);
    if(dfa.accepting[q]) btn.className="final";
    trace.append(btn);
  }
  let q=0, pos=0, invalid=false;
  hint.textContent=word.value?"":"ε stays in the start state.";
  visit(q,null,0);
  for(const symbol of word.value) {
    pos++;
    if(!columns.has(symbol)) {
      hint.textContent=`“${symbolName(symbol)}” at position ${pos} is outside the alphabet.`;
      invalid=true;
      break;
    }
    const via=document.createElement("span");
    via.append(symbolName(symbol),icon("trace"));
    trace.append(via);
    const to=dfa.transitions[q][columns.get(symbol)];
    visit(to,q,pos);
    q=to;
  }
  const ok=!invalid && dfa.accepting[q];
  verdict.className=ok?"":"bad";
  verdict.append(icon(ok?"check":"x"),ok?"Accepted":"Rejected");
  trace.scrollLeft=0;
}

function generate(run=false, force=true) {
  clearTimeout(debounce);
  // Count notation and grammar arrows have no operator meaning in DFA mode.
  // Carry an in-progress pattern across without losing the caret.
  const unescaped=expr.value.replace(/\\./gu,"");
  if(!pushdown && (/\^\s*\{?\s*[a-z]|[ⁿᵐ]|->|→/u.test(unescaped))) {
    const focus=expr===document.activeElement;
    const {selectionStart,selectionEnd}=expr;
    drafts.pda={input:expr.value,word:run?word.value:"",run};
    if(drafts.dfa.input===expr.value)drafts.dfa=draft(presets[0]);
    changeMode(true,false);
    if(focus) {expr.focus();expr.setSelectionRange(selectionStart,selectionEnd);}
    return;
  }
  built=expr.value;
  resetTest();
  let error="";
  dfa=pda=construction=null;
  const grammar=pushdown && /→|->/u.test(built);
  $("counts").hidden=!pushdown || grammar;
  $("syntax").hidden=!pushdown;
  if(pushdown) $("syntax").textContent=grammar?
    "Use A–Z for variables, | for alternatives and ε for the empty string. The first rule defines the start variable. Put each rule on a new line.":
    "Use the same exponent for matching counts, or enter a grammar like S → aSb | ε.";
  if(built.trim() || force) {
    try {
      if(pushdown) pda=grammar?Grammar.compile(built):PDA.compile(built,$("one").value==="1");
      else {
        construction=stage?DFA.explain(built,extra):null;
        dfa=construction?(min.checked?construction.minimal:construction.dfa):DFA.compile(built,min.checked,extra);
      }
    }
    catch(err) {error=err.message;}
  }
  const valid=!!(dfa||pda);
  $("graphCard").hidden=document.querySelector("aside").hidden=document.querySelector(".canvasTools").hidden=!valid;
  $("waiting").hidden=valid;
  $("rulesPanel").hidden=!pda;
  $("waiting").textContent=error?"Correct the input to see its diagram.":pushdown?
    "Enter a pattern or grammar to build a pushdown automaton.":"Enter a regular expression to see its DFA.";
  $("error").hidden=!error;
  $("error").textContent=error;
  expr.setAttribute("aria-invalid",String(!!error));
  const alphabet=dfa?.alphabet.map(symbolName);
  $("sigma").textContent=alphabet?"Σ = "+(alphabet.length?"{"+alphabet.join(", ")+"}":"∅"):"Edit";
  $("alphabetBtn").title="Edit alphabet · "+$("sigma").textContent;
  if(!valid) {graph.draw(null);return;}
  if(!stage && !pda) table();
  // Display the graph before highlighting any run, except for linked lessons.
  if(stage && run) testWord();
  displayView();
  if(run && !stage) testWord();
  if(dfa) drafts.dfa={input:built,word:word.value,run:tested};
}
function displayView() {
  showSteps.events?.abort();

  $("stages").hidden=$("learnPanel").hidden=!stage;
  $("inspect").hidden=min.parentElement.hidden=!!stage;
  document.querySelector("aside").scrollTop=0;
  $("stages").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.stage===stage));
  let n;
  if(pda) {
    n=pda.size;
    graph.drawPda(pda);
    stackView.rules(pda);
    $("machine").textContent="PDA";
  } else if(stage) {
    n=showSteps(stage,construction);
  } else {
    $("learnPanel").replaceChildren();
    n=dfa.transitions.length;
    graph.draw(dfa);
    $("machine").textContent=min.checked?"Minimal DFA":"DFA";
  }
  $("count").textContent=n===1?"1 state":n+" states";
}
const pdaPresets=[
  ["Equal counts", "a^nb^n", "aabb"],
  ["A separator in the middle", "a^ncb^n", "aacbb"],
  ["Nested pairs", "a^nb^mc^md^n", "abbbcccd"],
  ["Equal counts as a grammar", "S → aSb | ε", "aabb"],
  ["Balanced parentheses", "S → (S)S | ε", "(())()"],
  ["Palindromes over a and b", "S → aSa | bSb | a | b | ε", "abbba"]
];
const draft=([,input,word])=>({input,word,run:true});
const drafts={dfa:draft(presets[0]),pda:draft(pdaPresets[0])};
function changeMode(next,save=true,lesson="") {
  if(save) drafts[pushdown?"pda":"dfa"]={input:expr.value,word:word.value,run:tested};
  stage=lesson;
  pushdown=next;
  const mode=next?"pda":"dfa";
  const data=drafts[mode];
  document.body.classList.toggle("pda",next);
  $("quick").setAttribute("aria-pressed",!next);
  $("pdaMode").setAttribute("aria-pressed",next);
  $("regex").hidden=next;
  $("pattern").hidden=!next;
  expr=next?$("pattern"):$("regex");
  $("inputTitle").htmlFor=expr.id;
  $("inputTitle").textContent=next?"Language":"Regular expression";
  $("generateLabel").textContent=next?"Generate PDA":"Generate DFA";
  expr.value=data.input;
  word.value=data.word;
  hidePopup();
  examples(next?pdaPresets:presets);
  generate(data.run,false);
}
$("quick").onclick=()=>changeMode(false);
$("pdaMode").onclick=()=>changeMode(true);
$("one").onchange=()=>generate(tested,false);
$("pattern").onkeydown=e=>{
  if(e.key==="Enter" && !e.shiftKey && (!/→|->/.test(expr.value)||e.ctrlKey||e.metaKey)){
    e.preventDefault();generate(tested);
  }
};
function setStage(key) {
  stage=key;
  if(expr.value!==built || !construction) generate(tested);
  else displayView();
  if(window.innerWidth<=760) $("stages").scrollIntoView({block:"start"});
}
$("stages").querySelectorAll("button").forEach(b=>b.onclick=()=>setStage(b.dataset.stage));
$("grid").onclick=()=>{
  const off=$("graphCard").classList.toggle("noGrid");
  $("grid").setAttribute("aria-pressed",!off);
};
$("convert").onsubmit=e=>{e.preventDefault();generate(tested);};
min.onchange=()=>generate(tested,false);
$("pattern").oninput=$("regex").oninput=()=>{
  clearTimeout(debounce);
  if(!stage) resetTest();
  debounce=setTimeout(()=>generate(false,false),380);
};
$("clear").onclick=()=>{expr.value="";generate(false,false);expr.focus();};
word.oninput=resetTest;
$("trace").onkeydown=e=>{
  const dir=e.key==="ArrowLeft"?"previousElementSibling":e.key==="ArrowRight"?"nextElementSibling":null;
  if(!dir || e.target.tagName!=="BUTTON") return;
  e.preventDefault();
  const next=e.target[dir]?.[dir];
  if(next) {next.focus();if(next!==selected) next.click();}
};
$("test").onsubmit=e=>{
  e.preventDefault();
  clearTimeout(debounce);
  if(expr.value!==built) generate();
  testWord();
};
document.querySelectorAll("#keys button").forEach(btn=>{
  btn.onclick=()=>{
    const a=expr.selectionStart,b=expr.selectionEnd, value=btn.dataset.value;
    expr.setRangeText(value==="()"?"("+expr.value.slice(a,b)+")":value,a,b,"end");
    if(value==="()" && a===b) expr.setSelectionRange(a+1,a+1);
    expr.focus();expr.oninput();
  };
});

let openBtn;
function hidePopup(focus=false) {
  if(!openBtn)return;
  $(openBtn.getAttribute("aria-controls")).hidden=true;
  openBtn.setAttribute("aria-expanded","false");
  if(focus) openBtn.focus();
  openBtn=null;
}
for (const btn of [$("examplesBtn"),$("alphabetBtn")]) {
  btn.onclick=()=>{
    const wasOpen=btn===openBtn;
    hidePopup();
    if(wasOpen) return;
    openBtn=btn;
    $(btn.getAttribute("aria-controls")).hidden=false;
    btn.setAttribute("aria-expanded","true");
    if(btn===$("alphabetBtn")) {$("extra").value=extra;$("extra").focus();}
  };
}
for(const name of ["pointerdown","focusin"]) document.addEventListener(name,e=>{
  if(openBtn && !openBtn.parentElement.contains(e.target)) hidePopup();
});
$("alphabetPanel").onsubmit=e=>{
  e.preventDefault();
  extra=$("extra").value;
  hidePopup(true);generate(tested);
};
function examples(items) {
  $("examples").replaceChildren();
  for(const [name,expression,sample] of items) {
    const btn=document.createElement("button"),code=document.createElement("code");
    code.textContent=expression;
    btn.append(name,code);
    btn.onclick=()=>{
      expr.value=expression;word.value=sample;
      if(!pushdown)extra="";
      hidePopup(true);generate(true);
    };
    $("examples").append(btn);
  }
}
$("expand").onclick=()=>{
  const big=$("graphCard").classList.toggle("big");
  $("results").classList.toggle("full",big);
  document.body.style.overflow=big?"hidden":"";
  document.querySelectorAll(".editor,aside").forEach(elem=>elem.inert=big);
  const btn=$("expand");
  btn.title=big?"Restore diagram":"Expand diagram";
  btn.setAttribute("aria-label",btn.title);
  icon(big?"shrink":"expand",btn.firstElementChild);
};
document.addEventListener("keydown",e=>{
  if(e.key==="Escape") {
    hidePopup(true);
    if($("graphCard").classList.contains("big")) $("expand").click();
  }
});
function loadLink() {
  if($("graphCard").classList.contains("big")) $("expand").click();
  const p=new URLSearchParams(location.hash.slice(1));
  const next=p.get("mode")==="pda";
  const lesson=!next && ["nfa","dfa","min"].includes(p.get("stage"))?p.get("stage"):"";
  const initial=draft((next?pdaPresets:presets)[0]);
  min.checked=p.get("min")!=="0";
  $("one").value=p.get("one")==="1"?"1":"0";
  extra=p.get("extra")??"";
  drafts[next?"pda":"dfa"]={
    input:p.get("re")??initial.input,
    word:p.get("word")??(p.has("re")?"":initial.word),
    run:p.get("run")!=="0"
  };
  changeMode(next,false,lesson);
}
window.onhashchange=loadLink;
loadLink();
