const enc=new TextEncoder(),dec=new TextDecoder();
export const ITERATIONS=600000;
export const CHUNK=4*1024*1024;
export const random=n=>crypto.getRandomValues(new Uint8Array(n));
export const utf8=s=>enc.encode(s);
export const decode=b=>dec.decode(b);
export function b64(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s)}
export const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export const importKey=(raw,extractable=false)=>crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},extractable,['encrypt','decrypt']);
export async function derive(password,salt,iterations=ITERATIONS){
 if(!Number.isInteger(iterations)||iterations<ITERATIONS||iterations>3000000)throw Error('Invalid KDF');
 const bytes=utf8(password);try{const base=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveKey']);return await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}finally{bytes.fill(0)}
}
export async function seal(key,data,context){const iv=random(12);return {iv,ct:await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8(context),tagLength:128},key,data)}}
export const open=(key,box,context)=>crypto.subtle.decrypt({name:'AES-GCM',iv:box.iv,additionalData:utf8(context),tagLength:128},key,box.ct);
export async function wrap(raw,password){const salt=random(16),key=await derive(password,salt);return {version:1,salt,iterations:ITERATIONS,wrapped:await seal(key,raw,'library/master/v1')}}
export async function unwrap(config,password){if(config.version!==1)throw Error('Unsupported configuration');const key=await derive(password,config.salt,config.iterations);return new Uint8Array(await open(key,config.wrapped,'library/master/v1'))}
export function delayFor(fails){return fails>=15&&fails%5===0?1800000:fails===10?300000:fails===5?60000:0}
export const context=(id,kind,index=0)=>'library/v1/'+id+'/'+kind+'/'+index;
