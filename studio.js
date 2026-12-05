"use strict";
const $ = id=>document.getElementById(id);
const paths = {
  grid:"M3 3H21V21H3ZM3 9H21M3 15H21M9 3V21M15 3V21",
  steps:"M3 5h3v3H3zM10 6.5H21M3 11h3v3H3zM10 12.5H21M3 17h3v3H3zM10 18.5H21",
  book:"M12 6Q8 3 2 5V20Q8 18 12 21Q16 18 22 20V5Q16 3 12 6V21",
  link:"M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2",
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
const expr=$("regex"), word=$("word"), min=$("minimize");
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
  $("verdict").replaceChildren(); $("trace").replaceChildren();
  $("testHint").textContent="Leave blank to test the empty string (ε).";
}
function testWord() {
  resetTest();
  const trace=$("trace"), hint=$("testHint"), verdict=$("verdict");
  if(!dfa) return;
  if([...word.value].length>512) {
    hint.textContent="Shorten the test string to 512 symbols or fewer.";
    return;
  }
  tested=true;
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
  built=expr.value;
  resetTest();
  let error="";
  dfa=null;
  if(built.trim() || force) {
    try {
      construction=stage?DFA.explain(built,extra):null;
      dfa=construction?(min.checked?construction.minimal:construction.dfa):DFA.compile(built,min.checked,extra);
    }
    catch(err) {error=err.message;}
  }
  $("results").hidden=!dfa;
  $("waiting").hidden=!!dfa;
  $("waiting").textContent=error?"Correct the expression or alphabet to see its DFA.":"Enter a regular expression to see its DFA.";
  $("error").hidden=!error;
  $("error").textContent=error;
  expr.setAttribute("aria-invalid",String(!!error));
  const alphabet=dfa?.alphabet.map(symbolName);
  $("sigma").textContent=alphabet?"Σ = "+(alphabet.length?"{"+alphabet.join(", ")+"}":"∅"):"Edit";
  $("alphabetBtn").title="Edit alphabet · "+$("sigma").textContent;
  if(!dfa) {graph.draw(null);return;}
  if(!stage) table();
  if(run) testWord();
  displayView();
}
function displayView() {
  showSteps.events?.abort();
  $("quick").setAttribute("aria-pressed",!stage);
  $("learn").setAttribute("aria-pressed",!!stage);
  $("stages").hidden=$("learnPanel").hidden=!stage;
  $("inspect").hidden=min.parentElement.hidden=!!stage;
  document.querySelector("aside").scrollTop=0;
  $("stages").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.stage===stage));
  let n;
  if(stage) {
    n=showSteps(stage,construction);
  } else {
    $("learnPanel").replaceChildren();
    n=dfa.transitions.length;
    graph.draw(dfa);
    $("machine").textContent=min.checked?"Minimal DFA":"DFA";
  }
  $("count").textContent=n===1?"1 state":n+" states";
}
$("quick").onclick=()=>{stage="";generate(tested);};
$("learn").onclick=()=>{if(!stage){stage="nfa";generate(tested);}};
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
expr.oninput=()=>{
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
for(const [name,expression,sample] of presets) {
  const btn=document.createElement("button"),code=document.createElement("code");
  code.textContent=expression;
  btn.append(name,code);
  btn.onclick=()=>{
    expr.value=expression;word.value=sample;extra="";
    hidePopup(true);generate(true);
  };
  $("examples").append(btn);
}
$("expand").onclick=()=>{
  const big=$("graphCard").classList.toggle("big");
  $("results").classList.toggle("full",big);
  document.body.style.overflow=big?"hidden":"";
  document.querySelectorAll("header,.editor,aside").forEach(elem=>elem.inert=big);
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
$("guideBtn").onclick=()=>$("guide").showModal();
document.querySelectorAll(".close").forEach(btn=>btn.onclick=()=>btn.closest("dialog").close());
$("share").onclick=()=>{
  if(expr.value!==built || !dfa) generate();
  if(!dfa) {expr.focus();return;}
  if([...word.value].length>512) {testWord();word.focus();return;}
  const url=new URL(location.href);
  url.search="";
  url.hash=new URLSearchParams({re:built,extra,min:min.checked?"1":"0",word:word.value,run:tested?"1":"0",stage}).toString();
  $("shareUrl").value=url.href;
  $("copyStatus").textContent="";
  $("shareDialog").showModal();
  $("shareUrl").select();
};
$("copy").onclick=async()=>{
  try {
    await navigator.clipboard.writeText($("shareUrl").value);
    $("copyStatus").textContent="Copied to clipboard.";
  } catch {
    $("shareUrl").select();
    $("copyStatus").textContent="Use your device’s Copy command to copy the selected link.";
  }
};
function loadLink() {
  if($("graphCard").classList.contains("big")) $("expand").click();
  const p=new URLSearchParams(location.hash.slice(1));
  stage=["nfa","dfa","min"].includes(p.get("stage"))?p.get("stage"):"";
  expr.value=p.get("re")??presets[0][1];
  min.checked=p.get("min")!=="0";
  word.value=p.get("word")??(p.has("re")?"":presets[0][2]);
  extra=p.get("extra")??"";
  generate(p.get("run")!=="0");
}
window.onhashchange=loadLink;
loadLink();

