Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
async function api(path,method="GET",body){
  const response=await fetch(path,{method,credentials:"same-origin",
    headers:body?{"Content-Type":"application/json"}:{},
    body:body?JSON.stringify(body):undefined});
  const result=await response.json().catch(()=>({error:"ไม่สามารถติดต่อระบบบัญชีได้"}));
  if(!response.ok)throw Object.assign(new Error(result.error||"คำขอไม่สำเร็จ"),{status:response.status});
  return result;
}
export async function currentUser(){try{return await api("/api/me");}catch(error){if(error.status===401)return null;throw error;}}
export const signIn=(email,password)=>api("/api/login","POST",{email,password});
export const signUp=(email,password)=>api("/api/signup","POST",{email,password});
export const signOut=()=>api("/api/logout","POST");
export const saveCloud=record=>api("/api/saved","POST",{record});
export const listCloud=()=>api("/api/saved");
export const deleteCloud=id=>api(`/api/saved/${encodeURIComponent(id)}`,"DELETE");

