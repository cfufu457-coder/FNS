/* Canonical, inert alpha-mask data and deterministic raster painting for FNS.
   No file paths, URLs, markup, browser APIs, or executable data in presets. */
(() => {
  'use strict';
  const EDGE=48, PIXEL_LIMIT=EDGE*EDGE;
  function clean(raw){
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==3||
       !['w','h','a'].every(k=>Object.hasOwn(raw,k)))return null;
    const {w,h,a}=raw;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>EDGE||h>EDGE||
       typeof a!=='string'||a.length!==4*Math.ceil(w*h/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(a))return null;
    try{
      const data=atob(a);
      if(data.length!==w*h||btoa(data)!==a||!Array.from(data).some(c=>c.charCodeAt(0)>0))return null;
      return {w,h,a};
    }catch(_){return null;}
  }
  function canvas(doc,raw,color){
    const mask=clean(raw);
    if(!mask||typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))return null;
    const node=doc.createElement('canvas');
    node.width=mask.w;node.height=mask.h;
    const c=node.getContext('2d');if(!c)return null;
    const img=c.createImageData(mask.w,mask.h),alpha=atob(mask.a),rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
    for(let i=0;i<alpha.length;i++){
      const n=i*4;
      img.data[n]=rgb[0];img.data[n+1]=rgb[1];img.data[n+2]=rgb[2];img.data[n+3]=alpha.charCodeAt(i);
    }
    c.putImageData(img,0,0);
    return node;
  }
  function size(raw,width,pressure=1){
    const k=width*Math.max(.1,Math.min(1,pressure))/Math.max(raw.width,raw.height);
    return [k*raw.width,k*raw.height];
  }
  function dab(ctx,raw,x,y,width,pressure){
    const [w,h]=size(raw,width,pressure);
    ctx.drawImage(raw,x-w/2,y-h/2,w,h);
  }
  // Stroke distance is measured continuously across input events. Caps are
  // deliberately per call; imported points cannot create unbounded work.
  function segment(raw,to,width,spacing,carry,paint,limit=1500){
    const dx=to.x-raw.x,dy=to.y-raw.y,len=Math.hypot(dx,dy);
    if(!len||!Number.isFinite(len))return carry;
    const step=Math.max(1,width*Math.max(5,Math.min(200,spacing))/100);
    const first=step-Math.max(0,Math.min(step,carry||0));
    for(let at=first,count=0;at<=len&&count<limit;at+=step,count++){
      const mix=at/len;
      paint(raw.x+dx*mix,raw.y+dy*mix,(raw.pressure??1)*(1-mix)+(to.pressure??1)*mix);
    }
    return ((carry||0)+len)%step;
  }
  function flood(image,x,y,rgba,tolerance=0){
    const {width:w,height:h,data}=image;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>1024*1024||
      data.length!==w*h*4||!Array.isArray(rgba)||rgba.length!==4||
      !rgba.every(c=>Number.isInteger(c)&&c>=0&&c<=255))return false;
    x=Math.floor(x);y=Math.floor(y);
    if(x<0||y<0||x>=w||y>=h)return false;
    const first=y*w+x,n=first*4,target=[...data.slice(n,n+4)];
    if(rgba.every((c,i)=>c===target[i]))return false;
    const tol=Math.min(64,Math.max(0,Number(tolerance)||0));
    const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
    let at=0,end=0,changed=false;
    const push=i=>{if(i>=0&&i<w*h&&!seen[i]){seen[i]=1;queue[end++]=i;}};
    push(first);
    while(at<end){
      const i=queue[at++],p=i*4;
      if(Math.abs(data[p+3]-target[3])>tol)continue;
      if(target[3]!==0&&(Math.abs(data[p]-target[0])>tol||
         Math.abs(data[p+1]-target[1])>tol||Math.abs(data[p+2]-target[2])>tol))continue;
      data.set(rgba,p);changed=true;
      if(i%w!==0)push(i-1);
      if(i%w!==w-1)push(i+1);
      push(i-w);push(i+w);
    }
    return changed;
  }
  const api=Object.freeze({clean,canvas,dab,segment,flood,PIXEL_LIMIT});
  if(typeof module!=='undefined')module.exports=api;
  if(typeof window!=='undefined')Object.defineProperty(window,'fnsStampTools',{value:api});
})();
