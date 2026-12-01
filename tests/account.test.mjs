import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
globalThis.crypto ??= webcrypto;
const {Account,default:worker}=await import("../worker/account.js");

function environment(enabled=true){
  const accounts=new Map();
  return {AUTH_ENABLED:enabled?"true":undefined,testAccounts:accounts,ACCOUNTS:{
    idFromName:name=>name,
    get:id=>{
      if(!accounts.has(id)){
        const values=new Map();
        let transactionQueue=Promise.resolve();
        const storage={get:key=>Promise.resolve(values.get(key)),put:(key,value)=>{values.set(key,value);return Promise.resolve();},
          delete:key=>{values.delete(key);return Promise.resolve();},
          transaction:callback=>{
            const result=transactionQueue.then(()=>callback(storage));
            transactionQueue=result.catch(()=>{});
            return result;
          }};
        accounts.set(id,new Account({storage}));
      }
      return accounts.get(id);
    },
  },ASSETS:{fetch:()=>new Response("asset")}};
}
const request=(path,method="GET",body,cookie,ip)=>new Request(`https://example.test${path}`,{
  method,headers:{...(body?{"Content-Type":"application/json",Origin:"https://example.test"}:{}),...(cookie?{Cookie:cookie}:{}),...(ip?{"CF-Connecting-IP":ip}:{})},
  body:body?JSON.stringify(body):undefined,
});

test("accounts save records separately and sessions can be revoked",async()=>{
  const env=environment();
  const alice=await worker.fetch(request("/api/signup","POST",{email:"alice@example.test",password:"very-long-passphrase-1"}),env);
  assert.equal(alice.status,200);
  const aliceCookie=alice.headers.get("Set-Cookie").split(";")[0];
  const bob=await worker.fetch(request("/api/signup","POST",{email:"bob@example.test",password:"very-long-passphrase-2"}),env);
  const bobCookie=bob.headers.get("Set-Cookie").split(";")[0];
  assert.equal((await worker.fetch(request("/api/saved","POST",{record:{id:"cable",input:{current:10},result:{size:4}}},aliceCookie),env)).status,201);
  assert.equal((await (await worker.fetch(request("/api/saved","GET",null,aliceCookie),env)).json()).records.length,1);
  assert.equal((await (await worker.fetch(request("/api/saved","GET",null,bobCookie),env)).json()).records.length,0);
  assert.equal((await worker.fetch(request("/api/saved"),env)).status,401);
  assert.equal((await worker.fetch(request("/api/logout","POST",null,aliceCookie),env)).status,200);
  assert.equal((await worker.fetch(request("/api/me","GET",null,aliceCookie),env)).status,401);
  assert.equal((await worker.fetch(request("/api/login","POST",{email:"alice@example.test",password:"wrong-password-12"},null,"203.0.113.1"),env)).status,401);
  assert.equal((await worker.fetch(request("/api/login","POST",{email:"alice@example.test",password:"very-long-passphrase-1"},null,"203.0.113.1"),env)).status,429);
  const secondDevice=await worker.fetch(request("/api/login","POST",{email:"alice@example.test",password:"very-long-passphrase-1"},null,"203.0.113.2"),env);
  assert.equal(secondDevice.status,200);
  const secondCookie=secondDevice.headers.get("Set-Cookie").split(";")[0];
  assert.equal((await (await worker.fetch(request("/api/saved","GET",null,secondCookie),env)).json()).records.length,1);
});

test("concurrent signup creates one account and only one valid session",async()=>{
  const env=environment();
  const email="race@example.test";
  const requests=["first-long-password","second-long-password"].map(password=>
    worker.fetch(request("/api/signup","POST",{email,password}),env));
  const responses=await Promise.all(requests);
  assert.deepEqual(responses.map(response=>response.status).sort(),[200,409]);
  const winner=responses.find(response=>response.status===200);
  const cookie=winner.headers.get("Set-Cookie").split(";")[0];
  assert.equal((await worker.fetch(request("/api/me","GET",null,cookie),env)).status,200);
  const account=[...env.testAccounts.values()][0];
  const profile=await account.storage.get("user");
  await account.storage.put("user",{...profile,id:crypto.randomUUID()});
  assert.equal((await worker.fetch(request("/api/me","GET",null,cookie),env)).status,401);
});

test("account API is disabled unless explicitly enabled",async()=>{
  const env=environment(false);
  assert.equal((await worker.fetch(request("/api/signup","POST",{
    email:"off@example.test",password:"long-password-123"}),env)).status,503);
});

test("account API rejects cross-origin writes",async()=>{
  const env=environment();
  const response=await worker.fetch(new Request("https://example.test/api/signup",{
    method:"POST",headers:{Origin:"https://other.test","Content-Type":"application/json"},
    body:JSON.stringify({email:"eve@example.test",password:"very-long-passphrase-3"}),
  }),env);
  assert.equal(response.status,403);
});
