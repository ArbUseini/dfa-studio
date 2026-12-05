"use strict";
importScripts("photo.js");
self.onmessage=({data:{canvas,pixels,alphabet}})=>{
  try {canvas.getContext("2d").putImageData(pixels,0,0);self.postMessage(Photo.detect(canvas,alphabet));}
  catch {self.postMessage(null);}
};
