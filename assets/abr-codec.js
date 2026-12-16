/* Local Adobe Brush sampled-tip reader. Format interoperability references:
   https://github.com/focale-editor/abrkit/blob/main/docs/ABR.md (modern samp)
   Adobe Photoshop 6.0 File Formats Specification, tables 3-4/3-6 (legacy).
   Descriptors, patterns, UUIDs, and preset actions are deliberately not imported. */
(() => {
  'use strict';
  const limits=Object.freeze({fileBytes:16*1024*1024,maxSide:2048,maxBrushes:32,alphaBytes:8*1024*1024});
  const maxSections=256,maxRecords=512,maxTail=8;
  const corrupt=()=>{throw new RangeError('Corrupt ABR sampled brush');};
  const unsupported=()=>{throw new RangeError('Unsupported ABR sampled brush format');};
  const exceeds=()=>{throw new RangeError('ABR brush pack exceeds local limits');};

  class Cursor {
    constructor(bytes){
      this.view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
      this.pos=0;
    }
    get left(){return this.view.byteLength-this.pos;}
    take(size){
      if(!Number.isSafeInteger(size)||size<0||size>this.left)corrupt();
      const start=this.pos;this.pos+=size;return start;
    }
    u8(){return this.view.getUint8(this.take(1));}
    u16(){return this.view.getUint16(this.take(2));}
    u32(){return this.view.getUint32(this.take(4));}
    i32(){return this.view.getInt32(this.take(4));}
    octets(size){
      const start=this.take(size);
      return new Uint8Array(this.view.buffer,this.view.byteOffset+start,size);
    }
    block(size){return new Cursor(this.octets(size));}
    align(size){
      // Some producers omit padding only at the end of their enclosing block.
      if(this.left)this.take((4-size%4)%4);
    }
  }

  function unpackRow(input,output,start,width){
    const end=start+width;
    let dest=start;
    while(input.left){
      const control=input.u8();
      if(control===128)continue; // signed -128 is the PackBits no-op.
      const length=control<128?control+1:257-control;
      if(length>end-dest)corrupt();
      if(control<128){
        if(output)output.set(input.octets(length),dest);
        else input.take(length);
      }else{
        const run=input.u8();
        if(output)output.fill(run,dest,dest+length);
      }
      dest+=length;
    }
    if(dest!==end)corrupt();
  }

  function sample(input,keep,name){
    const top=input.i32(),left=input.i32(),bottom=input.i32(),right=input.i32();
    const width=right-left,height=bottom-top;
    if(width<=0||height<=0)corrupt();
    const depth=input.u16(),compression=input.u8();
    if(depth!==8||compression>1)return null;
    if(width>limits.maxSide||height>limits.maxSide)return null;
    const size=width*height, collect=keep(size);
    let alpha=null;
    if(compression===0){
      // Make an owned copy, never retain an entire untrusted file for one tip.
      if(collect)alpha=new Uint8Array(input.octets(size));
      else input.take(size);
    }else{
      const rowLengths=input.block(2*height);
      if(collect)alpha=new Uint8Array(size);
      for(let y=0;y<height;y++){
        const row=input.block(rowLengths.u16());
        unpackRow(row,alpha,y*width,width);
      }
    }
    // Known modern producers can append a short opaque trailer to a sample.
    if(input.left>maxTail)corrupt();
    return name?{width,height,alpha,name}:{width,height,alpha};
  }

  function legacyName(input){
    const units=input.u32(),data=input.octets(2*units);
    if(!units||units>256)return '';
    try{
      const decoded=new TextDecoder('utf-16be',{fatal:true}).decode(data);
      return Array.from(decoded.replace(/[\p{Cc}\p{Cf}]/gu,'').trim()).slice(0,64).join('');
    }catch(_){return '';}
  }

  function parse(input){
    const data=input instanceof Uint8Array?input:input instanceof ArrayBuffer?new Uint8Array(input):null;
    if(!data)throw new TypeError('Expected ABR file bytes');
    if(data.byteLength>limits.fileBytes)exceeds();
    const reader=new Cursor(data);
    const version=reader.u16(),number=reader.u16();
    const modern=version===6||version===10;
    const brushes=[];let alphaBytes=0,records=0,skipped=0,total=0,truncated=false;
    function record(){if(++records>maxRecords)exceeds();}
    function keep(bytes){
      total++;
      // Retain a true prefix: once a tip doesn't fit, later tips are only
      // counted and validated so a smaller bitmap cannot jump the queue.
      if(truncated||brushes.length===limits.maxBrushes||bytes>limits.alphaBytes-alphaBytes){
        truncated=true;return false;
      }
      return true;
    }
    function add(value){
      if(!value){skipped++;return;}
      if(!value.alpha)return;
      alphaBytes+=value.alpha.length;brushes.push(value);
    }
    if(modern){
      if(number!==1&&number!==2)unsupported();
      let sections=0;
      while(reader.left){
        if(++sections>maxSections)exceeds();
        if(reader.u32()!==0x3842494d)corrupt(); // 8BIM
        const key=reader.u32(),length=reader.u32(),section=reader.block(length);
        reader.align(length);
        if(key!==0x73616d70)continue; // samp
        while(section.left){
          record();
          const length=section.u32(),entry=section.block(length);
          section.align(length);
          const idBytes=entry.u8();
          entry.take(idBytes+(number===1?10:264));
          add(sample(entry,keep));
        }
      }
    }else if(version===1||version===2){
      if(number>maxRecords)exceeds();
      for(let i=0;i<number;i++){
        record();
        const kind=reader.u16(),entry=reader.block(reader.u32());
        if(kind!==2){skipped++;continue;}
        entry.take(6); // miscellaneous + spacing
        const name=version===2?legacyName(entry):'';
        entry.take(9); // antialias flag + short bounds; use the following long bounds
        add(sample(entry,keep,name));
      }
      if(reader.left)corrupt();
    }else unsupported();
    if(!brushes.length)unsupported();
    return {version,revision:modern?number:0,brushes,skipped,total,remaining:total-brushes.length,scanned:records,truncated};
  }

  const api=Object.freeze({parse,limits});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(typeof window!=='undefined')Object.defineProperty(window,'fnsAbr',{value:api});
})();
