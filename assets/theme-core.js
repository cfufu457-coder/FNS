/* Portable FNS theme v1. Plain data only: no CSS, URLs, external assets or notes. */
(() => {
  'use strict';
  const FORMAT='fns.theme', VERSION=1;
  const MAX_IMAGE_BYTES=320*1024, MAX_IMAGE_SIDE=4096, MAX_IMAGE_PIXELS=4*1024*1024;
  const MAX_THEME_BYTES=4*Math.ceil(MAX_IMAGE_BYTES/3)+4096;
  const MAX_PROFILES=12, MAX_PROFILE_IMAGE_BYTES=2*1024*1024;
  const MAX_SOURCE_HEADER=256*1024, MAX_SOURCE_SIDE=8192, MAX_SOURCE_PIXELS=20*1024*1024;
  const COLOR_KEYS=Object.freeze(['base','panel','card','text','muted','accent','onAccent','border','thread','note']);
  const OPTIONS=Object.freeze({
    density:Object.freeze(['compact','normal','roomy']),
    font:Object.freeze(['system','montserrat','serif','mono']),
    texture:Object.freeze(['none','dots','grid'])
  });
  const LIMITS=Object.freeze({radius:Object.freeze([0,28]),textScale:Object.freeze([85,135]),overlay:Object.freeze([0,100])});
  // Optional: legacy v1 themes continue to round-trip byte for byte without it.
  const GLASS=Object.freeze({enabled:false,opacity:0,panels:68,blur:16});
  const GLASS_LIMITS=Object.freeze({opacity:100,panels:100,blur:32});
  const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
  const preset=(name,colors,details={})=>Object.freeze({
    name,colors:Object.freeze(Object.fromEntries(COLOR_KEYS.map((key,i)=>[key,colors[i]]))),
    density:'normal',radius:16,textScale:100,font:'system',texture:'none',background:null,overlay:50,...details
  });
  const presets=Object.freeze({
    midnight:preset('Midnight',['#171326','#241e39','#342a4b','#fbf8ff','#b8afcf','#c2a9ff','#251739','#55476d','#e38d9f','#342459']),
    lavender:preset('Lavender',['#251739','#32214a','#47305f','#fff8ff','#c6addc','#dfbaff','#2e143d','#725389','#ffa0c2','#4a3268'],{texture:'dots'}),
    paper:preset('Paper',['#eee3d1','#fbf3e5','#fff9ed','#2c221b','#65584d','#96453c','#fff7f2','#968476','#a44944','#f5e3b8'],{radius:10,texture:'grid'}),
    ocean:preset('Ocean',['#0b202e','#112a3a','#18384b','#eefbff','#a5c4d2','#89dded','#0b2833','#476675','#f6ad82','#184652'],{texture:'grid'}),
    forest:preset('Forest',['#131f1b','#1c2b23','#273e31','#f1f8e9','#aec8b0','#a6daa5','#18301f','#506c58','#e7ba77','#2c4835'],{radius:13}),
    glass:preset('Glass',['#16181e','#1c1f27','#232732','#f5f6f9','#ced7e5','#ffd27e','#271d0b','#627086','#e99d94','#242835'],
      {radius:13,font:'montserrat',glass:Object.freeze({...GLASS,enabled:true})})
  });

  function issue(code, info='') {
    const error=new TypeError(info ? code+': '+info : code);
    error.code=code;
    throw error;
  }
  function object(value, allowed, field) {
    if(!value||typeof value!=='object'||Array.isArray(value))issue('invalid-theme',field);
    const prototype=Object.getPrototypeOf(value);
    if(prototype!==Object.prototype&&prototype!==null)issue('invalid-theme',field);
    for(const key of Object.keys(value)){
      if(!allowed.includes(key))issue('invalid-theme',field+'.'+key);
      if(!own(Object.getOwnPropertyDescriptor(value,key),'value'))issue('invalid-theme',field+'.'+key);
    }
    return value;
  }
  function label(value, field='name') {
    if(typeof value!=='string'||value.length>240||/[\x00-\x1f\x7f-\x9f<>\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff\ud800-\udfff]/u.test(value))
      issue('invalid-theme',field);
    const name=value.trim().normalize('NFC');
    if(!name||[...name].length>60)issue('invalid-theme',field);
    return name;
  }
  function countUtf8(value) {
    if (typeof TextEncoder==='function') return new TextEncoder().encode(value).length;
    let length=0;
    for(const ch of value){
      const code=ch.codePointAt(0);
      length+=code<0x80?1:code<0x800?2:code<0x10000?3:4;
    }
    return length;
  }

  const ALPHABET='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const imagePattern=/^data:(image\/(?:png|jpeg|webp));base64,/;
  const base64Chars=/[^A-Za-z0-9+/]/;
  const ascii=(a,i,n)=>String.fromCharCode(...a.subarray(i,i+n));
  const be32=(a,i)=>((a[i]<<24)|(a[i+1]<<16)|(a[i+2]<<8)|a[i+3])>>>0;
  const le32=(a,i)=>(a[i]|(a[i+1]<<8)|(a[i+2]<<16)|(a[i+3]<<24))>>>0;
  const le24=(a,i)=>a[i]|(a[i+1]<<8)|(a[i+2]<<16);
  const be16=(a,i)=>(a[i]<<8)|a[i+1];
  function pngHeader(a){
    if(a.length<24||be32(a,0)!==0x89504e47||be32(a,4)!==0x0d0a1a0a||
       be32(a,8)!==13||ascii(a,12,4)!=='IHDR')return null;
    return [be32(a,16),be32(a,20)];
  }
  function pngSize(a){
    const size=pngHeader(a);
    if(!size||a.length<45)return null;
    let offset=33,idat=false,seen=0;
    while(offset+12<=a.length&&seen++<1024){
      const count=be32(a,offset), tag=ascii(a,offset+4,4);
      if(count>a.length-offset-12||!/^[A-Za-z]{4}$/.test(tag))return null;
      offset+=count+12;
      if(tag==='IEND')return count===0&&idat&&offset===a.length?size:null;
      // Disable multiple frames, compressed metadata and duplicate headers.
      if(['acTL','fcTL','fdAT','zTXt','iTXt','iCCP','IHDR'].includes(tag))return null;
      if(tag==='IDAT'&&count>0)idat=true;
    }
    return null;
  }
  function jpegSize(a,prefix=false){
    if(a.length<18||a[0]!==0xff||a[1]!==0xd8||(!prefix&&(a.at(-2)!==0xff||a.at(-1)!==0xd9)))return null;
    let offset=2,size=null,seen=0;
    while(offset+4<=a.length&&seen++<1024){
      if(a[offset++]!==0xff)return null;
      while(a[offset]===0xff)offset++;
      const tag=a[offset++], count=be16(a,offset);
      if(offset+count>a.length-(prefix?0:2)||count<2)return null;
      if(tag===0xda)return count>=6?size:null;
      if([0xc0,0xc1,0xc2].includes(tag)){
        if(size||count<11)return null;
        size=[be16(a,offset+5),be16(a,offset+3)];
        if(prefix)return size;
      }
      offset+=count;
    }
    return null;
  }
  function webpHeader(a,tag,count,start){
    if(tag==='VP8X'&&count===10&&start+10<=a.length&&!(a[start]&0x02))
      return [1+le24(a,start+4),1+le24(a,start+7)];
    if(tag==='VP8 '&&count>=10&&start+10<=a.length&&!(a[start]&1)&&le24(a,start+3)===0x2a019d)
      return [(a[start+6]|(a[start+7]<<8))&0x3fff,(a[start+8]|(a[start+9]<<8))&0x3fff];
    if(tag==='VP8L'&&count>=5&&start+5<=a.length&&a[start]===0x2f&&!(a[start+4]&0xe0)){
      const bits=le32(a,start+1);
      return [1+(bits&0x3fff),1+((bits>>>14)&0x3fff)];
    }
    return null;
  }
  function webpSize(a){
    if(a.length<26||ascii(a,0,4)!=='RIFF'||le32(a,4)!==a.length-8||ascii(a,8,4)!=='WEBP')return null;
    let offset=12,canvas=null,frame=null,seen=0;
    while(offset+8<=a.length&&seen++<512){
      const tag=ascii(a,offset,4), count=le32(a,offset+4),start=offset+8;
      if(count>a.length-start)return null;
      switch(tag){
        case 'ANIM':case 'ANMF':return null;
        case 'VP8X':
          if(canvas||offset!==12||!(canvas=webpHeader(a,tag,count,start)))return null;
          break;
        case 'VP8 ':case 'VP8L':
          if(frame||!(frame=webpHeader(a,tag,count,start)))return null;
          break;
      }
      offset=start+count+(count&1);
    }
    return offset===a.length&&frame&&(!canvas||canvas.every((v,i)=>v===frame[i]))?frame:null;
  }

  // Check a local picker file's header before the browser decodes pixels.
  // This is a conservative probe, not a substitute for checking actual
  // decoded dimensions and re-encoding to the stricter theme background cap.
  function sourceImageInfo(input) {
    if(!(input instanceof Uint8Array)||input.length>MAX_SOURCE_HEADER)issue('invalid-background','input');
    const a=input;
    let mime='image/png',size=pngHeader(a);
    if(!size){mime='image/jpeg';size=jpegSize(a,true);}
    if(!size&&a.length>=25&&ascii(a,0,4)==='RIFF'&&ascii(a,8,4)==='WEBP'){
      mime='image/webp';size=webpHeader(a,ascii(a,12,4),le32(a,16),20);
    }
    if(!size)issue('invalid-background','header');
    const [width,height]=size;
    if(!width||!height||Math.max(width,height)>MAX_SOURCE_SIDE||width*height>MAX_SOURCE_PIXELS)
      issue('background-too-large','dimensions');
    return {mime,width,height};
  }

  let previous=null;
  function backgroundInfo(value) {
    if(value===null)return null;
    if(typeof value!=='string')issue('invalid-background');
    if(value===previous?.value)return previous.info;
    if(value.length>4*Math.ceil(MAX_IMAGE_BYTES/3)+32)issue('background-too-large');
    const header=imagePattern.exec(value);
    if(!header)issue('invalid-background','mime');
    const base64=value.slice(header[0].length), end=base64.endsWith('==')?2:base64.endsWith('=')?1:0;
    const body=base64.slice(0,base64.length-end);
    if(base64.length%4||body.length<16||base64Chars.test(body)||
       (end&&(ALPHABET.indexOf(body.at(-1))&((1<<(end*2))-1))))issue('invalid-background','base64');
    const size=base64.length*3/4-end;
    if(size>MAX_IMAGE_BYTES)issue('background-too-large');
    const raw=atob(base64), bytes=Uint8Array.from(raw,ch=>ch.charCodeAt(0)), mime=header[1];
    const dimensions=(mime==='image/png'?pngSize:mime==='image/jpeg'?jpegSize:webpSize)(bytes);
    if(!dimensions)issue('invalid-background','raster');
    const [width,height]=dimensions;
    if(!width||!height||Math.max(width,height)>MAX_IMAGE_SIDE||width*height>MAX_IMAGE_PIXELS)
      issue('background-too-large','dimensions');
    const info=Object.freeze({mime,width,height,bytes:size});
    previous={value,info};
    return info;
  }
  function normalizeBackground(value) {
    backgroundInfo(value);
    return value;
  }
  function normalizeGlass(value){
    const source=object(value,Object.keys(GLASS),'glass'), out={...GLASS,...source};
    if(typeof out.enabled!=='boolean')issue('invalid-theme','glass.enabled');
    for(const [key,max] of Object.entries(GLASS_LIMITS)){
      if(!Number.isInteger(out[key])||out[key]<0||out[key]>max)issue('invalid-theme','glass.'+key);
      if(out[key]===0)out[key]=0;
    }
    return out;
  }
  function normalizeTheme(value) {
    if(value==null)return null;
    const fallback=presets.midnight, keys=Object.keys(fallback);
    const source=object(value,[...keys,'glass'],'theme'), input=own(source,'colors')?object(source.colors,COLOR_KEYS,'colors'):{};
    const output={name:own(source,'name')?label(source.name):fallback.name,colors:{}};
    for(const key of COLOR_KEYS){
      const token=own(input,key)?input[key]:fallback.colors[key];
      if(typeof token!=='string'||token.length!==7||!/^#[0-9a-f]{6}$/i.test(token))
        issue('invalid-theme','colors.'+key);
      output.colors[key]=token.toLowerCase();
    }
    for(const [key,allowed] of Object.entries(OPTIONS)){
      const opt=own(source,key)?source[key]:fallback[key];
      if(!allowed.includes(opt))issue('invalid-theme',key);
      output[key]=opt;
    }
    for(const [key,[min,max]] of Object.entries(LIMITS)){
      const opt=own(source,key)?source[key]:fallback[key];
      if(!Number.isInteger(opt)||opt<min||opt>max)issue('invalid-theme',key);
      output[key]=opt===0?0:opt;
    }
    output.background=own(source,'background')?normalizeBackground(source.background):null;
    // Keep an identical key order for every preset and serialization.
    const theme=Object.fromEntries(keys.map(key=>[key,output[key]]));
    if(own(source,'glass'))theme.glass=normalizeGlass(source.glass);
    return theme;
  }
  function requiredTheme(value) {
    const normalized=normalizeTheme(value);
    if(normalized===null)issue('invalid-theme','missing theme');
    return normalized;
  }
  function parseTheme(json) {
    if(typeof json!=='string')issue('invalid-theme','json');
    if(json.length>MAX_THEME_BYTES||countUtf8(json)>MAX_THEME_BYTES)
      issue('theme-too-large');
    let document;
    try{document=JSON.parse(json.replace(/^\ufeff/u,''));}
    catch(_){issue('invalid-theme','json');}
    const source=object(document,['format','version','theme'],'file');
    if(!own(source,'format')||!own(source,'version')||source.format!==FORMAT||source.version!==VERSION)issue('theme-version');
    return requiredTheme(own(source,'theme')?source.theme:null);
  }
  function serializeTheme(value) {
    return JSON.stringify({format:FORMAT,version:VERSION,theme:requiredTheme(value)});
  }
  function profileId(id) {
    if(typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,47}(?![\s\S])/i.test(id))issue('invalid-theme','profile.id');
    return id;
  }
  function makeProfile(id,name,theme) {
    const input=label(name,'profile.name');
    return {id:profileId(id),name:input,theme:{...requiredTheme(theme),name:input}};
  }
  function normalizeState(value) {
    const source=value==null?{}:object(value,['active','profiles'],'state');
    const profiles=own(source,'profiles')?source.profiles:[];
    if(!Array.isArray(profiles))issue('invalid-theme','profiles');
    if(profiles.length>MAX_PROFILES)issue('profile-limit');
    const active=normalizeTheme(own(source,'active')?source.active:null), used=new Set();
    let budget=backgroundInfo(active?.background??null)?.bytes||0;
    const result=[];
    for(const item of profiles){
      const profile=object(item,['id','name','theme'],'profile');
      const p=makeProfile(profile.id,profile.name,profile.theme);
      if(used.has(p.id))issue('invalid-theme','duplicate profile.id');
      used.add(p.id);
      budget+=backgroundInfo(p.theme.background)?.bytes||0;
      if(budget>MAX_PROFILE_IMAGE_BYTES)issue('profile-background-budget');
      result.push(p);
    }
    return {active,profiles:result};
  }
  function saveProfile(state,id,name,theme) {
    const source=normalizeState(state), next=makeProfile(id,name,theme);
    const index=source.profiles.findIndex(profile=>profile.id===id);
    if(index<0)source.profiles.push(next);
    else source.profiles[index]=next;
    return normalizeState(source);
  }
  function removeProfile(state,id){
    profileId(id);
    const source=normalizeState(state);
    return {...source,profiles:source.profiles.filter(profile=>profile.id!==id)};
  }
  const api=Object.freeze({
    FORMAT,VERSION,COLOR_KEYS,OPTIONS,LIMITS,GLASS,GLASS_LIMITS,MAX_IMAGE_BYTES,MAX_IMAGE_SIDE,MAX_IMAGE_PIXELS,
    MAX_THEME_BYTES,MAX_PROFILES,MAX_PROFILE_IMAGE_BYTES,MAX_SOURCE_HEADER,MAX_SOURCE_SIDE,MAX_SOURCE_PIXELS,
    presets,backgroundInfo,normalizeBackground,sourceImageInfo,
    normalizeTheme,parseTheme,serializeTheme,makeProfile,normalizeState,saveProfile,removeProfile
  });
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(typeof window==='object')Object.defineProperty(window,'fnsThemeCore',{value:api});
})();

