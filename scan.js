"use strict";
// Only a resized, flattened raster is passed to the local detector.
const scan=(()=>{
  const $=id=>document.getElementById(id);
  const cam=$("cameraDialog"), video=$("video"), status=$("scanStatus");
  let stream,worker,serial=0,cancel;
  const stop=()=>{
    stream?.getTracks().forEach(t=>t.stop());
    stream=null; video.srcObject=null;
  };
  cam.onclose=stop;
  document.querySelectorAll(".closeDialog").forEach(btn=>btn.onclick=()=>btn.closest("dialog").close());
  document.addEventListener("visibilitychange",()=>{if(document.hidden && cam.open)cam.close();});
  function leave(){
    serial++;cancel?.();stop();
    if(cam.open)cam.close();
    if($("compare").disabled)status.textContent="Photo import canceled.";
    $("compare").disabled=false;
  }
  async function detect(canvas,alphabet) {
    if(typeof OffscreenCanvas==="undefined"||location.protocol==="file:"){
      if(!globalThis.Photo)await new Promise((resolve,reject)=>{
        const s=document.createElement("script");s.src="photo.js";
        s.onload=resolve;s.onerror=reject;document.head.append(s);
      });
      return Photo.detect(canvas,alphabet);
    }
    return new Promise(resolve=>{
      const copy=new OffscreenCanvas(canvas.width,canvas.height);
      // Contexts are not transferable. Send the bitmap separately.
      const pixels=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height);
      worker=new Worker("scan-worker.js");
      const timer=setTimeout(()=>cancel?.(),14000);
      const finish=result=>{
        clearTimeout(timer);worker.terminate();worker=cancel=null;resolve(result);
      };
      cancel=()=>finish(null);
      worker.onmessage=e=>finish(e.data);
      worker.onerror=()=>finish(null);
      worker.postMessage({canvas:copy,pixels,alphabet},[copy,pixels.data.buffer]);
    });
  }
  async function process(input) {
    cancel?.();
    const id=++serial;
    checkView.invalidate();
    $("compare").disabled=true;
    status.textContent="Looking for states and arrows…";
    let url;
    try{
      let img=input;
      if(input instanceof File) {
        if(input.size>24*1024*1024)throw new Error("Use an image smaller than 24 MB.");
        if(!/^image\/(png|jpeg|bmp|webp|heic|heif)$/i.test(input.type))
          throw new Error("Use a JPEG, PNG, BMP or WebP image.");
        img=new Image();url=URL.createObjectURL(input);img.src=url;
        try{await img.decode();}catch{throw new Error("Couldn’t open this image. Try a JPEG or PNG.");}
      }
      if(serial!==id)return;
      const w=img.videoWidth||img.naturalWidth,h=img.videoHeight||img.naturalHeight;
      if(!w||!h)throw new Error("No camera frame is available yet.");
      const scale=Math.min(1,1400/Math.max(w,h));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      if(cam.open)cam.close();
      const photo={url:canvas.toDataURL(),width:canvas.width,height:canvas.height};
      let alphabet=[];
      try{alphabet=DFA.compile($("reference").value).alphabet;}catch{}
      let detected;
      try{detected=await detect(canvas,alphabet);}catch{}
      if(serial!==id)return;
      checkView.importPhoto(photo,detected);
    }catch(err){
      if(serial===id)status.textContent=err.message;
    }finally{
      if(url)URL.revokeObjectURL(url);
      if(serial===id)$("compare").disabled=false;
    }
  }
  $("camera").onclick=async()=>{
    if(!navigator.mediaDevices?.getUserMedia || matchMedia("(pointer:coarse)").matches) {
      $("mobileCapture").click();return;
    }
    cam.showModal();$("capture").disabled=true;
    $("camHint").textContent="Allow camera access, then keep the whole drawing in view.";
    try{
      const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment",width:{ideal:1600}},audio:false});
      if(!cam.open){source.getTracks().forEach(t=>t.stop());return;}
      stop();stream=source;video.srcObject=stream;await video.play();
      $("capture").disabled=false;
      $("camHint").textContent="Keep the whole diagram in view.";
    }catch {
      stop();$("camHint").textContent="Camera unavailable. Check camera permissions or choose a saved picture.";
    }
  };
  $("upload").onclick=()=>$("uploadFile").click();
  $("pickPhoto").onclick=()=>{cam.close();$("uploadFile").click();};
  $("capture").onclick=()=>process(video);
  for(const id of ["uploadFile","mobileCapture"])$(id).onchange=e=>{
    const file=e.target.files[0];
    e.target.value="";
    if(file && document.body.classList.contains("check") && $("answerKind").value==="finite")process(file);
  };
  return {leave};
})();

