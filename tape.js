"use strict";

const tapeView = (() => {
  const $=id=>document.getElementById(id);
  const track=$("tape"), viewport=$("tapeViewport"), slider=$("timeline");
  const play=$("tmPlay"), table=$("rules"), states=$("tmStates");
  let session,timer;
  const node=(tag,text="",cls="")=>{
    const n=document.createElement(tag);
    n.textContent=text;
    if(cls)n.className=cls;
    return n;
  };
  function pause() {
    clearInterval(timer);
    timer=null;
    play.replaceChildren(icon("play"),"Play");
  }
  function clear() {
    pause();session=null;
    track.replaceChildren();
    $("tapePanel").hidden=true;
    states.querySelector(".active")?.classList.remove("active");
  }
  function rules(m) {
    table.replaceChildren();
    const heading=table.createTHead().insertRow();
    for(const name of ["From","Read → write, move","To"]) {
      const th=node("th",name);th.scope="col";heading.append(th);
    }
    const body=table.createTBody();
    for(const r of m.rules) {
      const row=body.insertRow();
      const label=symbolName(r.read)+" → "+symbolName(r.write)+", "+r.move;
      for(const value of [m.names[r.from],label,m.names[r.to]])row.insertCell().textContent=value;
    }
    $("moves").scrollTo(0,0);
    states.replaceChildren(...m.names.map((name,i)=>{
      const item=node("div");
      item.append(node("code",name,i===m.end?"final":i===m.reject?"reject":""),
                  node("span",m.labels[i]));
      return item;
    }));
    $("markTitle").hidden=$("tmMarks").hidden=!m.marks.length;
    $("tmMarks").replaceChildren(...m.marks.map(({symbol,marker})=>node("code",symbol+" → "+marker)));
  }
  function reveal(item,container,margin=0) {
    const r=item.getBoundingClientRect(),box=container.getBoundingClientRect();
    if(r.top<box.top+margin)container.scrollTop+=r.top-box.top-margin;
    else if(r.bottom>box.bottom)container.scrollTop+=r.bottom-box.bottom+1;
  }

  // Materialize only visible cells. The tape can extend to either side of 0.
  function paint() {
    if(!session || !viewport.clientWidth)return;
    const {m,data,initial,lo,hi,width,trace,step}=session;
    const head=trace[step].head;
    const left=lo+Math.floor(viewport.scrollLeft/width);
    const last=Math.min(hi,left+Math.ceil(viewport.clientWidth/width)+1);
    const cells=document.createDocumentFragment();
    for(let i=Math.max(lo,left-1);i<=last;i++) {
      const ch=data.get(i)??m.blank;
      const cell=node("div","","tCell");
      cell.dataset.cell=i;
      cell.style.left=(i-lo)*width+"px";
      cell.style.width=width+"px";
      if(ch===m.blank)cell.classList.add("blank");
      if(ch!==(initial[i]??m.blank))cell.classList.add("changed");
      if(i===head)cell.classList.add("head");
      cell.setAttribute("aria-label",`Cell ${i}, ${ch===m.blank?"blank":ch}${i===head?", head":""}`);
      cell.append(node("span",symbolName(ch)),node("small",String(i)));
      cells.append(cell);
    }
    track.replaceChildren(cells);
  }
  function showHead() {
    if(!session)return;
    const {width,lo,trace,step}=session;
    const left=(trace[step].head-lo)*width;
    const scroll=viewport.scrollLeft;
    if(left<scroll+width) viewport.scrollLeft=left-width;
    else if(left+2*width>scroll+viewport.clientWidth)viewport.scrollLeft=left+2*width-viewport.clientWidth;
    paint();
  }
  function layout() {
    if(!session || !viewport.clientWidth)return;
    const {min,max}=session, view=viewport.clientWidth;
    const width=Math.max(Math.abs(min),max)>9999?54:view<420?36:46;
    const extra=Math.max(2,Math.floor(view/width)-(max-min+1));
    const lo=min-Math.floor(extra/2), hi=max+Math.ceil(extra/2);
    Object.assign(session,{width,lo,hi});
    track.style.width=(hi-lo+1)*width+"px";
    showHead();
  }
  new ResizeObserver(layout).observe(viewport);
  viewport.onscroll=paint;
  $("headState").onclick=showHead;
  function visit(to) {
    if(!session)return;
    const {trace,m,data}=session;
    const last=trace.length-1;
    to=Math.max(0,Math.min(last,to));
    // Replay writes forwards and undo them with the rule's read symbol
    // backwards. No full tape copies are needed, even on long runs.
    const put=(cell,ch)=>ch===m.blank?data.delete(cell):data.set(cell,ch);
    for(let i=session.step;i<to;i++)put(trace[i].head,m.rules[trace[i+1].rule].write);
    for(let i=session.step;i>to;i--)put(trace[i-1].head,m.rules[trace[i].rule].read);
    session.step=to;
    const {state,head,rule}=trace[to];
    $("headState").textContent=m.names[state]+" · Head at "+head;
    $("tmStep").textContent=`Step ${to} / ${last}`;
    slider.value=to;
    $("tmBack").disabled=to===0;
    $("tmNext").disabled=to===last;
    if(to===last)pause();
    table.querySelector(".current")?.classList.remove("current");
    let action="Start in "+m.names[state]+" at cell 0.";
    if(rule!=null) {
      const row=table.tBodies[0].rows[rule];row.classList.add("current");
      reveal(row,$("moves"),table.tHead.getBoundingClientRect().height+1);
      const r=m.rules[rule];
      const move={L:"Move left",R:"Move right",S:"Stay in place"}[r.move];
      const write=r.write===r.read?"Leave it unchanged.":"Write "+symbolName(r.write)+".";
      action=`Read ${symbolName(r.read)} at cell ${trace[to-1].head}. ${write} ${move}.`;
    }
    if(to===last) action+=" "+{accepted:"Accepted.",rejected:"Rejected.",limit:"Step limit reached."}[session.status];
    $("tmAction").textContent=action;
    states.querySelector(".active")?.classList.remove("active");
    const row=states.children[state];
    row.classList.add("active");reveal(row,states);
    graph.tmStep(state,rule);
    showHead();
  }
  function jump(to) {pause();visit(to);}
  slider.oninput=()=>jump(Number(slider.value));
  $("tmBack").onclick=()=>jump(session.step-1);
  $("tmNext").onclick=()=>jump(session.step+1);
  play.onclick=()=>{
    if(timer){pause();return;}
    if(session.step===session.trace.length-1)visit(0);
    play.replaceChildren(icon("pause"),"Pause");
    timer=setInterval(()=>visit(session.step+1),600);
  };
  $("tapePanel").onkeydown=e=>{
    if(!session||e.target===slider)return;
    const target={ArrowLeft:session.step-1,ArrowRight:session.step+1,Home:0,End:session.trace.length-1}[e.key];
    if(target!=null){e.preventDefault();jump(target);}
  };
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&timer)pause();});
  function test(m,word) {
    const {trace,reason,status}=TM.run(m,word);
    const ok=status==="accepted", verdict=$("verdict");
    verdict.className=ok?"":status==="limit"?"limited":"bad";
    verdict.append(status==="limit"?"Inconclusive":icon(ok?"check":"x"));
    if(status!=="limit")verdict.append(ok?"Accepted":"Rejected");
    $("testHint").textContent=ok?(word?"":"Tested the empty string (ε)."):reason;
    const initial=[...word];
    let min=0,max=Math.max(0,initial.length-1);
    for(const frame of trace) {
      min=Math.min(min,frame.head);max=Math.max(max,frame.head);
    }
    session={m,initial,min,max,trace,step:0,status,data:new Map(initial.entries())};
    $("tapePanel").hidden=false;
    slider.max=trace.length-1;
    slider.disabled=play.disabled=trace.length===1;
    viewport.scrollLeft=0;layout();visit(0);
  }
  return {clear,rules,test,pause};
})();

