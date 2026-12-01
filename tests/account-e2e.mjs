import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
const base=process.env.ACCOUNT_TEST_BASE||"http://127.0.0.1:8787";
const suffix=randomUUID();
async function call(path,method="GET",body,cookie){
  const response=await fetch(base+path,{method,
    headers:{...(body?{"Content-Type":"application/json",Origin:base}:{}),...(cookie?{Cookie:cookie}:{})},
    body:body?JSON.stringify(body):undefined});
  return {status:response.status,body:await response.json(),cookie:response.headers.get("Set-Cookie")?.split(";")[0]};
}
const alice=await call("/api/signup","POST",{email:`alice-${suffix}@example.test`,password:"test-passphrase-123"});
assert.equal(alice.status,200);
assert.ok(alice.cookie);
const bob=await call("/api/signup","POST",{email:`bob-${suffix}@example.test`,password:"test-passphrase-456"});
assert.equal(bob.status,200);
const record={id:"voltage",input:{current:10},result:{percent:1},savedAt:new Date().toISOString()};
assert.equal((await call("/api/saved","POST",{record},alice.cookie)).status,201);
assert.equal((await call("/api/saved","GET",null,bob.cookie)).body.records.length,0);
const second=await call("/api/login","POST",{email:`alice-${suffix}@example.test`,password:"test-passphrase-123"});
assert.equal(second.status,200);
assert.equal((await call("/api/saved","GET",null,second.cookie)).body.records.length,1);
assert.equal((await call("/api/logout","POST",null,second.cookie)).status,200);
assert.equal((await call("/api/me","GET",null,second.cookie)).status,401);
console.log("Account Worker end-to-end checks passed");
