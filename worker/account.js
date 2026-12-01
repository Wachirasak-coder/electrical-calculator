const encoder = new TextEncoder();
const cookieName = "__Host-electrical_session";
const sessionSeconds = 30 * 24 * 60 * 60;
const json = (value, status = 200, headers = {}) => Response.json(value, {
  status, headers:{"Cache-Control":"no-store",...headers},
});
const bytesToHex = bytes => [...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
const randomHex = length => bytesToHex(crypto.getRandomValues(new Uint8Array(length)));
const digest = async value => bytesToHex(await crypto.subtle.digest("SHA-256",encoder.encode(value)));
const normalizedEmail = value => {
  const email=String(value||"").trim().toLowerCase();
  return email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
};
const passwordHash = async (password,salt) => {
  const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:encoder.encode(salt),iterations:310000,hash:"SHA-256"},key,256);
  return bytesToHex(bits);
};
const equal = (a,b) => {
  if(a.length!==b.length)return false;
  let difference=0;
  for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);
  return difference===0;
};
const encodeEmail = email => btoa(String.fromCharCode(...encoder.encode(email))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/g,"");
const decodeEmail = value => {
  try {return new TextDecoder().decode(Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")),char=>char.charCodeAt(0)));}
  catch {return null;}
};
const sessionFromRequest = request => {
  const token=request.headers.get("Cookie")?.split(";").map(part=>part.trim()).find(part=>part.startsWith(`${cookieName}=`))?.slice(cookieName.length+1);
  const [encoded,secret]=String(token||"").split(".");
  const email=decodeEmail(encoded||"");
  return email && normalizedEmail(email)===email && /^[a-f0-9]{64}$/.test(secret||"") ? {email,secret} : null;
};
const sessionCookie = value => `${cookieName}=${value}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionSeconds}`;
const expiredCookie = () => `${cookieName}=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
const validOrigin = request => !request.headers.get("Origin") || request.headers.get("Origin")===new URL(request.url).origin;
const bodyJson = async request => {
  try {const body=await request.text();return body.length<=70000?JSON.parse(body):null;}catch{return null;}
};

export class Account {
  constructor(state){this.storage=state.storage;}
  async fetch(request){
    const url=new URL(request.url);
    const path=url.pathname;
    if(request.method!=="GET" && !validOrigin(request))return json({error:"ต้นทางคำขอไม่ตรงกับเว็บไซต์"},403);
    if(path==="/api/signup" || path==="/api/login"){
      if(request.method!=="POST")return json({error:"วิธีเรียกไม่ถูกต้อง"},405);
      const body=await bodyJson(request);
      const email=normalizedEmail(body?.email);
      const password=body?.password;
      if(!email || typeof password!=="string" || password.length<12 || password.length>128)
        return json({error:"กรอกอีเมลและรหัสผ่าน 12–128 ตัวอักษร"},400);
      let current=await this.storage.get("user");
      if(path==="/api/signup"){
        if(current)return json({error:"อีเมลนี้มีบัญชีแล้ว"},409);
        const salt=randomHex(16);
        const profile={id:crypto.randomUUID(),email,salt,hash:await passwordHash(password,salt)};
        const created=await this.storage.transaction(async transaction=>{
          if(await transaction.get("user"))return false;
          await transaction.put("user",profile);
          return true;
        });
        if(!created)return json({error:"อีเมลนี้มีบัญชีแล้ว"},409);
        current=profile;
      } else {
        const attemptKey=`attempts:${await digest(request.headers.get("CF-Connecting-IP")||"local")}`;
        const attempts=await this.storage.get(attemptKey)||{count:0,until:0};
        if(attempts.until>Date.now()){
          const retry=Math.ceil((attempts.until-Date.now())/1000);
          return json({error:`ลองใหม่ในอีก ${retry} วินาที`},429,{"Retry-After":String(retry)});
        }
        const candidate=await passwordHash(password,current?.salt||"missing-user-salt");
        if(!current || !equal(candidate,current.hash)){
          const count=Math.min(5,attempts.count+1);
          await this.storage.put(attemptKey,{count,until:Date.now()+Math.min(8000,250*2**count)});
          return json({error:"อีเมลหรือรหัสผ่านไม่ถูกต้อง"},401);
        }
        await this.storage.delete(attemptKey);
      }
      const secret=randomHex(32);
      await this.storage.put(`session:${await digest(secret)}`,{accountId:current.id,expires:Date.now()+sessionSeconds*1000});
      return json({email},200,{"Set-Cookie":sessionCookie(`${encodeEmail(email)}.${secret}`)});
    }
    const session=sessionFromRequest(request);
    const user=await this.storage.get("user");
    const savedSession=session && user?.email===session.email ? await this.storage.get(`session:${await digest(session.secret)}`):null;
    if(!savedSession || savedSession.accountId!==user?.id || savedSession.expires<Date.now())
      return json({error:"กรุณาเข้าสู่ระบบ"},401);
    if(path==="/api/me" && request.method==="GET")return json({email:user.email});
    if(path==="/api/logout" && request.method==="POST"){
      await this.storage.delete(`session:${await digest(session.secret)}`);
      return json({ok:true},200,{"Set-Cookie":expiredCookie()});
    }
    if(path==="/api/saved" && request.method==="GET")return json({records:await this.storage.get("records")||[]});
    if(path==="/api/saved" && request.method==="POST"){
      const body=await bodyJson(request);
      const record=body?.record;
      if(!record || !["cable","breaker","voltage","grounding","motor","pf"].includes(record.id) ||
        !record.input || !record.result || JSON.stringify(record).length>50000)
        return json({error:"ข้อมูลผลคำนวณไม่ถูกต้องหรือใหญ่เกิน"},400);
      const records=await this.storage.get("records")||[];
      const id=crypto.randomUUID();
      records.unshift({id,record});
      await this.storage.put("records",records.slice(0,100));
      return json({id},201);
    }
    if(path.startsWith("/api/saved/") && request.method==="DELETE"){
      const id=decodeURIComponent(path.slice("/api/saved/".length));
      const records=await this.storage.get("records")||[];
      await this.storage.put("records",records.filter(item=>item.id!==id));
      return json({ok:true});
    }
    return json({error:"ไม่พบ API"},404);
  }
}

export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(!path.startsWith("/api/"))return env.ASSETS.fetch(request);
    if(env.AUTH_ENABLED!=="true")return json({error:"ระบบบัญชียังไม่เปิดใช้งาน"},503);
    const session=sessionFromRequest(request);
    let email=session?.email;
    if(path==="/api/signup" || path==="/api/login"){
      const body=await bodyJson(request);
      email=normalizedEmail(body?.email);
      if(!email)return json({error:"อีเมลไม่ถูกต้อง"},400);
      const headers=new Headers(request.headers);
      headers.delete("Content-Length");
      request=new Request(request.url,{method:request.method,headers,body:JSON.stringify(body)});
    }
    if(!email)return json({error:"กรุณาเข้าสู่ระบบ"},401);
    return env.ACCOUNTS.get(env.ACCOUNTS.idFromName(await digest(email))).fetch(request);
  },
};
