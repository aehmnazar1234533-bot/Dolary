const API="https://api.github.com";
const repo=env=>env.GITHUB_REPOSITORY||"aehmnazar1234533-bot/Dolary";
const branch=env=>env.GITHUB_BRANCH||"main";
const headers=t=>({"Accept":"application/vnd.github+json","Authorization":"Bearer "+t,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json","User-Agent":"Dolary-Worker/1.0"});
async function gh(env,path,options={},stage="github_request"){
  const token=String(env.GITHUB_TOKEN||"").trim();
  if(!token)throw new Error("github_not_configured");
  const r=await fetch(API+"/repos/"+repo(env)+path,{...options,headers:{...headers(token),...(options.headers||{})}});
  const body=await r.text();
  let d;try{d=body?JSON.parse(body):null}catch(_){d=null}
  if(!r.ok){
    const detail=String(d?.message||"request_failed").slice(0,180);
    const reqId=r.headers.get("x-github-request-id")||"";
    const accepted=r.headers.get("x-accepted-github-permissions")||"";
    const remaining=r.headers.get("x-ratelimit-remaining")||"";
    const resource=r.headers.get("x-ratelimit-resource")||"";
    const e=new Error("github_"+r.status+":"+stage+":"+detail+
      (accepted?":accepted="+accepted:"")+
      (remaining?":remaining="+remaining:"")+
      (resource?":resource="+resource:"")+
      (reqId?":request_id="+reqId:""));
    e.code="github_"+r.status;
    throw e;
  }
  return d;
}
export async function readBranchHead(env){
  const ref=await gh(env,"/git/ref/heads/"+encodeURIComponent(branch(env)),{}, "read_ref");
  const c=await gh(env,"/git/commits/"+ref.object.sha,{}, "read_commit");
  return{sha:ref.object.sha,treeSha:c.tree.sha};
}
export async function publishFilesAtomically(env,changes,message,expectedHead=null){
  const head=await readBranchHead(env);
  if(expectedHead&&expectedHead!==head.sha){const e=new Error("publish_conflict");e.code="publish_conflict";throw e}
  const entries=[];
  for(const c of changes){
    if(!c?.path||typeof c.content!=="string")continue;
    const encoding=c.encoding==="base64"?"base64":"utf-8";
    const b=await gh(env,"/git/blobs",{method:"POST",body:JSON.stringify({content:c.content,encoding})},"create_blob:"+c.path);
    entries.push({path:c.path,mode:"100644",type:"blob",sha:b.sha});
  }
  const tree=await gh(env,"/git/trees",{method:"POST",body:JSON.stringify({base_tree:head.treeSha,tree:entries})},"create_tree");
  const commit=await gh(env,"/git/commits",{method:"POST",body:JSON.stringify({message,tree:tree.sha,parents:[head.sha]})},"create_commit");
  await gh(env,"/git/refs/heads/"+encodeURIComponent(branch(env)),{method:"PATCH",body:JSON.stringify({sha:commit.sha,force:false})},"update_ref");
  return{commitSha:commit.sha,parentSha:head.sha,paths:entries.map(x=>x.path)};
}
export{repo,branch};