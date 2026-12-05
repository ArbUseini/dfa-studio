/* Local, heuristic diagram reader. All measurements use source-canvas pixels.
   These are editable suggestions, not an authoritative transcription. */
(() => {
  "use strict";
  const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const median = xs => xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
  const tau=Math.PI*2, rays=180;
  const cos=Array.from({length:rays},(_,i)=>Math.cos(i*tau/rays));
  const sin=Array.from({length:rays},(_,i)=>Math.sin(i*tau/rays));

  function mask(canvas) {
    const {width:w,height:h}=canvas;
    const {data}=canvas.getContext("2d").getImageData(0,0,w,h);
    const gray=new Uint8Array(w*h), ink=new Uint8Array(w*h);
    let dark=0;
    for(let p=0,i=0;p<gray.length;p++,i+=4){
      const v=.3*data[i]+.54*data[i+1]+.16*data[i+2];
      gray[p]=255-(255-v)*data[i+3]/255;
      if(gray[p]<92) dark++;
    }
    if(dark>.65*w*h) for(let p=0;p<gray.length;p++) gray[p]=255-gray[p];
    // Interpolate the paper brightness from nearby tiles to handle shadows.
    const side=40, cols=Math.ceil(w/side), rows=Math.ceil(h/side), levels=[];
    for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
      const hist=new Uint16Array(256);
      let count=0;
      for(let y=j*side;y<(j+1)*side && y<h;y+=2)
        for(let x=i*side;x<(i+1)*side && x<w;x+=2) {hist[gray[y*w+x]]++;count++;}
      let t=0,sum=0;
      while(sum<count*.78) sum+=hist[t++];
      levels.push(t-1);
    }
    let area=0,perimeter=0;
    for(let y=1,p=w+1;y<h-1;y++,p+=2){
      const b=Math.max(0,y/side-.5), j=Math.floor(b)*cols, v=b%1;
      const k=Math.min(j+cols,(rows-1)*cols);
      for(let x=1;x<w-1;x++,p++){
        const a=Math.max(0,x/side-.5), i=Math.floor(a), u=a%1, n=Math.min(i+1,cols-1);
        const paper=(1-v)*((1-u)*levels[j+i]+u*levels[j+n])+v*((1-u)*levels[k+i]+u*levels[k+n]);
        ink[p]=gray[p] < paper*.81-10;
        area+=ink[p];perimeter+=(ink[p]^ink[p-1])+(ink[p]^ink[p-w]);
      }
    }
    return {w,h,ink,stroke:Math.max(1,Math.min(10,2.45*area/(perimeter||1)))};
  }

  // Square dilation in two linear passes. Used only to bridge gaps in outlines.
  function dilate(src,w,h,r) {
    if(!r) return src;
    const out=new Uint8Array(src.length), tmp=new Uint8Array(src.length);
    for(let y=1;y<h-1;y++) {
      let last=-r*2-1;
      for(let x=0;x<w+r;x++){
        if(x<w && src[y*w+x]) last=x;
        if(x>r && x<w+r-1 && x-last<=2*r) tmp[y*w+x-r]=1;
      }
    }
    for(let x=1;x<w-1;x++) {
      let last=-r*2-1;
      for(let y=0;y<h+r;y++) {
        if(y<h && tmp[y*w+x]) last=y;
        if(y>r && y<h+r-1 && y-last<=2*r) out[(y-r)*w+x]=1;
      }
    }
    return out;
  }

  function components(a,w,h,on,visit) {
    const seen=new Uint8Array(a.length), q=new Int32Array(a.length);
    const steps=on?[-w-1,-w,-w+1,-1,1,w-1,w,w+1]:[-w,-1,1,w];
    for(let i=0;i<w;i++) seen[i]=seen[a.length-1-i]=1;
    for(let i=0;i<h;i++) seen[w*i]=seen[w*i+w-1]=1;
    for(let p=0;p<a.length;p++){
      if(a[p]!==on || seen[p]) continue;
      let length=1,x0=w,x1=0,y0=h,y1=0;
      seen[p]=1;q[0]=p;
      for(let i=0;i<length;i++){
        const f=q[i],x=f%w,y=(f-x)/w;
        if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
        for(const delta of steps) {
          const n=f+delta;
          if(!seen[n] && a[n]===on){seen[n]=1;q[length++]=n;}
        }
      }
      if(length>=4)visit({x:(x0+x1)/2,y:(y0+y1)/2,x0,x1,y0,y1,
        width:x1-x0+1,height:y1-y0+1,pixels:q.subarray(0,length)});
    }
  }

  // Verify that an enclosed region is round by sampling ink along 180 rays.
  // A second, consistently offset stroke indicates an accepting state.
  function circle(img,box,gap) {
    const {w,ink,stroke}=img,{x,y}=box;
    const rx=box.width/2+gap+stroke/2, ry=box.height/2+gap+stroke/2;
    const r=(rx+ry)/2;
    const first=[], next=[],prev=[], lengths=[];
    let hits=0,error=0,outer=0,inner=0;
    for(let i=0;i<rays;i++) {
      const length=1/Math.hypot(cos[i]/rx,sin[i]/ry);
      lengths[i]=length;
      const segments=[];
      let low;
      for(let t=Math.floor(.63*length);t<1.37*length+stroke+2;t+=.75) {
        const px=Math.round(x+t*cos[i]);
        const drawn=px>=0 && px<w && ink[px+w*Math.round(y+t*sin[i])];
        if(drawn && low==null) low=t;
        if(!drawn && low!=null) {
          if(t-low<Math.max(2.8*stroke,.16*r))
            segments.push({middle:(low+t-.75)/2,high:t});
          low=null;
        }
      }
      let best=-1,d=.18*length;
      segments.forEach((s,j)=>{
        const offset=Math.abs(s.middle-length);
        if(offset<d){best=j;d=offset;}
      });
      if(best<0)continue;
      hits++;error+=d/length;
      first[i]=segments[best];
      const nearby=s=>s && Math.abs(s.middle-first[i].middle)<.34*length;
      if(nearby(segments[best+1])) {next[i]=segments[best+1];outer++;}
      if(nearby(segments[best-1])) {prev[i]=segments[best-1];inner++;}
    }
    if(hits<.85*rays || error/hits>.077) return null;
    const final=outer+inner>.65*rays;
    const actual=first.map((s,i)=>final && next[i] && !prev[i] ? next[i] : s);
    const scale=median(actual.flatMap((s,i)=>s?[s.middle/lengths[i]]:[]));
    const rim=lengths.map((len,i)=>{
      const sample=[];
      for(let j=-3;j<=3;j++) {
        const segment=actual[(i+j+rays)%rays];
        if(segment) sample.push(segment.high);
      }
      return sample.length ? median(sample) : len*scale+stroke/2;
    });
    let inside=0;
    for(let yy=Math.ceil(y-.48*ry);yy<=y+.48*ry;yy++)
      for(let xx=Math.ceil(x-.48*rx);xx<=x+.48*rx;xx++)inside+=ink[xx+w*yy];
    const named=inside>=Math.max(3,stroke*stroke*1.5);
    return {x,y,r:r*scale,final,rim,named,
      score:hits/rays-error/hits+(named?.4:0)+(final?.24:0)};
  }

  function states(img) {
    const {w,h,ink,stroke}=img, found=[];
    const minR=Math.max(9,2.7*stroke,Math.min(w,h)/80);
    for(const gap of new Set([0,1,Math.max(3,Math.round(stroke*1.6))])){
      components(dilate(ink,w,h,gap),w,h,0,box=>{
        const {width:a,height:b,x0,y0,x1,y1,pixels}=box;
        if(x0===1 || y0===1 || x1===w-2 || y1===h-2 ||
          a/b<.72 || a/b>1.39 || Math.min(a,b)/2+gap<minR ||
          pixels.length<.35*a*b || pixels.length>.89*a*b) return;
        if(found.length>300)return;
        const s=circle(img,box,gap);
        if(s)found.push(s);
      });
    }
    found.sort((a,b)=>b.score-a.score || b.r-a.r);
    const selected=[];
    for(const s of found) if(!selected.some(t=>dist(t,s)<.88*(t.r+s.r))) selected.push(s);
    const named=selected.filter(s=>s.named || s.final);
    const typical=median((named.length?named:selected).map(s=>s.r));
    // Self-loop arcs can enclose a nearly circular blank area touching
    // the much larger, named state. Don't turn that area into a state.
    const result=selected.filter(s=>s.r>=typical*.54 && s.r<=typical*1.85 &&
      (s.final || s.named || !selected.some(t=>t.r>s.r*1.08 && dist(s,t)<1.11*(s.r+t.r)))).slice(0,50);
    // Stable reading order, allowing small height differences on the same row.
    result.sort((a,b)=>a.y-b.y);
    for(let i=0;i<result.length;) {
      let end=i+1;
      while(end<result.length && result[end].y-result[i].y<typical*.92)end++;
      result.splice(i,end-i,...result.slice(i,end).sort((a,b)=>a.x-b.x));
      i=end;
    }
    return result;
  }

  function bearing(dx,dy) {
    return Math.round(rays*(1+Math.atan2(dy,dx)/tau))%rays;
  }
  function strokes(img,states) {
    const {ink,w,h,stroke}=img;
    const radius=median(states.map(s=>s.r));
    const near=new Int16Array(w*h), offset=new Float32Array(w*h);
    // Remove state names and outlines with an angular mask, preserving
    // nearby arrowheads. Tag the remaining contacts for each stroke.
    states.forEach((s,id)=>{
      const extent=Math.max(...s.rim)+s.r*.33+2;
      for(let y=Math.max(0,Math.floor(s.y-extent));y<Math.min(h,s.y+extent);y++)
        for(let x=Math.max(0,Math.floor(s.x-extent));x<Math.min(w,s.x+extent);x++){
          const p=y*w+x;
          if(!ink[p])continue;
          const dx=x-s.x,dy=y-s.y,d=Math.hypot(dx,dy)-s.rim[bearing(dx,dy)];
          if(d<Math.max(1,stroke*.48)) {ink[p]=0;continue;}
          if(d<s.r*.33+2 && (!near[p] || d<offset[p])) {
            near[p]=id+1;offset[p]=d;
          }
        }
    });
    const paths=[], glyphs=[];
    components(ink,w,h,1,c=>{
      if(paths.length+glyphs.length>1600 || c.pixels.length>ink.length*.15)return;
      const span=Math.max(c.width,c.height);
      if(span<Math.max(4,radius*.13))return;
      const contacts=[];
      for(const p of c.pixels) {
        if(!near[p]) continue;
        const i=near[p]-1, s=states[i], x=p%w,y=(p-x)/w;
        const point={i,x,y,d:offset[p]};
        const old=contacts.find(a=>a.i===i && dist(point,a)<.5*s.r);
        if(!old)contacts.push(point);
        else if(point.d<old.d)Object.assign(old,point);
        if(contacts.length>16)return;
      }
      let ends=contacts.filter(a=>a.d<=Math.max(.12*states[a.i].r,2*stroke));
      if(ends.length<2 && span>.83*radius) {
        ends=contacts.filter(a=>a.d<=.3*states[a.i].r && !ends.some(b=>b.i===a.i && b!==a && dist(a,b)<.65*radius));
      }
      if(ends.length>2)return;
      if(span<radius*.32 || !ends.length || (span<.7*radius && ends.length===1 && ends[0].d>stroke*1.7)) {
        if(c.width<=radius && c.height<=radius && c.height>=Math.max(4,radius*.14) &&
          c.width<c.height*1.55 && c.pixels.length>4) glyphs.push({...c,pixels:c.pixels.slice()});
        return;
      }
      const points=Array.from(c.pixels,p=>({x:p%w,y:Math.floor(p/w)}));
      // The extra ink in an open or filled arrowhead distinguishes it
      // from the plain line that leaves the source state.
      for(const end of ends) {
        const reach=Math.max(4*stroke,.41*radius);
        let area=0;
        for(const p of points)if(dist(end,p)<reach)area++;
        end.weight=area/(reach*stroke);
      }
      paths.push({points,ends});
    });
    return {paths,glyphs,radius,stroke};
  }

  function extend(single,radius,stroke) {
    const end=single.ends[0],{points}=single;
    let tip=end,max=0;
    for(const p of points) {
      const d=dist(p,end);
      if(d>max){max=d;tip=p;}
    }
    let dx=0,dy=0;
    for(const p of points) {
      const d=dist(p,tip);
      if(d<Math.max(.55*radius,5*stroke) && d>stroke) {dx+=tip.x-p.x;dy+=tip.y-p.y;}
    }
    const mag=Math.hypot(dx,dy)||1;
    Object.assign(single,{tip,dx:dx/mag,dy:dy/mag,span:max});
  }

  function arrows({paths,radius,stroke},states) {
    const singles=paths.filter(p=>p.ends.length===1);
    singles.forEach(p=>extend(p,radius,stroke));
    // Rejoin arcs interrupted by a printed label or a pen lift when both
    // segments face the same gap. Never connect solely by state proximity.
    const pairs=[];
    for(let i=0;i<singles.length;i++)for(let j=i+1;j<singles.length;j++){
      const a=singles[i],b=singles[j],d=dist(a.tip,b.tip);
      if(d>1.45*radius || Math.min(a.span,b.span)<radius*.32)continue;
      const dx=(b.tip.x-a.tip.x)/d,dy=(b.tip.y-a.tip.y)/d;
      if(dx*a.dx+dy*a.dy>.45 && dx*b.dx+dy*b.dy<-.45)
        pairs.push({a,b,d});
    }
    for(const {a,b} of pairs.sort((a,b)=>a.d-b.d)){
      if(a.ends.length!==1 || b.ends.length!==1)continue;
      a.ends.push(b.ends[0]);b.ends.length=0;
      a.points=a.points.concat(b.points);
    }
    let start=0,best=-Infinity;
    const edges=[];
    for(const path of paths) {
      const {points,ends}=path;
      if(ends.length===1) {
        const {i,weight}=ends[0], s=states[i], span=path.span;
        if(span<.36*radius || span>3.5*radius)continue;
        const radial=(dist(s,path.tip)-s.r)/span;
        if(radial>.55) {
          const score=Math.min(3,weight)+radial+.38*(path.tip.x<s.x)+.2*(path.tip.y<s.y);
          if(score>best){best=score;start=i;}
        }
      }
      if(ends.length!==2) continue;
      const [a,b]=ends.sort((a,b)=>Math.abs(a.weight-b.weight)<.22?a.i-b.i:a.weight-b.weight);
      if(a.i===b.i && (dist(a,b)<radius*.42 || points.length<radius*stroke*.95))continue;
      const sample=[];
      for(let j=0;j<points.length;j+=Math.ceil(points.length/260))sample.push(points[j]);
      edges.push({from:a.i,to:b.i,a,b,sample,symbols:[]});
    }
    if(best===-Infinity)states.forEach((s,i)=>{if(s.x<states[start].x)start=i;});
    return {start,edges:edges.slice(0,180)};
  }

  // Compare low-resolution, size-independent ink maps. Blurring the bins
  // slightly makes the score tolerant of small shifts and pen thickness.
  function features(box,w) {
    const {pixels,x0,y0,width,height}=box;
    const bins=new Float32Array(12*16);
    for(const p of pixels) {
      const u=.5+(p%w-x0+.5)*10/width;
      const v=.5+(Math.floor(p/w)-y0+.5)*14/height;
      const i=Math.floor(v)*12+Math.floor(u), dx=u%1,dy=v%1;
      bins[i]+=(1-dx)*(1-dy); bins[i+1]+=dx*(1-dy);
      bins[i+12]+=(1-dx)*dy;bins[i+13]+=dx*dy;
    }
    const shape=bins.map((a,i)=>2*a+(bins[i-1]||0)+(bins[i+1]||0)+(bins[i-12]||0)+(bins[i+12]||0));
    const length=Math.sqrt(shape.reduce((s,a)=>s+a*a,0))||1;
    return {shape:shape.map(x=>x/length),ratio:Math.log(width/height)};
  }

  function templates(alphabet) {
    const side=64;
    const canvas=typeof OffscreenCanvas==="function" ? new OffscreenCanvas(side,side) :
      Object.assign(document.createElement("canvas"),{width:side,height:side});
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    const list=[];
    const symbols=new Set(["a","b","c","0","1","ε",",",...alphabet.slice(0,20)]);
    function remember(ch){
      const {data}=ctx.getImageData(0,0,side,side);
      const pixels=[];
      let x0=side,y0=side,x1=0,y1=0;
      for(let i=0;i<data.length;i+=4) if(data[i+3]>96){
        const p=i/4, x=p%side,y=(p-x)/side;
        pixels.push(p);
        x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      }
      if(pixels.length)list.push({ch,...features({pixels,x0,y0,width:x1-x0+1,height:y1-y0+1},side)});
      ctx.clearRect(0,0,side,side);
    }
    for(const ch of symbols) {
      if(!ch || !ch.trim())continue;
      for(const family of ["sans-serif","serif","monospace","Comic Sans MS"]) {
        for(const style of ["normal","italic","bold"]){
          ctx.font=style+" 43px "+family;
          ctx.fillText(ch,7,45);
          remember(ch);
        }
      }
    }
    // Common handwritten shapes, including a single-storey 'a' and '1'
    // with or without a flag. Stroke widths vary with image resolution.
    ctx.lineCap="round";
    for(const thick of [3,7]){
      ctx.lineWidth=thick;
      for(const ch of ["a","b","0","1","ε"]){
        ctx.beginPath();
        if(ch==="a"){ctx.ellipse(25,32,12,15,0,0,tau);ctx.moveTo(37,18);ctx.lineTo(37,47);}
        if(ch==="b"){ctx.ellipse(25,36,11,13,0,0,tau);ctx.moveTo(14,10);ctx.lineTo(14,47);}
        if(ch==="0")ctx.ellipse(27,30,12,18,0,0,tau);
        if(ch==="1"){ctx.moveTo(27,15);ctx.lineTo(27,48);}
        if(ch==="ε"){
          ctx.moveTo(38,18);ctx.bezierCurveTo(12,8,11,32,30,31);
          ctx.bezierCurveTo(10,29,10,52,37,44);
        }
        ctx.stroke();remember(ch);
      }
    }
    return list;
  }

  function readGlyph(box,w,list) {
    const {shape,ratio}=features(box,w);
    let best=.74, char="";
    for(const ref of list) {
      const difference=Math.abs(ratio-ref.ratio);
      if(difference>.85)continue;
      let sim=-.082*difference;
      for(let j=0;j<shape.length;j++)sim+=shape[j]*ref.shape[j];
      if(sim>best){best=sim;char=ref.ch;}
    }
    return char;
  }

  function associate(img,{glyphs,radius},edges,alphabet) {
    if(!edges.length || !glyphs.length)return;
    const list=templates(alphabet);
    // Favor the body of a stroke over the arrowhead or the state boundary.
    glyphs.sort((g,h)=>h.pixels.length-g.pixels.length);
    for(const g of glyphs.slice(0,550)){
      let score=.95*radius,chosen;
      for(const edge of edges){
        let d=Infinity;
        for(const p of edge.sample)d=Math.min(d,(p.x-g.x)**2+(p.y-g.y)**2);
        d=Math.sqrt(d)+.35*Math.max(0,.67*radius-Math.min(dist(edge.a,g),dist(edge.b,g)));
        if(d<score){score=d;chosen=edge;}
      }
      if(!chosen)continue;
      const ch=readGlyph(g,img.w,list);
      if(ch && ch!=="," && !chosen.symbols.includes(ch))chosen.symbols.push(ch);
    }
  }

  function detect(canvas,alphabet=[]) {
    const img=mask(canvas),nodes=states(img);
    if(!nodes.length)return {states:[],start:0,edges:[]};
    const parts=strokes(img,nodes);
    const {edges,start}=arrows(parts,nodes);
    associate(img,parts,edges,alphabet);
    const result=[];
    for(const {from,to,symbols} of edges){
      if(!symbols.length)result.push({from,to,symbol:""});
      else for(const ch of symbols)result.push({from,to,symbol:ch==="ε"?null:ch});
    }
    return {states:nodes.map(({x,y,r,final})=>({x,y,r,final})),start,edges:result};
  }
  globalThis.Photo={detect};
})();
