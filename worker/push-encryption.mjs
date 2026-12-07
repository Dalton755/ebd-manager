const enc=new TextEncoder();
const cat=(...parts)=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){out.set(p,i);i+=p.length;}return out;};
const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
export async function validateSubscription(p,a){
 if(typeof p!=="string"||typeof a!=="string"||!/^[A-Za-z0-9_-]{87}$/.test(p)||!/^[A-Za-z0-9_-]{22}$/.test(a))return false;
 try{await crypto.subtle.importKey("raw",decode(p),{name:"ECDH",namedCurve:"P-256"},false,[]);return decode(a).length===16;}catch{return false;}
}
async function hkdf(secret,salt,info,length){
 const k=await crypto.subtle.importKey("raw",secret,"HKDF",false,["deriveBits"]);
 return new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt,info},k,length*8));
}
export async function encryptPush(p,a,payload){
 const client=decode(p),auth=decode(a),salt=crypto.getRandomValues(new Uint8Array(16));
 const pair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
 const server=new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey));
 const pub=await crypto.subtle.importKey("raw",client,{name:"ECDH",namedCurve:"P-256"},false,[]);
 const shared=await crypto.subtle.deriveBits({name:"ECDH",public:pub},pair.privateKey,256);
 const ikm=await hkdf(shared,auth,cat(enc.encode("WebPush: info\0"),client,server),32);
 const cek=await hkdf(ikm,salt,enc.encode("Content-Encoding: aes128gcm\0"),16);
 const nonce=await hkdf(ikm,salt,enc.encode("Content-Encoding: nonce\0"),12);
 const key=await crypto.subtle.importKey("raw",cek,"AES-GCM",false,["encrypt"]);
 const plain=cat(enc.encode(JSON.stringify(payload)),Uint8Array.of(2));
 if(plain.length>3993)throw Error("payload too large");
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce},key,plain));
 return cat(salt,Uint8Array.of(0,0,16,0,65),server,cipher);
}
