"use strict";

// All displayed sets and transitions come from the same construction as
// the diagram. Never interpret expression symbols as HTML or SVG markup.
function showSteps(key, info) {
  const {nfa,dfa,minimal,fragments,subsets,groups,partitions}=info;
  const side=$("learnPanel"), surface=$("surface");
  const set=(members,name=nfaName)=>members.length?"{"+members.map(name).join(", ")+"}":"∅";
  side.replaceChildren();
  function el(tag, parent, text="", cls="") {
    const e=document.createElement(tag);
    if(cls) e.className=cls;
    if(text) e.textContent=text;
    if(parent) parent.append(e);
    return e;
  }
  const top=el("div",side,"","box stepTitle");
  const body=el("div",side,"","box lesson");
  const footer=el("div",side,"","box foot");
  function title(name,desc) {
    el("h2",top,name);
    el("p",top,desc);
  }
  function next(text,action) {el("button",footer,text,"secondary").onclick=action;}
  function buttons(count,cls,label,change) {
    const list=el("div",body,"",cls);
    let active;
    const btns=Array.from({length:count},(_,i)=>{
      const btn=el("button",list);
      label(btn,i);
      btn.setAttribute("aria-pressed",false);
      btn.onclick=()=>{
        active?.setAttribute("aria-pressed",false);
        btn.setAttribute("aria-pressed",true);
        active=btn;
        change(i,btn);
      };
      return btn;
    });
    return i=>{
      btns[i].click();
      list.scrollTop+=btns[i].getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight/2;
    };
  }
  function values(parent,label,value) {
    el("div",parent,label,"caption");
    el("div",parent,value,"set");
  }
  function picker(parent,caption,choices,changed) {
    const row=el("label",parent,caption,"choose");
    const select=el("select",row);
    for(const value of choices)el("option",select,value);
    select.onchange=()=>changed(select.selectedIndex);
    return select;
  }
  function connectStates(select) {
    // Pointer capture for canvas panning can retarget a click, so save
    // the original state and distinguish taps from drags.
    let target;
    surface.addEventListener("pointerdown", e=>{
      const id=e.target.closest(".state")?.id;
      target=id&&[Number(id.slice(1)),e.clientX,e.clientY];
    },{signal:showSteps.events.signal});
    surface.addEventListener("pointerup", e=>{
      if(target && Math.hypot(e.clientX-target[1],e.clientY-target[2])<5) select(target[0]);
    },{signal:showSteps.events.signal});
  }
  showSteps.events=new AbortController();
  if (key==="nfa") {
    $("machine").textContent="ε-NFA";
    graph.drawNfa(nfa);
    title("Thompson construction","Each operation builds or joins fragments. An ε-edge lets the NFA move without reading a symbol.");
    const names={literal:"Symbol",concat:"Join",union:"Union",star:"Star","ε":"Empty string","∅":"Empty set"};
    el("p",body,"Select an operation to highlight what it adds to the finished NFA.");
    const select=buttons(fragments.length,"list fragments",(btn,i)=>{
      el("span",btn,String(i+1),"num");
      el("code",btn,fragments[i].text);
      el("span",btn,names[fragments[i].kind],"tag");
    },i=>{
      const f=fragments[i];
      const desc={
        literal:"Read one symbol on the edge between two new states.",
        "ε":"Connect two new states by ε so the fragment accepts the empty string.",
        "∅":"Leave the entry and exit disconnected. No string can reach the exit.",
        concat:"Link the first fragment’s exit to the next fragment’s entry by ε.",
        union:"Branch by ε into either fragment. Both exits lead to the new exit.",
        star:"Use ε to skip the fragment or enter it. From its exit, repeat it or leave."
      };
      detail.replaceChildren();
      el("h3",detail,`Operation ${i+1} of ${fragments.length} · ${names[f.kind]}`);
      el("p",detail,desc[f.kind]);
      if(f.children.length)el("p",detail,"Uses "+(f.children.length>1?"operations ":"operation ")+f.children.map(j=>j+1).join(" and ")+".");
      values(detail,"Fragment entry / exit",nfaName(f.start)+" / "+nfaName(f.end));
      if(f.edges.length){
        el("div",detail,"Added edges","caption");
        const edges=el("div",detail,"","set");
        f.edges.forEach(({from,to,symbol})=>el("div",edges,`${nfaName(from)} — ${symbol===null?"ε":symbolName(symbol)} → ${nfaName(to)}`));
      }
      const pairs=f.edges.map(e=>[e.from,e.to]);
      graph.mark(f.states.length?f.states:pairs.flat(),pairs);
    });
    const detail=el("div",body,"","detail");
    select(0);
    connectStates(n=>select(fragments.findIndex(f=>f.states.includes(n))));
    next("Build DFA",()=>setStage("dfa"));
    return nfa.states.length;
  }
  if (key==="dfa") {
    $("machine").textContent="DFA";
    graph.draw(dfa);
    title("Subset construction","Each DFA state represents a set of NFA states. The ε-closure includes the starting set and every state reachable by ε-edges alone.");
    el("h3",body,"Select a DFA state");
    let symbolIndex=0;
    const select=buttons(subsets.length,"chips",(btn,i)=>{
      if(!i) btn.append(icon("start"));
      if(dfa.accepting[i])btn.append(icon("accept"));
      btn.append(stateName(i));
    },i=>{
      detail.replaceChildren();
      const members=subsets[i], name=stateName(i);
      values(detail,i?"NFA states in "+name:`Start · ε-closure({${nfaName(nfa.start)}})`,name+" = "+set(members));
      el("p",detail,!members.length?"This empty subset is a rejecting trap.":dfa.accepting[i]?
        `Accepting. It contains ${nfaName(nfa.end)}, the NFA’s accepting state.`:
        `Nonaccepting. It does not contain ${nfaName(nfa.end)}.`);
      if(!dfa.alphabet.length) {
        el("p",detail,"The alphabet is empty, so there are no symbol transitions.");
        graph.mark([i]);return;
      }
      const choice=picker(detail,"Read symbol",dfa.alphabet.map(symbolName),j=>{
        symbolIndex=j;
        const symbol=dfa.alphabet[j], dest=dfa.transitions[i][j];
        const moved=[...new Set(members.filter(n=>nfa.states[n].symbol===symbol).map(n=>nfa.states[n].target))].sort((a,b)=>a-b);
        result.replaceChildren();
        values(result,"Follow "+symbolName(symbol)+"-edges",set(moved));
        values(result,"Take the ε-closure",set(subsets[dest])+" = "+stateName(dest));
        const follow=el("button",result,"Inspect "+stateName(dest),"secondary");
        follow.onclick=()=>select(dest);
        graph.mark([i],[[i,dest]]);
      });
      const result=el("div",detail);
      choice.selectedIndex=symbolIndex;choice.onchange();
    });
    const detail=el("div",body,"","detail");
    select(0);connectStates(select);
    next("Minimize DFA",()=>setStage("min"));
    return subsets.length;
  }
  $("machine").textContent="Minimal DFA";
  graph.draw(minimal);
  title("State minimization","States can merge if every possible continuation gives the same accept or reject result. Each group becomes one state in the diagram.");
  const count=subsets.length-groups.length;
  el("h3",body,count?`${subsets.length} states reduced to ${groups.length}`:"No states merged");
  const heads=el("div",body,"","mergeHead");
  el("span",heads,"Original DFA");el("span",heads,"Minimal DFA");
  const select=buttons(groups.length,"list groups",(btn,i)=>{
    el("code",btn,set(groups[i],stateName));
    if(groups[i].length>1)el("span",btn,"Merged","tag");
    el("code",btn,stateName(i));
  },i=>{
    detail.replaceChildren();
    graph.mark([i]);
    const multiple=groups[i].length>1;
    el("p",detail,multiple?
      `These original states are all ${minimal.accepting[i]?"accepting":"nonaccepting"}. For each symbol, they lead to the same destination group.`:
      `Original ${stateName(groups[i][0])} stays separate${groups[i][0]===i?".":" and is renamed "+stateName(i)+"."}`);
    if(!dfa.alphabet.length)return;
    const choice=picker(detail,"Check symbol",dfa.alphabet.map(symbolName),j=>{
      dest.replaceChildren();
      const label=symbolName(dfa.alphabet[j]);
      const to=minimal.transitions[i][j];
      const transition=(from,to)=>`${stateName(from)} — ${label} → ${stateName(to)}`;
      values(dest,"Original transitions",groups[i].map(q=>transition(q,dfa.transitions[q][j])).join("\n"));
      values(dest,"Minimal DFA transition",transition(i,to));
      graph.mark([i],[[i,to]]);
    });
    const dest=el("div",detail);
    choice.onchange();
  });
  const detail=el("div",body,"","detail");
  select(Math.max(0,groups.findIndex(g=>g.length>1)));connectStates(select);
  const rounds=el("details",body);
  el("summary",rounds,"How the groups split");
  const choice=picker(rounds,"Round",partitions.map((p,k)=>String(k+1)+" / "+partitions.length),k=>{
    blocks.replaceChildren();
    el("p",blocks,k?"Split groups when some symbol sends their members to different groups from the previous round.":"Separate accepting states from nonaccepting states.");
    const list=el("div",blocks,"","set");
    for(const block of partitions[k])el("div",list,set(block,stateName));
    if(k===partitions.length-1)el("p",blocks,"No further split is possible. These are the final groups.");
  });
  const blocks=el("div",rounds);
  choice.onchange();
  next("Test minimal DFA",()=>{min.checked=true;$("quick").click();word.focus();});
  return groups.length;
}

