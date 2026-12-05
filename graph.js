"use strict";

function stateName(n) {
  return "q" + String(n).replace(/\d/g, d => "₀₁₂₃₄₅₆₇₈₉"[d]);
}
function nfaName(n) {
  return "n" + stateName(n).slice(1);
}

function symbolName(ch) {
  if (ch === " ") return "␣";
  if (ch === "ε" || ch === "∅" || ch === "," || ch === "\\") return "\\" + ch;
  if (/[\p{C}\s]/u.test(ch)) return "U+" + ch.codePointAt(0).toString(16).toUpperCase();
  return ch;
}

const graph = (() => {
  const el = id => document.getElementById(id);
  const panel = el("surface"), message = el("drawingStatus");
  const blue = "#5080af", line = "#343e47", green = "#498047";
  const namespace = "http://www.w3.org/2000/svg";
  let svg, worker, timeout, generation = 0, x = 0, y = 0, size = 1, base = 1, drag, step;
  let prefix, start;
  function add(parent,tag,attrs) {
    const e = document.createElementNS(namespace, tag);
    for (const [k,v] of Object.entries(attrs)) e.setAttribute(k,v);
    parent?.appendChild(e);
    return e;
  }
  function node(parent, id, x,y, r, final) {
    const stroke = final ? green : blue;
    const name = prefix==="n" ? nfaName(id) : stateName(id);
    const n = add(parent,"g",{class:"state",id:prefix+id});
    add(n,"title",{}).textContent = name+(id===start?" · start":"")+(final?" · accepting":"");
    add(n,"circle",{cx:x,cy:y,r,stroke,"stroke-width":2,fill:final?"#d5e8d4":"#dae8fc"});
    if(final) add(n,"circle",{cx:x,cy:y,r:r-5,stroke,"stroke-width":1.5,fill:"none"});
    const fs = r * (id<10?.71:id<100?.6:.49);
    add(n,"text",{x,y:y+fs*.23,"font-size":fs,"text-anchor":"middle",fill:"#182736","font-weight":500}).textContent=name;
  }
  function label(parent, x, y, text) {
    const t = add(parent,"text",{x,y:y+5.5,"font-size":18,"text-anchor":"middle",fill:"#202b35","font-weight":500,
      stroke:"white","stroke-width":6,"stroke-linejoin":"round","paint-order":"stroke"});
    t.textContent=text;
  }
  function edgePainter(root) {
    return function (id, path, tx, ty, angle, ch, lx, ly) {
      const parent = add(root,"g",{id,class:"edge"});
      add(parent,"path",{d:path,fill:"none",stroke:line,"stroke-width":1.6});
      add(parent,"polygon",{transform:`translate(${tx} ${ty}) rotate(${angle})`,fill:line,points:"0,0 -11,-5 -11,5"});
      if (ch) label(parent,lx,ly,ch);
    };
  }
  // For this common three-state topology, nest the two return arcs below the
  // forward edges. The geometry is independent of the symbols and final set.
  function linearGraph(d) {
    if (JSON.stringify(d.transitions)!=="[[1,0],[1,2],[1,0]]") return null;
    const [a,b] = d.alphabet.map(symbolName);
    if(a.length>3 || b.length>3) return null;
    const root = add(null,"svg",{viewBox:"0 0 569 278"});
    const edge = edgePainter(root);
    edge("start","M14,114 H72",74,114,0);
    for (const [i,c] of [[0,110],[1,310]]) {
      edge("e"+i+"_"+i,`M${c-21},86 C${c-57},13 ${c+57},13 ${c+22},84`,c+21,86,116,i?a:b,c,18);
      edge("e"+i+"_"+(i+1),`M${c+33},114 H${c+162}`,c+164,114,0,i?b:a,c+100,98);
    }
    edge("e2_1","M483,136 C443,185 374,186 338,138",337,136,-128,a,410,174);
    edge("e2_0","M505,148 C475,286 155,286 116,150",115,149,-106,b,310,252);
    d.accepting.forEach((f,i)=>node(root,i,110+i*200,114,34,f));
    return root;
  }

  function outgoing(machine, from) {
    if (prefix==="q") return machine.transitions[from].map((to,i)=>[to,symbolName(machine.alphabet[i])]);
    const {epsilon, symbol, target}=machine.states[from];
    const edges=epsilon.map(to=>[to,"ε"]);
    if(symbol!==undefined) edges.push([target,symbolName(symbol)]);
    return edges;
  }

  // A starred two-way choice followed by a chain fits on two rows.
  // Use custom routing only for an exact match of the edge topology.
  function foldedNfa(nfa) {
    const count=nfa.states.length;
    if (count<8 || count>14 || start!==6) return null;
    const destinations=[[1],[5],[3],[5],[0,2],[4,7],[4,7]];
    const edges=nfa.states.map((s,i)=>outgoing(nfa,i));
    for(let i=0;i<count;i++) {
      const expected=destinations[i] || (i+1<count?[i+1]:[]);
      if(edges[i].length!==expected.length ||
        edges[i].some(([to,ch],j)=>to!==expected[j] || ch.length>2)) return null;
    }
    const root=add(null,"svg",{viewBox:`0 0 641 ${count>8?327:239}`});
    const edge=edgePainter(root);
    const coords=[[282,73],[387,73],[282,167],[387,167],[177,120],[492,120],[72,120],[597,120]];
    for(let i=8;i<count;i++) coords.push([597-105*(i-8),290]);
    edge("start","M8 120H43",44,120,0);
    edges.forEach((row,i)=>row.forEach(([j,ch])=>{
      const id=`e${i}_${j}`;
      if(i===5 && j===4) {
        edge(id,"M492 93V40 Q492 20 472 20 H197 Q177 20 177 40 V90",177,92,90,ch,334,20);
      } else if(i===6 && j===7) {
        edge(id,"M72 147 V199 Q72 219 92 219 H527 Q547 219 555 200 L583 147",584,145,-62,ch,334,219);
      } else {
        const [ax,ay]=coords[i], [bx,by]=coords[j];
        const a=Math.atan2(by-ay,bx-ax);
        const tx=bx-28*Math.cos(a),ty=by-28*Math.sin(a);
        edge(id,`M${ax} ${ay} L${tx} ${ty}`,tx,ty,a*180/Math.PI,ch,
          (ax+bx)/2+(ax===bx?14:0), (ay+by)/2+(ax===bx?0:-14));
      }
    }));
    coords.forEach(([cx,cy],i)=>node(root,i,cx,cy,27,i===nfa.end));
    return root;
  }

  function layout(d, version) {
    const isNfa=prefix==="n";
    const accepting=isNfa ? d.states.map((s,i)=>i===d.end) : d.accepting;
    const labels = new Map();
    const dot = [`digraph {
      graph [rankdir=LR, ranksep=${isNfa?.35:.84}, nodesep=0.5, bgcolor="transparent", pad=0.2]
      node [fixedsize=true, width=0.92, shape=circle, label=""]
      edge [arrowsize=0.88, penwidth=1.6, color="${line}", fontsize=19, fontname="Courier"]
      begin [shape=point, width=0, style=invis]
      begin -> ${prefix}${start}
    `];
    accepting.forEach((_, from) => {
      dot.push(`${prefix}${from} [id="v${from}"]`);
      const targets = new Map();
      outgoing(d,from).forEach(([dest,ch]) => {
        if (!targets.has(dest)) targets.set(dest,[]);
        targets.get(dest).push(ch);
      });
      targets.forEach((symbols,to) => {
        const id = `e${from}_${to}`;
        const lines=[];
        for (let j=0; j<symbols.length; j+=5) lines.push(symbols.slice(j,j+5).join(", "));
        labels.set(id,lines);
        // Only emit sizes into the layout engine. Insert all user text into
        // the finished SVG as text nodes so it cannot become DOT or XML.
        const space = lines.map(s=>"m".repeat(1+s.replace(/[^\x00-\xff]/gu,"mm").length)).join("\\n");
        dot.push(`${prefix}${from} -> ${prefix}${to} [id="${id}", label="${space}"]`);
      });
    });
    dot.push("}");
    const fail = () => {
      if (version !== generation) return;
      stop();
      message.textContent="Couldn’t draw this diagram. Try a smaller expression. The state details remain available.";
    };
    function receive(markup) {
      if (version !== generation) return;
      clearTimeout(timeout);
      try {
        const root=new DOMParser().parseFromString(markup,"image/svg+xml").documentElement;
        accepting.forEach((f,i)=>{
          const group=root.querySelector("#v"+i);
          const circle=group.querySelector("ellipse");
          const [cx,cy,rx]=["cx","cy","rx"].map(attr=>Number(circle.getAttribute(attr)));
          group.replaceChildren();
          node(group,i,cx,cy,rx,f);
        });
        for (const [id,lines] of labels) {
          const g=root.querySelector("#"+id);
          g.querySelectorAll("text").forEach((t,j)=>{
            label(g,Number(t.getAttribute("x")),Number(t.getAttribute("y"))-6,lines[j]);
            t.remove();
          });
        }
        show(root);
      } catch { fail(); }
    }
    message.textContent="Drawing diagram…";
    if (location.protocol==="file:") {
      // Local files cannot start workers in Chromium.
      if(labels.size>400) return fail();
      if(!window.localViz) window.localViz=new Promise((resolve,reject)=>{
        const script=document.createElement("script");
        script.src="viz-global.js";
        script.onload=()=>resolve(Viz.instance());
        script.onerror=reject;
        document.head.append(script);
      });
      window.localViz.then(v=>receive(v.renderString(dot.join("\n"),{format:"svg"}))).catch(fail);
      return;
    }
    try {
      worker = new Worker("layout.js");
      worker.onmessage=e=>{receive(e.data); if(version===generation) stop();};
      worker.onerror=fail;
      timeout=setTimeout(fail,15000);
      worker.postMessage(dot.join("\n"));
    } catch { fail(); }
  }

  function stop() {
    clearTimeout(timeout);
    worker?.terminate();
    worker=null;
  }
  function show(root) {
    svg=root;
    svg.setAttribute("font-family","Jet, Consolas, DejaVu Sans Mono, monospace");
    svg.setAttribute("role","img");
    svg.setAttribute("aria-label",`${prefix==="q"?"DFA":"NFA"} with start state ${prefix}${start}.`);
    add(svg,"style",{}).textContent=`
      .state.active circle{stroke:#d35c05}
      .state.active circle:first-of-type{stroke-width:4.5;fill:#ffe2b8}
      .edge.active path{stroke:#d35c05;stroke-width:3}
      .edge.active polygon{fill:#d35c05;stroke:#d35c05}
      .edge.active text{fill:#a33c00;font-weight:700}`;
    panel.replaceChildren(svg);
    message.textContent="";
    el("download").disabled=false;
    el("scale").parentElement.hidden=false;
    fit();
    if(step) mark(...step);
  }
  function update() {
    if(!svg) return;
    const rect=svg.viewBox.baseVal;
    svg.setAttribute("width",rect.width * size);
    svg.setAttribute("height",rect.height * size);
    svg.style.transform=`translate(${x}px,${y}px)`;
    el("scale").textContent=Math.round(100*size/base)+"%";
  }
  function fit() {
    if(!svg || !panel.clientWidth || !panel.clientHeight) return;
    const {width,height}=svg.viewBox.baseVal;
    base=size=Math.min(1.45,Math.max(1,panel.clientWidth-24)/width,Math.max(1,panel.clientHeight-30)/height);
    x=(panel.clientWidth-width*size)/2;
    y=(panel.clientHeight-height*size)/2;
    update();
  }
  function zoom(factor,cx=panel.clientWidth/2,cy=panel.clientHeight/2) {
    if(!svg) return;
    const next=Math.min(Math.max(base*0.4,size*factor),6);
    x=cx+(x-cx)*next/size;
    y=cy+(y-cy)*next/size;
    size=next;
    update();
  }
  function highlight(to,from) {
    mark(to==null?[]:[to], to==null || from==null ? [] : [[from,to]]);
  }
  function mark(states=[],edges=[]) {
    step=[states,edges];
    if (!svg) return;
    svg.querySelectorAll(".active").forEach(item=>item.classList.remove("active"));
    for(const i of states) svg.querySelector("#"+prefix+i)?.classList.add("active");
    for(const [from,to] of edges) svg.querySelector(`#e${from}_${to}`)?.classList.add("active");
    // Focus the selected states when panned or zoomed in. Keep the existing
    // scale unless the selection itself is larger than the viewport.
    const bounds=Array.from(svg.querySelectorAll(states.length?".state.active":".edge.active"),
      item=>item.getBoundingClientRect());
    const area=panel.getBoundingClientRect();
    if(!bounds.length || area.width<32 || area.height<32) return;
    const left=Math.min(...bounds.map(b=>b.left))-area.left;
    const right=Math.max(...bounds.map(b=>b.right))-area.left;
    const top=Math.min(...bounds.map(b=>b.top))-area.top;
    const bottom=Math.max(...bounds.map(b=>b.bottom))-area.top;
    if(left>=0 && top>=0 && right<=area.width && bottom<=area.height) return;
    const factor=Math.min(1, (area.width-24)/(right-left), (area.height-24)/(bottom-top));
    x=area.width/2+(x-(left+right)/2)*factor;
    y=area.height/2+(y-(top+bottom)/2)*factor;
    size*=factor;
    update();
  }
  new ResizeObserver(fit).observe(panel);
  el("zoomIn").onclick=()=>zoom(1.25);
  el("zoomOut").onclick=()=>zoom(.8);
  el("fit").onclick=fit;
  panel.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary) return;
    panel.setPointerCapture(e.pointerId);
    drag=[x-e.clientX,y-e.clientY,e.pointerId];
  };
  panel.onpointermove=e=>{
    if(!drag || drag[2]!==e.pointerId)return;
    x=drag[0]+e.clientX;y=drag[1]+e.clientY;update();
  };
  panel.onlostpointercapture=()=>{drag=null;};
  panel.addEventListener("wheel",e=>{
    if(!e.ctrlKey && !el("graphCard").classList.contains("big")) return;
    e.preventDefault();
    const rect=panel.getBoundingClientRect();
    zoom(e.deltaY>0?.9:1/.9,e.clientX-rect.left,e.clientY-rect.top);
  },{passive:false});
  el("download").onclick=()=>{
    const copy=svg.cloneNode(true);
    copy.removeAttribute("style");
    copy.setAttribute("width",svg.viewBox.baseVal.width);
    copy.setAttribute("height",svg.viewBox.baseVal.height);
    copy.querySelectorAll(".active").forEach(item=>item.classList.remove("active"));
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)],{type:"image/svg+xml"}));
    link.download=prefix==="n"?"nfa.svg":"dfa.svg";link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  function render(d,kind) {
    stop(); generation++;
    prefix=kind;
    svg=step=drag=null;
    message.textContent="";
    panel.replaceChildren();
    panel.setAttribute("aria-label",(kind==="q"?"DFA":"NFA")+" diagram. Drag to pan.");
    el("download").disabled=true;
    el("scale").parentElement.hidden=true;
    if (!d) return;
    start=kind==="q"?0:d.start;
    const custom=kind==="q"?linearGraph(d):foldedNfa(d);
    if (custom) show(custom);
    else layout(d,generation);
  }
  return {draw:d=>render(d,"q"), drawNfa:n=>render(n,"n"), highlight, mark};
})();

