"use strict";

const stackView = (() => {
  const $=id=>document.getElementById(id);
  const history=$("history"), head=history.firstElementChild;
  const rulesTable=$("rules");
  const narrow=matchMedia("(max-width:1040px)");
  function placeRules() {
    const parent=narrow.matches?$("inspect"):document.querySelector(".editor");
    parent.append($("rulesPanel"));
  }
  narrow.addEventListener("change",placeRules);
  placeRules();

  function add(parent,tag,value,cls) {
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    node.textContent=value;
    parent.append(node);
    return node;
  }

  function rules(machine) {
    rulesTable.replaceChildren();
    const header=rulesTable.createTHead().insertRow();
    for(const name of ["From","Read, pop → push","To"])add(header,"th",name).scope="col";
    const body=rulesTable.createTBody();
    for(const rule of machine.rules) {
      const row=body.insertRow();
      for(const value of [stateName(rule.from),pdaLabel(rule),stateName(rule.to)])add(row,"td",value);
    }
    $("moves").scrollTo(0,0);
  }

  function clear() {
    $("stackPanel").hidden=true;
    history.replaceChildren(head);
    $("back").onclick=$("forward").onclick=history.onkeydown=null;
    rulesTable.querySelector(".current")?.classList.remove("current");
  }

  function reveal(node,scroller) {
    const viewport=scroller.getBoundingClientRect(), row=node.getBoundingClientRect();
    const sticky=scroller.querySelector(".traceHeader, thead");
    const ceiling=viewport.top+sticky.getBoundingClientRect().height+2;
    if(row.top<ceiling)scroller.scrollTop+=row.top-ceiling;
    else if(row.bottom>viewport.bottom)scroller.scrollTop+=row.bottom-viewport.bottom+2;
  }

  function change({pop,push}) {
    const pushed=push.map(symbolName).join("");
    if(pop===null && push.length>1 && push.every(s=>s===push[0]))
      return "Push "+push.length+" copies of "+symbolName(push[0])+".";
    if(pop===null)return push.length?"Push "+pushed+".":"The stack stays the same.";
    if(!push.length)return "Pop "+symbolName(pop)+".";
    return "Replace "+symbolName(pop)+" with "+pushed+".";
  }

  function test(machine,word) {
    const verdict=$("verdict"),hint=$("testHint");
    let result;
    try {result=PDA.run(machine,word);}
    catch(error) {
      verdict.className="bad";verdict.textContent="Inconclusive";
      hint.textContent=error.message;
      return;
    }
    const {trace,reason,accepted}=result;
    const chars=[...word];
    verdict.className=accepted?"":"bad";
    verdict.append(icon(accepted?"check":"x"),accepted?"Accepted":"Rejected");
    hint.textContent=accepted?(word?"":"Tested the empty string (ε)."):reason;
    $("stackPanel").hidden=false;
    let current;
    const rows=trace.map(({state,rule,stack},idx)=>{
      const btn=add(history,"button","","traceRow");
      const read=rule===null?"—":machine.rules[rule].read;
      add(btn,"span",stateName(state),state===machine.end?"q final":"q");
      add(btn,"span",read===null?"ε":symbolName(read));
      const pile=add(btn,"span","","pile");
      if(!stack.length) add(pile,"span","Empty","muted");
      else {
        for(const sym of stack.slice(0,5)) add(pile,"span",symbolName(sym),sym===machine.bottom?"base":"cell");
        if(stack.length>5)add(pile,"span","…");
      }
      btn.title="Step "+idx;
      btn.setAttribute("aria-pressed","false");
      btn.tabIndex=-1;
      btn.onclick=()=>visit(idx);
      return btn;
    });
    function visit(i) {
      const {state,position,rule,stack}=trace[i];
      if(current!=null) {
        rows[current].setAttribute("aria-pressed","false");
        rows[current].tabIndex=-1;
      }
      current=i;
      rows[i].setAttribute("aria-pressed","true");
      rows[i].tabIndex=0;
      reveal(rows[i],history);
      $("back").disabled=!i;
      $("forward").disabled=i===rows.length-1;
      $("position").textContent="Step "+i+" / "+(rows.length-1);
      const out=$("action");
      out.replaceChildren();
      const move=machine.rules[rule];
      add(out,"p",move?
        (move.read==null?"Read no input. ":"Read "+symbolName(move.read)+". ")+change(move):
        "Start in "+stateName(state)+" with only ⊥ on the stack.");
      if(accepted && i===rows.length-1)add(out,"p",reason);
      const pending=add(out,"div","Remaining ","remaining");
      add(pending,"code",chars.slice(position).map(symbolName).join("")||"ε");
      if(stack.length>5) {
        const all=add(out,"div","Full stack ","remaining");
        add(all,"code",stack.map(symbolName).join(""));
      }
      rulesTable.querySelector(".current")?.classList.remove("current");
      if(rule!==null) {
        const row=rulesTable.tBodies[0].rows[rule];
        row.classList.add("current");reveal(row,$("moves"));
      }
      graph.pdaStep(state,rule);
    }
    $("back").onclick=()=>visit(current-1);
    $("forward").onclick=()=>visit(current+1);
    history.onkeydown=e=>{
      const target={ArrowUp:current-1,ArrowDown:current+1,ArrowLeft:current-1,ArrowRight:current+1,Home:0,End:rows.length-1}[e.key];
      if(!rows[target])return;
      e.preventDefault();visit(target);rows[target].focus({preventScroll:true});
    };
    visit(0);
  }
  return {rules,clear,test};
})();

