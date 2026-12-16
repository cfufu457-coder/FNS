/* Pixel-only effects for one local FNS note layer. No DOM, I/O, or mutation
   of the caller's snapshot. RGBA is straight alpha, as supplied by Canvas. */
(() => {
  'use strict';
  const limits=Object.freeze({maxSide:1024,maxPixels:1024*1024});
  const range=(min,max,value,integer=false)=>Object.freeze({min,max,value,integer});
  const effects=Object.freeze({
    invert:null,grayscale:null,
    brightness:range(-100,100,15),contrast:range(-100,100,25),
    saturation:range(-100,100,25),hue:range(-180,180,30),
    blur:range(1,8,2,true),pixelate:range(2,32,8,true)
  });
  function validate(image,options){
    const {width,height,data}=image||{};
    const {kind,amount,lockAlpha=true}=options||{};
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
       width>limits.maxSide||height>limits.maxSide||width*height>limits.maxPixels)
      throw new RangeError('Unsupported note layer dimensions');
    if(!(data instanceof Uint8ClampedArray||data instanceof Uint8Array)||data.length!==width*height*4)
      throw new TypeError('Expected one RGBA byte per channel and pixel');
    if(typeof kind!=='string'||!Object.hasOwn(effects,kind)||typeof lockAlpha!=='boolean')
      throw new TypeError('Unsupported note layer effect');
    const r=effects[kind],value=amount===undefined?r?.value:amount;
    if((!r&&amount!==undefined)||(r&&(!Number.isFinite(value)||value<r.min||value>r.max||
        (r.integer&&!Number.isInteger(value)))))throw new RangeError('Unsupported note layer effect amount');
    return {width,height,data,kind,value,lockAlpha};
  }

  const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
  function hue(out,i,r,g,b,shift){
    const max=Math.max(r,g,b),min=Math.min(r,g,b),c=max-min;
    if(!c)return;
    const base=max===r?(g-b)/c:max===g?2+(b-r)/c:4+(r-g)/c;
    const step=((base+shift/60)%6+6)%6, x=c*(1-Math.abs(step%2-1));
    let R=0,G=0,B=0;
    if(step<1){R=c;G=x;}
    else if(step<2){R=x;G=c;}
    else if(step<3){G=c;B=x;}
    else if(step<4){G=x;B=c;}
    else if(step<5){R=x;B=c;}
    else{R=c;B=x;}
    out[i]=R+min;out[i+1]=G+min;out[i+2]=B+min;
  }
  function color(data,kind,amount){
    const out=new Uint8ClampedArray(data);
    if(amount===0)return out;
    const gain=1+(amount??0)/100,add=(amount??0)*2.55;
    for(let i=0;i<data.length;i+=4){
      if(!data[i+3])continue;
      const r=data[i],g=data[i+1],b=data[i+2];
      if(kind==='invert'){
        out[i]=255-r;out[i+1]=255-g;out[i+2]=255-b;
      }else if(kind==='grayscale'){
        out[i]=out[i+1]=out[i+2]=luma(r,g,b);
      }else if(kind==='brightness'){
        out[i]=r+add;out[i+1]=g+add;out[i+2]=b+add;
      }else if(kind==='contrast'){
        out[i]=(r-127.5)*gain+127.5;out[i+1]=(g-127.5)*gain+127.5;out[i+2]=(b-127.5)*gain+127.5;
      }else if(kind==='saturation'){
        const gray=luma(r,g,b);
        out[i]=gray+(r-gray)*gain;out[i+1]=gray+(g-gray)*gain;out[i+2]=gray+(b-gray)*gain;
      }else hue(out,i,r,g,b,amount);
    }
    return out;
  }

  function average(out,i,src,lockAlpha,red,green,blue,alpha,count){
    out[i+3]=lockAlpha?src[i+3]:alpha/count;
    if(out[i+3]&&alpha){
      // Sampling in premultiplied space excludes RGB hidden by zero alpha.
      out[i]=red/alpha;out[i+1]=green/alpha;out[i+2]=blue/alpha;
    }
  }
  function pixelate(data,width,height,size,lockAlpha){
    const out=new Uint8ClampedArray(data.length);
    const stride=width*4;
    for(let by=0;by<height;by+=size)for(let bx=0;bx<width;bx+=size){
      const ey=Math.min(by+size,height),ex=Math.min(bx+size,width);
      let r=0,g=0,b=0,a=0;
      for(let y=by;y<ey;y++)for(let x=bx;x<ex;x++){
        const i=y*stride+x*4,alpha=data[i+3];
        r+=data[i]*alpha;g+=data[i+1]*alpha;b+=data[i+2]*alpha;a+=alpha;
      }
      const count=(ey-by)*(ex-bx);
      for(let y=by;y<ey;y++)for(let x=bx;x<ex;x++)
        average(out,y*stride+x*4,data,lockAlpha,r,g,b,a,count);
    }
    return out;
  }

  function blur(data,width,height,radius,lockAlpha){
    const stride=width*4,half=Math.min(width,radius+1);
    // Two rolling sums, no width×height×radius² work. Integer sums preserve
    // precision (at most 17×17×255²) and avoid intermediate alpha rounding.
    const horizontal=new Uint32Array(data.length),column=new Uint32Array(stride);
    for(let y=0;y<height;y++){
      const row=y*stride;
      let r=0,g=0,b=0,a=0;
      for(let x=0;x<half;x++){
        const i=row+x*4,s=data[i+3];r+=data[i]*s;g+=data[i+1]*s;b+=data[i+2]*s;a+=s;
      }
      for(let x=0;x<width;x++){
        const i=row+x*4;
        horizontal[i]=r;horizontal[i+1]=g;horizontal[i+2]=b;horizontal[i+3]=a;
        const before=x-radius,after=x+radius+1;
        if(before>=0){const j=row+before*4,s=data[j+3];r-=data[j]*s;g-=data[j+1]*s;b-=data[j+2]*s;a-=s;}
        if(after<width){const j=row+after*4,s=data[j+3];r+=data[j]*s;g+=data[j+1]*s;b+=data[j+2]*s;a+=s;}
      }
    }
    const across=Array.from({length:width},(_,x)=>Math.min(width-1,x+radius)-Math.max(0,x-radius)+1);
    for(let y=0;y<Math.min(height,radius+1);y++){
      const row=y*stride;
      for(let k=0;k<stride;k++)column[k]+=horizontal[row+k];
    }
    const out=new Uint8ClampedArray(data.length);
    for(let y=0;y<height;y++){
      const row=y*stride,down=Math.min(height-1,y+radius)-Math.max(0,y-radius)+1;
      for(let x=0,k=0;x<width;x++,k+=4)
        average(out,row+k,data,lockAlpha,column[k],column[k+1],column[k+2],column[k+3],across[x]*down);
      const before=y-radius,after=y+radius+1;
      if(before>=0){const old=before*stride;for(let k=0;k<stride;k++)column[k]-=horizontal[old+k];}
      if(after<height){const next=after*stride;for(let k=0;k<stride;k++)column[k]+=horizontal[next+k];}
    }
    return out;
  }

  function apply(image,options){
    const {width,height,data,kind,value,lockAlpha}=validate(image,options);
    const pixels=kind==='blur'?blur(data,width,height,value,lockAlpha):
      kind==='pixelate'?pixelate(data,width,height,value,lockAlpha):color(data,kind,value);
    return {width,height,data:pixels};
  }
  const api=Object.freeze({apply,effects,limits});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(typeof window!=='undefined')Object.defineProperty(window,'fnsNoteEffects',{value:api});
})();
