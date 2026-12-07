
import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import { unzipSync, zipSync, strFromU8, strToU8 } from "npm:fflate@0.8.2";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const allowedOrigins=new Set(["https://mrprogramer1997.github.io","https://legalgrup-documentos.club-campest-8969.chatgpt.site"]);
const headers={"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Content-Type":"application/json","Vary":"Origin"};
class Err extends Error{constructor(message:string,public status=400){super(message)}}
const check=(r:any)=>{if(r.error){if(r.error.code==="23505")throw new Err("Ya existe un poder activo o una solicitud con estos datos.",409);if(["INVITE_INVALID","INVITE_MISMATCH","FORBIDDEN","SETUP_INVALID"].includes(r.error.message))throw new Err("Enlace o autorización no disponible.",403);if(r.error.message==="IMPORT_ALREADY_PROCESSED")throw new Err("Esta fila ya tiene un documento generado.",409);throw new Err("No fue posible completar la operación.",500)}return r.data};
const clean=(v:unknown,max:number)=>{if(typeof v!=="string")throw new Err("Campo obligatorio.");const s=v.trim().replace(/\s+/g," ");if(s.length<2||s.length>max||/[\u0000-\u001f\u007f]/.test(s))throw new Err("Campo inválido.");return s};
const digits=(v:unknown,rad=false)=>{const s=clean(v,60).replace(rad?/[- ]/g:/[. ]/g,"");if(!(rad?/^\d{23}$/:/^\d{3,15}$/).test(s))throw new Err(rad?"Radicado: se requieren 23 dígitos.":"Cédula: se requieren únicamente números.");return s};
const uuid=(v:unknown)=>{if(typeof v!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))throw new Err("Identificador inválido.");return v};
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const b64=(b:Uint8Array)=>{let s="";for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
const hash=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",b)),x=>x.toString(16).padStart(2,"0")).join("");
const tokenHash=async(t:unknown)=>{if(typeof t!=="string"||!/^[a-f0-9]{64}$/.test(t))throw new Err("Enlace inválido.",403);return hash(strToU8(t))};
const xml=(v:string)=>v.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
const audit=async(action:string,actor:string|null,id:string|null,details:object={})=>check(await db.from("lg_audit").insert({action,actor_id:actor,actor_type:actor?"staff":"system",document_id:id,details}));
async function getInvite(t:unknown,allowUsed=false){const h=await tokenHash(t);const i=check(await db.from("lg_invites").select("id,lawyer_code,radicado,expires_at,used_at,revoked_at").eq("token_hash",h).maybeSingle());if(!i||(!allowUsed&&i.used_at)||i.revoked_at||Date.parse(i.expires_at)<=Date.now())throw new Err("Enlace vencido, utilizado o revocado.",403);return {i,h}}
// Bound bytes as they arrive; a misleading/missing Content-Length cannot bypass the limit.
async function readJson(req:Request){
 const limit=100000;
 if(Number(req.headers.get("content-length"))>limit)throw new Err("Solicitud demasiado grande.",413);
 const reader=req.body?.getReader();if(!reader)throw new Err("Solicitud vacía.");
 const decoder=new TextDecoder();let size=0,raw="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Err("Solicitud demasiado grande.",413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}finally{reader.releaseLock()}
 let b;try{b=JSON.parse(raw)}catch{throw new Err("JSON inválido.")}if(!b||typeof b!=="object"||Array.isArray(b))throw new Err("Solicitud inválida.");return b;
}
async function setupCheck(token:unknown){
 const h=await tokenHash(token);
 const s=check(await db.from("lg_setup").select("expires_at,claimed_at").eq("id",true).eq("token_hash",h).maybeSingle());
 const staff=await db.from("lg_staff").select("user_id",{head:true,count:"exact"});check(staff);
 if(!s||s.claimed_at||Date.parse(s.expires_at)<=Date.now()||staff.count!==0)throw new Err("El enlace de activación venció o ya fue utilizado.",403);
 return {expires_at:s.expires_at};
}
async function setup(b:any){
 const h=await tokenHash(b.token);
 const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Err("Escribe un correo electrónico válido.");
 if(typeof b.password!=="string"||b.password.length<12||b.password.length>128)throw new Err("La contraseña debe tener entre 12 y 128 caracteres.");
 // Only the holder of the private setup token can reach the Auth Admin API.
 if(!check(await db.rpc("lg_claim_setup",{p_hash:h})))throw new Err("El enlace de activación venció o ya fue utilizado.",403);
 let userId:string|null=null,definitiveAuthFailure=false;
 try{
  const {data,error}=await db.auth.admin.createUser({email,password:b.password,email_confirm:true});
  if(error){definitiveAuthFailure=!!error.status&&error.status<500;throw new Err("No fue posible crear la cuenta. Verifica el correo y la contraseña.",400)}
  if(!data.user?.id)throw new Err("No fue posible confirmar la creación de la cuenta.",503);
  userId=data.user.id;
  check(await db.rpc("lg_finish_setup",{p_hash:h,p_user:userId}));
  return {ok:true,email};
 }catch(e){
  let canRelease=definitiveAuthFailure;
  if(userId){
   // A lost RPC response can occur after commit: never delete a completed administrator.
   const state=await db.from("lg_staff").select("role,active").eq("user_id",userId).maybeSingle();
   if(state.error)throw new Err("No se pudo confirmar la activación. Contacta al administrador del proyecto.",503);
   if(state.data?.role==="admin"&&state.data.active)return {ok:true,email};
   if(state.data)throw new Err("La cuenta requiere revisión del administrador del proyecto.",503);
   const removal=await db.auth.admin.deleteUser(userId);
   canRelease=!removal.error;
  }
  // This RPC atomically requires this hash's claim and no existing staff.
  if(canRelease){const released=await db.rpc("lg_release_setup",{p_hash:h});if(released.error)throw new Err("La activación requiere revisión del administrador del proyecto.",503)}
  throw e;
 }
}
async function recoverInvite(h:string,request:string){
 const result=check(await db.rpc("lg_recover_invite_document",{p_invite_hash:h,p_request_id:request}));
 if(!result)return null;
 if(await hash(bytes(result.file))!==result.sha256)throw new Err("Archivo no íntegro.",500);
 return {id:result.id,file:result.file,filename:"Poder-"+result.radicado+".docx"};
}
async function getStaff(req:Request){const t=req.headers.get("authorization")?.replace(/^Bearer /i,"");if(!t)throw new Err("Inicia sesión.",401);const {data,error}=await db.auth.getUser(t);if(error||!data.user)throw new Err("Sesión inválida.",401);const s=check(await db.from("lg_staff").select("role,active").eq("user_id",data.user.id).maybeSingle());if(!s?.active)throw new Err("Usuario sin autorización.",403);return {id:data.user.id,email:data.user.email,role:s.role}}
async function generate(b:any,actor:string|null,invite?:any){
 const name=clean(b.client_name,150),ident=digits(b.identification),city=clean(b.city,100),rad=invite?invite.i.radicado:digits(b.radicado,true),code=invite?invite.i.lawyer_code:clean(b.lawyer_code,30).toUpperCase(),request=uuid(b.request_id);
 const imp=b.import_id==null?null:Number(b.import_id);if(imp!==null&&(!Number.isSafeInteger(imp)||imp<1||!actor))throw new Err("Fila inválida.");
 if(actor){const previous=check(await db.from("lg_documents").select("id").eq("request_id",request).eq("created_by",actor).maybeSingle());if(previous)return {id:previous.id};}
 if(b.accepted!==true)throw new Err("Confirma la revisión de los datos.");
 const lawyer=check(await db.from("lg_lawyers").select("code,name").eq("code",code).eq("active",true).maybeSingle());if(!lawyer)throw new Err("Abogado inexistente o inactivo.");
 const template=check(await db.from("lg_templates").select("id,version,content_b64,sha256").eq("active",true).single());
 const input=bytes(template.content_b64);if(await hash(input)!==template.sha256)throw new Err("Plantilla no íntegra.",500);
 const d=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bogota",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const part=(t:string)=>d.find(x=>x.type===t)!.value;const date=part("year")+"-"+part("month")+"-"+part("day");
 const label=new Intl.DateTimeFormat("es-CO",{timeZone:"America/Bogota",day:"numeric",month:"long",year:"numeric"}).format(new Date());
 const values:Record<string,string>={NOMBRE:name,CEDULA:ident,CIUDAD:city,ABOGADO:lawyer.name,RADICADO:rad,FECHA:label};
 const zip=unzipSync(input);let doc=strFromU8(zip["word/document.xml"]);const tags=["NOMBRE","CEDULA","CIUDAD","ABOGADO","RADICADO","FECHA"];for(const k of tags)if(!doc.includes("{{"+k+"}}"))throw new Err("Plantilla incompleta.",500);
 doc=doc.replace(/\{\{(NOMBRE|CEDULA|CIUDAD|ABOGADO|RADICADO|FECHA)\}\}/g,(_,k)=>xml(values[k]));zip["word/document.xml"]=strToU8(doc);
 const output=zipSync(zip,{level:6});const digest=await hash(output),file=b64(output),id=crypto.randomUUID();
 const result=await db.rpc("lg_save_document",{p:{id,request_id:request,template_id:template.id,lawyer_code:code,client_name:name,identification:ident,city,radicado:rad,lawyer_name:lawyer.name,document_date:date,import_id:imp},p_file:file,p_sha:digest,p_actor:actor,p_invite_hash:invite?.h??null});const saved=check(result);
 // Return persisted bytes, including when a simultaneous request already committed.
 if(!actor){const recovered=await recoverInvite(invite.h,request);if(!recovered)throw new Err("El documento está en proceso. Intenta nuevamente.",503);return recovered;}
 return {id:saved};
}
Deno.serve(async(req)=>{
 const requestOrigin=req.headers.get("origin");
 const responseHeaders={...headers,...(requestOrigin&&allowedOrigins.has(requestOrigin)?{"Access-Control-Allow-Origin":requestOrigin}:{})};
 const respond=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:responseHeaders});
 if(requestOrigin&&!allowedOrigins.has(requestOrigin))return respond({error:"Origen no autorizado."},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:responseHeaders});
 if(req.method!=="POST")return respond({error:"Método no permitido."},405);
 try{
  const b=await readJson(req);
  if(b.action==="health")return respond({ok:true,version:"1.1.0"});
  if(b.action==="setup_check")return respond(await setupCheck(b.token));
  if(b.action==="setup")return respond(await setup(b));
  if(b.action==="invite_info"){const {i}=await getInvite(b.token);const l=check(await db.from("lg_lawyers").select("name").eq("code",i.lawyer_code).eq("active",true).single());return respond({radicado:i.radicado,lawyer_name:l.name,expires_at:i.expires_at});}
  if(b.action==="client_generate"){const request=uuid(b.request_id),invite=await getInvite(b.token,true);const previous=await recoverInvite(invite.h,request);return respond(previous??await generate(b,null,invite));}
  const staff=await getStaff(req);const admin=()=>{if(staff.role!=="admin")throw new Err("Permiso de administrador requerido.",403)};
  switch(b.action){
   case "me":return respond(staff);
   case "lawyers":return respond(check(await db.from("lg_lawyers").select("code,name,active").order("code")));
   case "list":{const page=Math.floor(Math.max(0,Math.min(10000,Number(b.page)||0)));const q=typeof b.search==="string"?b.search.trim().slice(0,100):"";let query=db.from("lg_documents").select("id,client_name,identification,city,radicado,lawyer_name,lawyer_code,document_date,created_at,source,status,void_reason,created_by",{count:"exact"}).order("created_at",{ascending:false});if(q){const safe=q.replace(/[^\p{L}\p{N}\s-]/gu," ").trim();if(safe)query=query.or("client_name.ilike.%"+safe+"%,radicado.ilike.%"+safe+"%,identification.ilike.%"+safe+"%")}if(["generated","void"].includes(b.status))query=query.eq("status",b.status);const r=await query.range(page*25,page*25+24);return respond({rows:check(r),count:r.count});}
   case "metrics":{const counts=await Promise.all([db.from("lg_documents").select("id",{count:"exact",head:true}),db.from("lg_documents").select("id",{count:"exact",head:true}).eq("status","generated"),db.from("lg_import_rows").select("id",{count:"exact",head:true}).is("document_id",null),db.from("lg_import_rows").select("id",{count:"exact",head:true}).not("issue","is",null).is("document_id",null)]);counts.forEach(check);return respond({total:counts[0].count,active:counts[1].count,pending:counts[2].count,issues:counts[3].count});}
   case "imports":return respond(check(await db.from("lg_import_rows").select("id,source_row,original,issue,document_id").order("source_row").limit(1000)));
   case "generate":return respond(await generate(b,staff.id));
   case "download":{const id=uuid(b.id);const doc=check(await db.from("lg_documents").select("radicado,status").eq("id",id).single());if(doc.status==="void"&&staff.role!=="admin")throw new Err("Documento anulado.",403);const f=check(await db.from("lg_document_files").select("content_b64,sha256").eq("document_id",id).single());if(await hash(bytes(f.content_b64))!==f.sha256)throw new Err("Archivo no íntegro.",500);await audit("document_downloaded",staff.id,id);return respond({file:f.content_b64,filename:(doc.status==="void"?"ANULADO-":"")+"Poder-"+doc.radicado+".docx"});}
   case "history":return respond(check(await db.from("lg_audit").select("id,action,actor_id,actor_type,document_id,details,created_at").eq("document_id",uuid(b.id)).order("created_at",{ascending:false})));
   case "audit":{admin();return respond(check(await db.from("lg_audit").select("*").order("created_at",{ascending:false}).limit(200)));}
   case "void":{admin();check(await db.rpc("lg_void_document",{p_id:uuid(b.id),p_actor:staff.id,p_reason:clean(b.reason,500)}));return respond({ok:true});}
   case "invite_create":{const rad=digits(b.radicado,true),code=clean(b.lawyer_code,30).toUpperCase();const l=check(await db.from("lg_lawyers").select("code").eq("code",code).eq("active",true).maybeSingle());if(!l)throw new Err("Abogado inválido.");const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,"0")).join("");const i=check(await db.from("lg_invites").insert({token_hash:await tokenHash(token),radicado:rad,lawyer_code:code,created_by:staff.id}).select("id,expires_at").single());await audit("invite_created",staff.id,null,{invite_id:i.id});return respond({...i,token});}
   case "invites":return respond(check(await db.from("lg_invites").select("id,radicado,lawyer_code,created_at,expires_at,used_at,revoked_at").order("created_at",{ascending:false}).limit(200)));
   case "invite_revoke":{admin();const id=uuid(b.id);const i=check(await db.from("lg_invites").update({revoked_at:new Date().toISOString()}).eq("id",id).is("used_at",null).is("revoked_at",null).select("id").maybeSingle());if(!i)throw new Err("Enlace no disponible.");await audit("invite_revoked",staff.id,null,{invite_id:id});return respond({ok:true});}
   default:throw new Err("Acción desconocida.",404);
  }
 }catch(e){return respond({error:e instanceof Err?e.message:"No fue posible completar la operación."},e instanceof Err?e.status:500)}
});

