import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { handleV1Api } from "../worker/v1-api.ts";
import { handleSupabaseV1 } from "../netlify/functions/supabase-runtime.mjs";

class Statement {
  constructor(db,sql){this.db=db;this.sql=sql;this.values=[]}
  bind(...values){this.values=values;return this}
  async first(){return this.db.prepare(this.sql).get(...this.values)??null}
  async all(){return {results:this.db.prepare(this.sql).all(...this.values)}}
  async run(){const result=this.db.prepare(this.sql).run(...this.values);return {meta:{changes:Number(result.changes)}}}
}
class D1 {
  constructor(withEngagement=false){this.queries=[];this.sqlite=new DatabaseSync(":memory:");for(const name of ["0000_eureka_v1.sql","0001_eureka_accounts.sql","0002_eureka_identifiers.sql","0003_global_projects.sql","0004_global_project_work_items.sql","0005_global_project_task_subjects.sql","0006_global_project_task_collaboration.sql","0007_global_project_notes.sql","0008_project_organization_permissions.sql","0009_project_sessions_participants_permissions.sql","0010_example_projects_and_typography.sql","0011_global_project_session_reports.sql","0012_global_project_file_explorer.sql","0013_project_number_toolbox.sql","0014_notification_reminders.sql","0015_project_checklist_uses.sql","0016_trade_membership_suspension.sql","0017_finance_commission_settings.sql","0018_simulated_quote_payments.sql",...(withEngagement?["0021_item_engagement.sql","0023_task_deadline_reminders.sql"]:[])])this.sqlite.exec(readFileSync(new URL(`../drizzle/${name}`,import.meta.url),"utf8"))}
  prepare(sql){this.queries.push(sql);return new Statement(this.sqlite,sql)}
  async batch(statements){this.sqlite.exec("BEGIN");try{const results=[];for(const statement of statements)results.push(await statement.run());this.sqlite.exec("COMMIT");return results}catch(error){this.sqlite.exec("ROLLBACK");throw error}}
}
class Bucket { constructor(){this.data=new Map()} async put(key,value,options){this.data.set(key,{value,options})} async get(key){const item=this.data.get(key);if(!item)return null;return {body:item.value,httpEtag:"test",writeHttpMetadata(){}}} async delete(keys){for(const key of Array.isArray(keys)?keys:[keys])this.data.delete(key)} }

const env=(engagement=false)=>({DB:new D1(engagement),BUCKET:new Bucket(),OWNER_BOOTSTRAP_EMAIL:"fael@example.ch",OWNER_BOOTSTRAP_TOKEN:"owner-test-code",EUREKA_TEST_MODE:"true",...(engagement?{ITEM_ENGAGEMENT_ENABLED:"true"}:{})});
async function call(runtime,method,path,cookie,payload){const headers={};if(cookie)headers.cookie=cookie;let body;if(payload instanceof FormData)body=payload;else if(payload!==undefined){headers["content-type"]="application/json";body=JSON.stringify(payload)}const response=await handleV1Api(new Request(`https://example.test/api/v1${path}`,{method,headers,body}),runtime);return {status:response.status,data:await response.json(),cookie:response.headers.get("set-cookie")?.split(";")[0]||cookie}}
async function register(runtime,name,email,password="Motdepasse1",extra={}){const result=await call(runtime,"POST","/auth/register","",{name,email,password,...extra});assert.equal(result.status,201);return result.cookie}
async function form(fields,fileName="document.pdf"){const data=new FormData();for(const [key,value] of Object.entries(fields))data.set(key,String(value));data.set("file",new File(["contenu"],fileName,{type:"application/pdf"}));return data}

test("calendrier personnel : création privée, récurrence et validation",async()=>{
  const runtime=env(),sqlite=runtime.DB.sqlite;
  sqlite.exec(readFileSync(new URL("../drizzle/0024_personal_calendar.sql",import.meta.url),"utf8"));
  const alice=await register(runtime,"Alice","calendar-alice@example.ch");
  const bob=await register(runtime,"Bob","calendar-bob@example.ch");
  const input={requestId:"12345678-1234-4234-8234-123456789abc",title:"Rendez-vous",description:"Texte",startDate:"2028-01-31",startTime:"09:30",repeat:"1m",untilDate:"2028-05-31"};
  assert.equal((await call(runtime,"GET","/personal-calendar","")).status,401);
  const created=await call(runtime,"POST","/personal-calendar",alice,input);
  assert.equal(created.status,201);
  assert.deepEqual(created.data.event,{id:`calendar_${input.requestId}`,title:input.title,description:input.description,startDate:input.startDate,startTime:input.startTime,repeat:input.repeat,untilDate:input.untilDate});
  assert.equal((await call(runtime,"POST","/personal-calendar",alice,input)).status,201);
  assert.equal((await call(runtime,"POST","/personal-calendar",alice,{...input,title:"Autre"})).status,409);
  assert.equal((await call(runtime,"POST","/personal-calendar",bob,input)).status,409);
  assert.equal((await call(runtime,"GET","/personal-calendar",alice)).data.events.length,1);
  assert.deepEqual((await call(runtime,"GET","/personal-calendar",bob)).data.events,[]);
  assert.equal((await call(runtime,"POST","/personal-calendar",alice,{...input,requestId:crypto.randomUUID(),startDate:"2028-02-30"})).status,400);
  assert.equal((await call(runtime,"POST","/personal-calendar",alice,{...input,requestId:crypto.randomUUID(),repeat:"7d"})).status,400);
  runtime.EUREKA_LOCAL_READ_ONLY="true";
  assert.equal((await call(runtime,"POST","/personal-calendar",alice,{...input,requestId:crypto.randomUUID()})).status,403);
  assert.equal((await call(runtime,"GET","/personal-calendar",alice)).data.events.length,1);
});

test("boards partagés : routes authentifiées et verrou exclusif",async()=>{
  const runtime=env(),sqlite=runtime.DB.sqlite;
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Membre","board-member@example.ch");
  const stranger=await register(runtime,"Tiers","board-stranger@example.ch");
  const memberId=sqlite.prepare("SELECT id FROM users WHERE email=?").get("board-member@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"BOARD-001",title:"Projet board",summary:"Test",participantIds:[memberId]});
  const projectId=project.data.id,path=`/global-projects/${projectId}/boards`;
  assert.equal((await call(runtime,"GET",path,owner)).status,404);
  sqlite.exec(readFileSync(new URL("../drizzle/0019_shared_boards.sql",import.meta.url),"utf8"));
  runtime.SHARED_BOARDS_ENABLED="true";
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/accept`,member,{})).status,200);
  const imported=await call(runtime,"POST",`${path}/import`,owner,{browserId:"browser",importKey:"key",document:{id:"local",name:"Board",summary:"",pages:[]}});
  assert.equal(imported.status,200);
  const board=imported.data.board;
  assert.equal((await call(runtime,"GET",path,stranger)).status,403);
  assert.equal((await call(runtime,"GET",path,member)).data.boards.length,1);
  const lock=await call(runtime,"POST",`${path}/${board.id}/lock`,owner);
  assert.equal(lock.status,200);
  assert.equal((await call(runtime,"POST",`${path}/${board.id}/lock`,member)).status,403);
  sqlite.prepare("INSERT INTO global_project_permissions (project_id,user_id,can_modify) VALUES (?,?,1) ON CONFLICT(project_id,user_id) DO UPDATE SET can_modify=1").run(projectId,memberId);
  assert.equal((await call(runtime,"POST",`${path}/${board.id}/lock`,member)).status,409);
  assert.equal((await call(runtime,"PUT",`${path}/${board.id}`,owner,{token:lock.data.token,revision:board.revision,document:{...board.document,name:"Modifié"}})).status,200);
  runtime.EUREKA_LOCAL_READ_ONLY="true";
  assert.equal((await call(runtime,"POST",`${path}/${board.id}/lock/renew`,owner,{token:lock.data.token})).status,403);
});

test("item engagement projet : droits, notifications existantes et révocation",async()=>{
  const runtime=env(true),sqlite=runtime.DB.sqlite;
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Membre","engagement-member@example.ch");
  const stranger=await register(runtime,"Tiers","engagement-stranger@example.ch");
  const memberId=sqlite.prepare("SELECT id FROM users WHERE email=?").get("engagement-member@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"ENG-001",title:"Projet privé",summary:"Confidentiel",participantIds:[memberId]});
  assert.equal(project.status,201);
  const projectId=project.data.id;
  const input={projectId,kind:"project",itemId:projectId,label:"Usurpé",subscribed:true,pinned:true};
  assert.equal((await call(runtime,"PUT","/item-engagement",member,input)).status,404);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/accept`,member,{})).status,200);
  const saved=await call(runtime,"PUT","/item-engagement",member,input);
  assert.equal(saved.status,200);
  assert.deepEqual(saved.data.item,{projectId,kind:"project",itemId:projectId,label:"Projet privé",subscribed:true,pinned:true});
  assert.deepEqual((await call(runtime,"GET","/item-engagement",member)).data.items,[saved.data.item]);
  assert.deepEqual((await call(runtime,"GET","/item-engagement",stranger)).data.items,[]);
  assert.equal((await call(runtime,"PUT","/item-engagement",stranger,input)).status,404);
  assert.equal((await call(runtime,"PUT","/item-engagement",member,{...input,kind:"task"})).status,404);
  assert.equal((await call(runtime,"PUT","/item-engagement",member,{...input,itemId:"autre"})).status,404);
  const ownerId=sqlite.prepare("SELECT id FROM users WHERE email=?").get("fael@example.ch").id;
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title,created_by) VALUES (?,?,?,?)").run("task-pin",projectId,"Tâche privée",ownerId);
  sqlite.prepare("INSERT INTO global_project_task_subjects (id,project_id,name,created_by) VALUES (?,?,?,?)").run("subject-pin",projectId,"Volet privé",ownerId);
  for(const [kind,itemId,label] of [["task","task-pin","Tâche privée"],["subject","subject-pin","Volet privé"]]){
    const pinned=await call(runtime,"PUT","/item-engagement",member,{projectId,kind,itemId,label:"Usurpé",subscribed:false,pinned:true});
    assert.equal(pinned.status,200);assert.equal(pinned.data.item.label,label);
    assert.equal((await call(runtime,"PUT","/item-engagement",stranger,{projectId,kind,itemId,subscribed:false,pinned:true})).status,404);
  }
  assert.equal((await call(runtime,"GET","/item-engagement",member)).data.items.length,3);
  sqlite.prepare("DELETE FROM global_project_tasks WHERE id=?").run("task-pin");
  assert.equal((await call(runtime,"GET","/item-engagement",member)).data.items.length,2);
  assert.equal((await call(runtime,"PUT","/item-engagement",member,{projectId,kind:"board",itemId:"missing",subscribed:false,pinned:true})).status,404);
  sqlite.exec(readFileSync(new URL("../drizzle/0019_shared_boards.sql",import.meta.url),"utf8"));
  runtime.SHARED_BOARDS_ENABLED="true";
  const createdBoard=await call(runtime,"POST",`/global-projects/${projectId}/boards/import`,owner,{browserId:"browser",importKey:"board-pin",document:{id:"local-board",name:"Board privé",summary:"",pages:[]}});
  assert.equal(createdBoard.status,200);
  const boardId=createdBoard.data.board.id;
  const boardPin=await call(runtime,"PUT","/item-engagement",member,{projectId,kind:"board",itemId:boardId,subscribed:false,pinned:true});
  assert.equal(boardPin.status,200);assert.equal(boardPin.data.item.label,"Board privé");
  assert.equal((await call(runtime,"GET","/item-engagement",member)).data.items.length,3);
  sqlite.prepare("UPDATE shared_boards SET deleted=1 WHERE id=?").run(boardId);
  assert.equal((await call(runtime,"GET","/item-engagement",member)).data.items.length,2);

  // Seed explicitly: no automatic project event producer is connected.
  const insert=sqlite.prepare("INSERT INTO item_engagement_events (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,cancelled) VALUES (?,?,?,?,?,?,?,?,0)");
  insert.run("event/1",projectId,"project",projectId,ownerId,"updated","Message privé","2020-01-01T00:00:00.000Z");
  insert.run("future",projectId,"project",projectId,ownerId,"deadline","Pas encore","9999-01-01T00:00:00.000Z");
  const deliver=sqlite.prepare("INSERT INTO item_engagement_notifications (event_id,user_id) VALUES (?,?)");
  deliver.run("event/1",memberId);deliver.run("future",memberId);
  const notifications=(await call(runtime,"GET","/notifications",member)).data.notifications;
  const event=notifications.find(entry=>entry.kind==="item_engagement");
  assert.equal(event.message,"Message privé");
  assert.equal(event.id,"item-engagement:event%2F1");
  assert.equal(notifications.filter(entry=>entry.kind==="item_engagement").length,1);
  assert.equal((await call(runtime,"PATCH",`/notifications/${event.id}`,stranger,{})).status,404);
  assert.equal((await call(runtime,"PATCH","/notifications/item-engagement:future",member,{})).status,404);
  assert.equal((await call(runtime,"PATCH",`/notifications/${event.id}`,member,{})).status,200);
  assert.ok((await call(runtime,"GET","/notifications",member)).data.notifications.find(entry=>entry.id===event.id).read_at);
  sqlite.exec(readFileSync(new URL("../drizzle/0022_task_project_activity.sql",import.meta.url),"utf8"));
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title,due_at,created_by) VALUES (?,?,?,?,?)").run("due-task",projectId,"Date à vérifier","2020-01-02",ownerId);
  const taskNotifications=(await call(runtime,"GET","/notifications",member)).data.notifications;
  assert.ok(taskNotifications.some(entry=>entry.message==="Tâche ajoutée : Date à vérifier"));
  const reminder=taskNotifications.find(entry=>entry.message.startsWith("Échéance le ")&&entry.message.includes("Date à vérifier"));
  assert.ok(reminder);
  assert.equal((await call(runtime,"PATCH",`/notifications/${reminder.id}`,stranger,{})).status,404);
  assert.equal((await call(runtime,"PATCH",`/notifications/${reminder.id}`,member,{})).status,200);
  assert.ok((await call(runtime,"GET","/notifications",member)).data.notifications.find(entry=>entry.id===reminder.id).read_at);
  sqlite.prepare("UPDATE global_project_tasks SET due_at=NULL WHERE id=?").run("due-task");
  assert.ok(!(await call(runtime,"GET","/notifications",member)).data.notifications.some(entry=>entry.id===reminder.id));

  sqlite.prepare("UPDATE global_project_participants SET status='pending' WHERE project_id=? AND user_id=?").run(projectId,memberId);
  assert.deepEqual((await call(runtime,"GET","/item-engagement",member)).data.items,[]);
  assert.ok(!(await call(runtime,"GET","/notifications",member)).data.notifications.some(entry=>entry.id===event.id));
  assert.equal((await call(runtime,"PATCH",`/notifications/${event.id}`,member,{})).status,404);
  assert.equal((await call(runtime,"PUT","/item-engagement",member,input)).status,404);
  sqlite.prepare("UPDATE global_project_participants SET status='accepted' WHERE project_id=? AND user_id=?").run(projectId,memberId);
  sqlite.prepare("UPDATE users SET status='disabled' WHERE id=?").run(memberId);
  assert.equal((await call(runtime,"GET","/item-engagement",member)).status,403);
  assert.equal((await call(runtime,"GET","/notifications",member)).status,403);
});

test("item engagement désactivé sans migration préserve les notifications existantes",async()=>{
  const runtime=env(),sqlite=runtime.DB.sqlite;
  assert.equal(sqlite.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'item_engagement_%'").get().n,0);
  const member=await register(runtime,"Membre","disabled-engagement@example.ch");
  const userId=sqlite.prepare("SELECT id FROM users WHERE email=?").get("disabled-engagement@example.ch").id;
  sqlite.prepare("INSERT INTO notifications (id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?)").run("item-engagement:legacy",userId,"legacy","Ancienne","Préservée","/");
  for(const flag of [undefined,"false","TRUE","1",""]){
    runtime.ITEM_ENGAGEMENT_ENABLED=flag;
    const before=runtime.DB.queries.length;
    assert.equal((await call(runtime,"GET","/item-engagement",member)).status,404);
    assert.equal((await call(runtime,"PUT","/item-engagement",member,{projectId:"p",kind:"project",itemId:"p",subscribed:true,pinned:true})).status,404);
    assert.equal((await call(runtime,"GET","/item-engagement","")).status,404);
    const list=await call(runtime,"GET","/notifications",member);
    assert.equal(list.status,200);
    assert.ok(list.data.notifications.some(notification=>notification.id==="item-engagement:legacy"));
    assert.equal((await call(runtime,"PATCH","/notifications/item-engagement:legacy",member,{})).status,200);
    assert.ok(!runtime.DB.queries.slice(before).some(sql=>/item_engagement_/i.test(sql)));
  }
});

test("item engagement : le runtime Supabase transmet le flag serveur",async()=>{
  const runtime=env(true),sqlite=runtime.DB.sqlite;
  await register(runtime,"Membre","supabase-engagement@example.ch");
  sqlite.exec("ALTER TABLE users ADD COLUMN supabase_auth_id TEXT");
  sqlite.prepare("UPDATE users SET supabase_auth_id=? WHERE email=?").run("supabase-test","supabase-engagement@example.ch");
  const sql={async unsafe(query,values){const statement=sqlite.prepare(query.replace(/\$\d+/g,"?"));if(/^\s*SELECT\b/i.test(query))return statement.all(...values);return {count:Number(statement.run(...values).changes)};}};
  const options={sql,authUserId:"supabase-test",baseUrl:"https://example.test",serviceKey:"unused"};
  const request=()=>new Request("https://example.test/api/v1/item-engagement");
  const previous=process.env.ITEM_ENGAGEMENT_ENABLED;
  try{
    delete process.env.ITEM_ENGAGEMENT_ENABLED;
    assert.equal((await handleSupabaseV1(request(),options)).status,404);
    process.env.ITEM_ENGAGEMENT_ENABLED="true";
    const response=await handleSupabaseV1(request(),options);
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{items:[]});
  }finally{
    if(previous===undefined)delete process.env.ITEM_ENGAGEMENT_ENABLED;
    else process.env.ITEM_ENGAGEMENT_ENABLED=previous;
  }
});

test("commissions : accès réservé, validation et protection contre les modifications concurrentes",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Membre","member@example.ch");
  const path="/finance/commission-settings";
  assert.equal((await call(runtime,"GET",path,member)).status,403);
  const initial=await call(runtime,"GET",path,owner);
  assert.deepEqual(initial.data,{settings:{eurekaBasisPoints:null,tradeBasisPoints:{}},revision:0});
  const settings={eurekaBasisPoints:1250,tradeBasisPoints:{"trade-rd-horlogerie":2500}};
  assert.equal((await call(runtime,"PUT",path,member,{settings,revision:0})).status,403);
  assert.equal((await call(runtime,"PUT",path,owner,{settings,revision:0})).status,200);
  assert.deepEqual((await call(runtime,"GET",path,owner)).data,{settings,revision:1});
  assert.equal((await call(runtime,"PUT",path,owner,{settings,revision:0})).status,409);
  assert.equal((await call(runtime,"PUT",path,owner,{settings:{...settings,eurekaBasisPoints:8000},revision:1})).status,400);
  assert.equal((await call(runtime,"PUT",path,owner,{settings:{...settings,tradeBasisPoints:{"unknown":5}},revision:1})).status,400);
  assert.equal((await call(runtime,"PUT",path,owner,{settings:{...settings,eurekaBasisPoints:12.5},revision:1})).status,400);
  assert.deepEqual((await call(runtime,"GET",path,owner)).data,{settings,revision:1});
});

test("comptes Eurêka, permissions et workflow persistant",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Fael Mendi","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  assert.equal((await call(runtime,"GET","/session",owner)).data.currentUser.globalAdmin,true);
  const created=await call(runtime,"POST","/trades",owner,{name:"Automobile"});assert.equal(created.status,201);assert.equal(created.data.empty,true);
  const tradeId=created.data.id;
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM admin_invitations WHERE trade_id=?").get(tradeId).count,0);
  const invitedAdmin=await call(runtime,"POST","/admin-invitations",owner,{displayName:"Admin Auto",email:"admin.auto@example.ch",role:"admin_metier",tradeId});assert.equal(invitedAdmin.status,201);
  const admin=await register(runtime,"Admin Auto","admin.auto@example.ch","Motdepasse2",{invitationCode:invitedAdmin.data.invitationCode});
  const pendingAdmin=(await call(runtime,"GET","/session",admin)).data;
  assert.equal(pendingAdmin.memberships.length,0);
  assert.equal(pendingAdmin.pendingAdminInvitation.role,"admin_metier");
  const invitation=(await call(runtime,"GET","/session",owner)).data.adminInvitations.find(item=>item.email==="admin.auto@example.ch");
  assert.ok(invitation?.account_user_id);
  const approvedAdmin=await call(runtime,"PATCH",`/admin-invitations/${invitation.id}/decision`,owner,{decision:"accepted",userId:invitation.account_user_id});
  assert.equal(approvedAdmin.status,200);
  assert.equal((await call(runtime,"GET","/session",admin)).data.memberships[0].trade_id,tradeId);

  async function acceptMember(name,email,role){
    const account=await register(runtime,name,email);
    const request=await call(runtime,"POST","/membership-requests",account,await form({tradeId,role,message:"Test"},`${role}.pdf`));assert.equal(request.status,201);
    const decision=await call(runtime,"PATCH",`/membership-requests/${request.data.id}/decision`,admin,{decision:"accepted"});assert.equal(decision.status,200);
    return {account,membership:(await call(runtime,"GET","/session",account)).data.memberships[0]};
  }
  const mandataire=await acceptMember("Mandataire Test","mand@example.ch","mandataire");
  const freelance=await acceptMember("Freelance Test","free@example.ch","freelance");
  const freelance2=await acceptMember("Freelance Deux","free2@example.ch","freelance");
  const freelanceSession=(await call(runtime,"GET","/session",freelance.account)).data;
  const freelance2Session=(await call(runtime,"GET","/session",freelance2.account)).data;
  assert.notEqual(freelanceSession.currentUser.id,freelance2Session.currentUser.id);
  assert.equal(freelanceSession.memberships[0].role,"freelance");
  assert.equal(freelance2Session.memberships[0].role,"freelance");
  assert.equal((await call(runtime,"POST","/trades",freelance.account,{name:"Interdit"})).status,403);
  await call(runtime,"POST","/auth/logout",freelance.account,{});
  assert.equal((await call(runtime,"GET","/session",freelance.account)).status,401);
  assert.equal((await call(runtime,"GET","/session",freelance2.account)).status,200);
  const relogin=await call(runtime,"POST","/auth/login","",{email:"free@example.ch",password:"Motdepasse1"});
  assert.equal(relogin.status,200);
  freelance.account=relogin.cookie;
  runtime.DB.sqlite.prepare("UPDATE trade_memberships SET project_class='C',credits=50 WHERE id=?").run(freelance.membership.id);
  const foreign=await register(runtime,"Freelance Horlogerie","foreign@example.ch");
  const foreignRequest=await call(runtime,"POST","/membership-requests",foreign,await form({tradeId:"trade-rd-horlogerie",role:"freelance"},"foreign.pdf"));assert.equal(foreignRequest.status,201);

  const quoteRequest=await call(runtime,"POST","/quote-requests",mandataire.account,await form({tradeId,personalNumber:"DEV-001",projectName:"Projet réel"},"demande.pdf"));assert.equal(quoteRequest.status,201);
  const quote=await call(runtime,"POST","/quotes",admin,{requestId:quoteRequest.data.id,projectClass:"C",requiredCredits:30,amountCents:1250000,eurekaNumber:"EUR-001",projectName:"Projet réel"});assert.equal(quote.status,201);
  assert.equal((await call(runtime,"PATCH",`/quotes/${quote.data.id}/payment`,mandataire.account,{payerName:"Test",paymentMethod:"transfer"})).status,409);
  assert.equal((await call(runtime,"PATCH",`/quotes/${quote.data.id}/accept`,freelance.account,{})).status,403);
  const accepted=await call(runtime,"PATCH",`/quotes/${quote.data.id}/accept`,mandataire.account,{});assert.equal(accepted.status,200);
  assert.equal(accepted.data.paymentStatus,"pending");
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM missions WHERE quote_id=?").get(quote.data.id).count,0);
  assert.equal((await call(runtime,"GET","/session",mandataire.account)).data.quotes.find(q=>q.id===quote.data.id).payment_status,"pending");
  assert.equal((await call(runtime,"PATCH",`/quotes/${quote.data.id}/payment`,freelance.account,{payerName:"Test",paymentMethod:"transfer"})).status,403);
  assert.equal((await call(runtime,"PATCH",`/quotes/${quote.data.id}/payment`,mandataire.account,{payerName:"",paymentMethod:"transfer"})).status,400);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM missions WHERE quote_id=?").get(quote.data.id).count,0);
  const paid=await call(runtime,"PATCH",`/quotes/${quote.data.id}/payment`,mandataire.account,{payerName:"Mandataire Test",paymentMethod:"transfer"});assert.equal(paid.status,200);assert.equal(paid.data.paymentStatus,"validated");
  const repeated=await call(runtime,"PATCH",`/quotes/${quote.data.id}/payment`,mandataire.account,{payerName:"Mandataire Test",paymentMethod:"transfer"});assert.equal(repeated.data.missionId,paid.data.missionId);
  assert.equal((await call(runtime,"GET","/session",freelance.account)).data.missions.some(m=>m.id===paid.data.missionId),true);
  assert.equal((await call(runtime,"GET","/session",mandataire.account)).data.quotes.find(q=>q.id===quote.data.id).payment_status,"validated");
  const denied=await call(runtime,"POST",`/missions/${paid.data.missionId}/applications`,foreign,{});assert.equal(denied.status,403);
  const applied=await call(runtime,"POST",`/missions/${paid.data.missionId}/applications`,freelance.account,{});assert.equal(applied.status,201);
  const assigned=await call(runtime,"POST",`/missions/${paid.data.missionId}/assign`,mandataire.account,{applicationId:applied.data.id});assert.equal(assigned.status,201);
  const duplicate=await call(runtime,"POST",`/missions/${paid.data.missionId}/assign`,mandataire.account,{applicationId:applied.data.id});assert.notEqual(duplicate.status,201);
  const project=runtime.DB.sqlite.prepare("SELECT * FROM projects WHERE id=?").get(assigned.data.projectId);assert.equal(project.trade_id,tradeId);assert.equal(project.freelancer_membership_id,freelance.membership.id);
  assert.equal(runtime.DB.sqlite.prepare("SELECT reserved_credits FROM trade_memberships WHERE id=?").get(freelance.membership.id).reserved_credits,30);
  const globalProject=runtime.DB.sqlite.prepare("SELECT status FROM global_projects WHERE id=?").get(assigned.data.projectId);assert.equal(globalProject.status,"active");
  const globalParticipants=runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM global_project_participants WHERE project_id=? AND status='accepted'").get(assigned.data.projectId);assert.equal(globalParticipants.count,2);
  const specification=runtime.DB.sqlite.prepare("SELECT content_json FROM global_project_specifications WHERE project_id=?").get(assigned.data.projectId);assert.equal(JSON.parse(specification.content_json).requiredCredits,"30");
  const foreignId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("foreign@example.ch").id;
  runtime.DB.sqlite.prepare("INSERT INTO trade_memberships (id,trade_id,user_id,role,status) VALUES (?,?,?,'admin_metier','active')").run("other-trade-admin","trade-rd-horlogerie",foreignId);
  const projectId=assigned.data.projectId;
  const ownerId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("fael@example.ch").id;
  const adminId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("admin.auto@example.ch").id;
  const freelance2Id=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("free2@example.ch").id;
  const mandataireId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("mand@example.ch").id;
  runtime.DB.sqlite.prepare("INSERT INTO global_project_participants (project_id,user_id,status) VALUES (?,?,'accepted')").run(projectId,ownerId);
  runtime.DB.sqlite.prepare("INSERT INTO global_project_participants (project_id,user_id,status) VALUES (?,?,'accepted')").run(projectId,freelance2Id);
  runtime.DB.sqlite.prepare("INSERT INTO global_project_participants (project_id,user_id,status) VALUES (?,?,'pending')").run(projectId,adminId);
  runtime.DB.sqlite.prepare("INSERT INTO trade_memberships (id,trade_id,user_id,role,status,project_class) VALUES (?,?,?,'freelance','active','D')").run("mandataire-second-role",tradeId,mandataireId);
  runtime.DB.sqlite.prepare("INSERT INTO global_project_notebooks (id,project_id,name,created_by) VALUES (?,?,?,?)").run("trade-notebook",projectId,"Carnet métier",ownerId);
  const visible=async cookie=>(await call(runtime,"GET","/session",cookie)).data.globalProjects.some(item=>item.id===projectId);
  assert.equal(await visible(owner),false);
  assert.equal(await visible(admin),true);
  assert.equal((await call(runtime,"GET","/session",admin)).data.globalProjects.find(item=>item.id===projectId).my_status,"accepted");
  assert.equal(await visible(freelance.account),true);
  assert.equal(await visible(mandataire.account),true);
  assert.equal(await visible(foreign),false);
  assert.equal(await visible(freelance2.account),false);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/specification`,owner)).status,404);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/specification`,admin)).status,200);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/specification`,mandataire.account)).status,200);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/specification`,freelance.account)).status,200);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/specification`,foreign)).status,404);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/specification`,freelance2.account)).status,404);
  assert.equal((await call(runtime,"GET","/session",owner)).data.projects.some(item=>item.id===projectId),false);
  assert.equal((await call(runtime,"GET","/project-tools",owner)).data.notebooks.some(item=>item.id==="trade-notebook"),false);
  assert.equal((await call(runtime,"GET","/project-tools",admin)).data.notebooks.some(item=>item.id==="trade-notebook"),true);
});

test("gestion de l’accès d’un membre limitée au métier, durée et réactivation",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Propriétaire","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const admin=await register(runtime,"Admin métier","admin-test@example.ch");
  const member=await register(runtime,"Membre","member-test@example.ch");
  const outsider=await register(runtime,"Autre","outsider-test@example.ch");
  const db=runtime.DB.sqlite;
  const userId=email=>db.prepare("SELECT id FROM users WHERE email=?").get(email).id;
  const adminId=userId("admin-test@example.ch"),memberId=userId("member-test@example.ch");
  const trade="trade-rd-horlogerie";
  const otherTrade=(await call(runtime,"POST","/trades",owner,{name:"Autre métier"})).data.id;
  const insert=db.prepare("INSERT INTO trade_memberships (id,trade_id,user_id,role,status,project_class) VALUES (?,?,?,?, 'active',?)");
  insert.run("admin-member",trade,adminId,"admin_metier",null);
  insert.run("member-one",trade,memberId,"freelance","D");
  insert.run("member-other",otherTrade,memberId,"mandataire",null);
  insert.run("foreign-member",otherTrade,userId("outsider-test@example.ch"),"freelance","D");
  const access=(cookie,id,payload)=>call(runtime,"PATCH",`/members/${id}/access`,cookie,payload);
  assert.equal((await access(outsider,"member-one",{status:"suspended",durationDays:2})).status,403);
  assert.equal((await access(admin,"foreign-member",{status:"suspended",durationDays:2})).status,403);
  assert.equal((await access(admin,"admin-member",{status:"suspended",durationDays:2})).status,404);
  assert.equal((await access(admin,"member-one",{status:"suspended",durationDays:0})).status,400);
  const suspended=await access(admin,"member-one",{status:"suspended",durationDays:2});
  assert.equal(suspended.status,200);
  assert.ok(Date.parse(suspended.data.suspendedUntil)>Date.now());
  assert.deepEqual((await call(runtime,"GET","/session",member)).data.memberships.map(item=>item.id),["member-other"]);
  const listed=(await call(runtime,"GET","/session",admin)).data.users.find(item=>item.membership_id==="member-one");
  assert.equal(listed.membership_status,"suspended");
  assert.equal(listed.suspended_until,suspended.data.suspendedUntil);
  assert.equal((await call(runtime,"POST","/membership-requests",member,await form({tradeId:trade,role:"mandataire"}))).status,409);
  assert.equal((await access(admin,"member-one",{status:"active"})).status,200);
  assert.equal(db.prepare("SELECT suspended_until FROM trade_memberships WHERE id='member-one'").get().suspended_until,null);
  assert.equal((await access(admin,"member-one",{status:"suspended"})).status,200);
  assert.equal(db.prepare("SELECT suspended_until FROM trade_memberships WHERE id='member-one'").get().suspended_until,null);
  db.prepare("UPDATE trade_memberships SET suspended_until=? WHERE id='member-one'").run("2000-01-01T00:00:00.000Z");
  await call(runtime,"GET","/session",admin);
  assert.equal(db.prepare("SELECT status FROM trade_memberships WHERE id='member-one'").get().status,"suspended");
  runtime.EUREKA_LOCAL_READ_ONLY="true";
  await call(runtime,"GET","/session",member);
  assert.equal(db.prepare("SELECT status FROM trade_memberships WHERE id='member-one'").get().status,"suspended");
  delete runtime.EUREKA_LOCAL_READ_ONLY;
  assert.ok((await call(runtime,"GET","/session",member)).data.memberships.some(item=>item.id==="member-one"));
  assert.equal(db.prepare("SELECT status FROM trade_memberships WHERE id='member-one'").get().status,"active");
  assert.equal((await access(admin,"member-one",{status:"archived"})).status,200);
  assert.equal((await access(admin,"member-one",{status:"active"})).status,404);
  assert.equal(db.prepare("SELECT status FROM trade_memberships WHERE id='member-other'").get().status,"active");
  assert.ok(db.prepare("SELECT id FROM users WHERE id=?").get(memberId));
  const renewed=await call(runtime,"POST","/membership-requests",member,await form({tradeId:trade,role:"freelance"}));
  assert.equal(renewed.status,201);
  assert.equal((await call(runtime,"PATCH",`/membership-requests/${renewed.data.id}/decision`,admin,{decision:"accepted"})).status,200);
  assert.equal(db.prepare("SELECT status FROM trade_memberships WHERE id='member-one'").get().status,"active");
  db.prepare("UPDATE trade_memberships SET status='rejected' WHERE id='member-one'").run();
  const retried=await call(runtime,"POST","/membership-requests",member,await form({tradeId:trade,role:"freelance"}));
  assert.equal(retried.status,201);
  assert.equal((await call(runtime,"PATCH",`/membership-requests/${retried.data.id}/decision`,admin,{decision:"accepted"})).status,200);
  assert.equal(db.prepare("SELECT status FROM trade_memberships WHERE id='member-one'").get().status,"active");
});

test("résumé de session charge identité et droits sans les détails des projets",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Fael Mendi","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const summary=await call(runtime,"GET","/session/summary",owner);
  assert.equal(summary.status,200);
  assert.equal(summary.data.currentUser.globalAdmin,true);
  assert.equal(summary.data.currentUser.name,"Fael Mendi");
  assert.deepEqual(summary.data.memberships,[]);
  assert.equal(Object.hasOwn(summary.data,"globalProjects"),false);
});

test("checklists personnelles : création, mise à jour et isolation",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const other=await register(runtime,"Autre","autre@example.ch");
  const payload={name:"Ma liste",items:[{id:"one",label:"Première étape",done:false}]};
  assert.equal((await call(runtime,"POST","/personal-checklists",owner,{name:"Vide",items:[]})).status,400);
  assert.equal((await call(runtime,"POST","/personal-checklists",owner,{name:"Doublon",items:[payload.items[0],payload.items[0]]})).status,400);
  const created=await call(runtime,"POST","/personal-checklists",owner,payload);
  assert.equal(created.status,201);
  assert.equal((await call(runtime,"GET","/personal-checklists",other)).data.checklists.length,0);
  assert.equal((await call(runtime,"PATCH",`/personal-checklists/${created.data.id}`,other,payload)).status,404);
  assert.equal((await call(runtime,"DELETE",`/personal-checklists/${created.data.id}`,other)).status,404);
  const update={name:"Liste modifiée",items:[{...payload.items[0],done:true}]};
  assert.equal((await call(runtime,"PATCH",`/personal-checklists/${created.data.id}`,owner,update)).status,200);
  const saved=(await call(runtime,"GET","/personal-checklists",owner)).data.checklists[0];
  assert.equal(saved.name,update.name);
  assert.deepEqual(saved.items,update.items);
  assert.equal((await call(runtime,"DELETE",`/personal-checklists/${created.data.id}`,owner)).status,200);
  assert.equal((await call(runtime,"GET","/personal-checklists",owner)).data.checklists.length,0);
});

test("outils de projet synchronisés et réservés aux participants",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Participant","participant@example.ch");
  const outsider=await register(runtime,"Externe","externe@example.ch");
  const memberId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("participant@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"TOOLS-001",title:"Projet outils",summary:"Projet partagé",participantIds:[memberId]});
  const projectId=project.data.id;
  const notebook=await call(runtime,"POST",`/global-projects/${projectId}/notebooks`,owner,{name:"Bloc partagé"});
  const checklist=await call(runtime,"POST",`/global-projects/${projectId}/checklists`,owner,{name:"Contrôle",items:[{id:"one",label:"Vérifier",done:false}]});
  assert.equal(notebook.status,201);assert.equal(checklist.status,201);
  assert.equal((await call(runtime,"GET","/project-tools",member)).data.notebooks.length,0);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/notebooks/${notebook.data.id}/notes`,member)).status,404);
  assert.equal((await call(runtime,"GET","/project-tools",outsider)).data.checklists.length,0);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/checklists`,outsider,{name:"Interdite",items:[{id:"one",label:"Vérifier",done:false}]})).status,404);
  await call(runtime,"POST",`/global-projects/${projectId}/accept`,member,{});
  const tools=(await call(runtime,"GET","/project-tools",member)).data;
  assert.equal(tools.notebooks[0].id,notebook.data.id);assert.equal(tools.checklists[0].id,checklist.data.id);
  const memberChecklist=await call(runtime,"POST",`/global-projects/${projectId}/checklists`,member,{name:"Liste du participant",items:[{id:"step",label:"Contrôler",done:false}]});
  assert.equal(memberChecklist.status,201);
  const reloaded=(await call(runtime,"GET",`/global-projects/${projectId}/checklists`,owner)).data.checklists;
  assert.deepEqual(reloaded.find(item=>item.id===memberChecklist.data.id)?.items,[{id:"step",label:"Contrôler",done:false}]);
  const note=await call(runtime,"POST",`/global-projects/${projectId}/notes`,member,{notebookId:notebook.data.id,title:"Note",subject:"Sujet",description:"Texte"});
  assert.equal(note.status,201);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/notebooks/${notebook.data.id}/notes`,owner)).data.notes[0].id,note.data.id);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/notebooks/${notebook.data.id}/notes`,outsider)).status,404);
  assert.equal((await call(runtime,"PATCH",`/global-notes/${note.data.id}`,outsider,{status:"treated"})).status,404);
  assert.equal((await call(runtime,"PATCH",`/global-notes/${note.data.id}`,owner,{status:"treated"})).status,200);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/notebooks/${notebook.data.id}/notes`,member)).data.notes[0].status,"treated");
  const payload={name:"Contrôle",items:[{id:"one",label:"Vérifier",done:true}],updatedAt:checklist.data.updated_at};
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/checklists/${checklist.data.id}`,member,payload)).status,403);
  assert.equal((await call(runtime,"PUT",`/global-projects/${projectId}/permissions/${memberId}`,owner,{canModify:true,canDelete:false})).status,200);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/checklists/${checklist.data.id}`,member,payload)).status,200);
  assert.equal((await call(runtime,"GET",`/global-projects/${projectId}/checklists`,owner)).data.checklists.find(item=>item.id===checklist.data.id).items[0].done,true);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/checklists/${checklist.data.id}`,owner,payload)).status,409);
  assert.equal((await call(runtime,"DELETE",`/global-projects/${projectId}/checklists/${checklist.data.id}`,outsider)).status,404);
});

test("utilisations individuelles et historique partagé des checklists",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Participant","participant@example.ch");
  const outsider=await register(runtime,"Externe","externe@example.ch");
  const memberId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("participant@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"USES-001",title:"Projet",summary:"Projet de test",participantIds:[memberId]});
  const projectId=project.data.id;
  const checklist=await call(runtime,"POST",`/global-projects/${projectId}/checklists`,owner,{name:"Contrôle",items:[{id:"a",label:"Point A",done:true},{id:"b",label:"Point B",done:false}]});
  const endpoint=`/global-projects/${projectId}/checklists/${checklist.data.id}/uses`;
  assert.equal((await call(runtime,"POST",endpoint,member,{})).status,404);
  await call(runtime,"POST",`/global-projects/${projectId}/accept`,member,{});
  const first=await call(runtime,"POST",endpoint,member,{});
  const second=await call(runtime,"POST",endpoint,owner,{});
  assert.equal(first.status,201);
  assert.deepEqual(first.data.items.map(item=>item.done),[false,false]);
  assert.equal(first.data.user_id,memberId);
  assert.equal((await call(runtime,"GET",endpoint,outsider)).status,404);
  assert.deepEqual((await call(runtime,"GET",endpoint,owner)).data.uses.map(use=>use.id),[second.data.id]);
  const update={name:"Inspection du matin",items:[{...first.data.items[0],done:true},first.data.items[1]],status:"draft",updatedAt:first.data.updated_at};
  assert.equal((await call(runtime,"PATCH",`/checklist-uses/${first.data.id}`,owner,update)).status,404);
  assert.equal((await call(runtime,"PATCH",`/checklist-uses/${first.data.id}`,member,{...update,name:""})).status,400);
  assert.equal((await call(runtime,"PATCH",`/checklist-uses/${first.data.id}`,member,{...update,items:[{...update.items[0],label:"Modifié"},update.items[1]]})).status,400);
  const saved=await call(runtime,"PATCH",`/checklist-uses/${first.data.id}`,member,update);
  assert.equal(saved.status,200);
  assert.equal((await call(runtime,"PATCH",`/checklist-uses/${first.data.id}`,member,update)).status,409);
  assert.equal((await call(runtime,"DELETE",`/checklist-uses/${first.data.id}`,member,{updatedAt:first.data.updated_at})).status,409);
  const completed=await call(runtime,"PATCH",`/checklist-uses/${first.data.id}`,member,{...update,status:"completed",updatedAt:saved.data.updated_at});
  assert.equal(completed.status,200);
  assert.ok(completed.data.completed_at);
  assert.equal((await call(runtime,"PATCH",`/checklist-uses/${first.data.id}`,member,{...update,updatedAt:completed.data.updated_at})).status,409);
  assert.equal((await call(runtime,"DELETE",`/checklist-uses/${first.data.id}`,member,{updatedAt:completed.data.updated_at})).status,409);
  const history=(await call(runtime,"GET",endpoint,owner)).data.uses.find(use=>use.id===first.data.id);
  assert.equal(history.name,"Inspection du matin");
  assert.equal(history.user_name,"Participant");
  assert.deepEqual(history.items.map(item=>item.done),[true,false]);
  const updated=await call(runtime,"PATCH",`/global-projects/${projectId}/checklists/${checklist.data.id}`,owner,{name:"Nouveau modèle",items:[{id:"c",label:"Autre point",done:false}],updatedAt:checklist.data.updated_at});
  assert.equal(updated.status,200);
  const unchanged=(await call(runtime,"GET",endpoint,owner)).data.uses.find(use=>use.id===first.data.id);
  assert.deepEqual(unchanged.items.map(item=>item.label),["Point A","Point B"]);
  const draft=await call(runtime,"PATCH",`/checklist-uses/${second.data.id}`,owner,{name:"Brouillon",items:second.data.items,status:"draft",updatedAt:second.data.updated_at});
  assert.equal(draft.status,200);
  assert.equal((await call(runtime,"DELETE",`/checklist-uses/${second.data.id}`,owner,{updatedAt:draft.data.updated_at})).status,200);
  assert.equal((await call(runtime,"GET",endpoint,owner)).data.uses.some(use=>use.id===second.data.id),false);
  const last=await call(runtime,"POST",endpoint,member,{});
  runtime.DB.sqlite.prepare("UPDATE global_projects SET status='archived' WHERE id=?").run(projectId);
  assert.equal((await call(runtime,"POST",endpoint,member,{})).status,409);
  assert.equal((await call(runtime,"DELETE",`/checklist-uses/${last.data.id}`,member,{updatedAt:last.data.updated_at})).status,409);
  assert.equal((await call(runtime,"GET",endpoint,member)).status,200);
});

test("explorateur de documents : dossiers imbriqués et droits d'accès",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Participant","participant@example.ch");
  const outsider=await register(runtime,"Externe","externe@example.ch");
  const memberId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("participant@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"DOC-001",title:"Projet",summary:"Projet de test",participantIds:[memberId]});
  const projectId=project.data.id;
  await call(runtime,"POST",`/global-projects/${projectId}/accept`,member,{});
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/folders`,member,{name:"Interdit"})).status,403);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/folders`,outsider,{name:"Interdit"})).status,404);
  const folders=[];
  for(let depth=0;depth<12;depth++){
    const result=await call(runtime,"POST",`/global-projects/${projectId}/folders`,owner,{name:`Niveau ${depth}`,parentId:folders.at(-1)});
    assert.equal(result.status,201);
    folders.push(result.data.id);
  }
  const upload=await call(runtime,"POST",`/global-projects/${projectId}/documents`,owner,await form({folderId:folders.at(-1)}));
  assert.equal(upload.status,201);
  const saved=(await call(runtime,"GET","/session",owner)).data.globalProjects.find(item=>item.id===projectId);
  assert.equal(saved.folders.length,12);
  assert.equal(saved.folders.find(folder=>folder.id===folders.at(-1)).parent_id,folders.at(-2));
  assert.equal(saved.documents.find(document=>document.id===upload.data.id).folder_id,folders.at(-1));
  assert.equal((await call(runtime,"DELETE",`/global-projects/${projectId}/folders/${folders[0]}`,owner)).status,409);
  const document=await handleV1Api(new Request(`https://example.test/api/v1/global-project-documents/${upload.data.id}/download`,{headers:{cookie:owner}}),runtime);
  assert.equal(document.status,200);
  assert.equal(await document.text(),"contenu");
  assert.equal((await handleV1Api(new Request(`https://example.test/api/v1/global-project-documents/${upload.data.id}/download`,{headers:{cookie:member}}),runtime)).status,403);
  assert.equal((await handleV1Api(new Request(`https://example.test/api/v1/global-project-documents/${upload.data.id}/download`,{headers:{cookie:outsider}}),runtime)).status,404);
  assert.equal((await call(runtime,"PUT",`/global-projects/${projectId}/permissions/${memberId}`,owner,{canImport:false,canExport:true,canMove:false,canDelete:false,canModify:false})).status,200);
  const memberDocument=await handleV1Api(new Request(`https://example.test/api/v1/global-project-documents/${upload.data.id}/download`,{headers:{cookie:member}}),runtime);
  assert.equal(memberDocument.status,200);
  assert.equal(await memberDocument.text(),"contenu");
});

test("suppression d'un volet avec ses tâches et documents",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Participant","participant@example.ch");
  const memberId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("participant@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"VOLET-001",title:"Projet",summary:"Projet de test",participantIds:[memberId]});
  const projectId=project.data.id;
  await call(runtime,"POST",`/global-projects/${projectId}/accept`,member,{});
  const subject=await call(runtime,"POST",`/global-projects/${projectId}/task-subjects`,owner,{name:"Marketing"});
  const task=await call(runtime,"POST",`/global-projects/${projectId}/tasks`,owner,{title:"Tâche à supprimer",subject:"Marketing"});
  const other=await call(runtime,"POST",`/global-projects/${projectId}/tasks`,owner,{title:"Tâche conservée",subject:"Autre"});
  const upload=await call(runtime,"POST",`/global-projects/${projectId}/tasks/${task.data.id}/documents`,owner,await form({}));
  assert.equal(upload.status,201);
  const key=runtime.DB.sqlite.prepare("SELECT storage_key FROM global_project_documents WHERE id=?").get(upload.data.id).storage_key;
  assert.equal((await call(runtime,"DELETE",`/global-projects/${projectId}/task-subjects/${subject.data.id}`,member)).status,403);
  assert.ok(runtime.BUCKET.data.has(key));
  assert.equal((await call(runtime,"DELETE",`/global-projects/${projectId}/task-subjects/${subject.data.id}`,owner)).status,200);
  assert.equal(runtime.BUCKET.data.has(key),false);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM global_project_documents WHERE id=?").get(upload.data.id).count,0);
  const remaining=(await call(runtime,"GET","/session",owner)).data.globalProjects[0];
  assert.equal(remaining.tasks.some(item=>item.id===task.data.id),false);
  assert.equal(remaining.tasks.some(item=>item.id===other.data.id),true);
  assert.equal(remaining.task_subjects.some(item=>item.id===subject.data.id),false);
  const legacy=await call(runtime,"POST",`/global-projects/${projectId}/tasks`,owner,{title:"Ancienne tâche",subject:"Ancien / volet"});
  runtime.DB.sqlite.prepare("DELETE FROM global_project_task_subjects WHERE project_id=? AND name=?").run(projectId,"Ancien / volet");
  const legacyId=`legacy-${projectId}-Ancien / volet`;
  assert.equal((await call(runtime,"DELETE",`/global-projects/${projectId}/task-subjects/${encodeURIComponent(legacyId)}`,owner)).status,200);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM global_project_tasks WHERE id=?").get(legacy.data.id).count,0);
});

test("notifications personnelles : tâches, séances, rappels et lecture persistante",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const member=await register(runtime,"Participant","participant@example.ch");
  const stranger=await register(runtime,"Externe","externe@example.ch");
  const memberId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("participant@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"NOT-001",title:"Projet",summary:"Projet de test",participantIds:[memberId]});
  const projectId=project.data.id;
  assert.ok((await call(runtime,"GET","/notifications",member)).data.notifications.some(item=>item.kind==="global_project_invitation"));
  await call(runtime,"POST",`/global-projects/${projectId}/accept`,member,{});
  const task=await call(runtime,"POST",`/global-projects/${projectId}/tasks`,owner,{title:"Tâche personnelle",subject:"Travail",assigneeUserId:memberId});
  assert.equal(task.status,201);
  const assigned=(await call(runtime,"GET","/notifications",member)).data.notifications.find(item=>item.kind==="global_task_assigned");
  assert.equal(assigned.message,"Tâche personnelle");
  assert.equal((await call(runtime,"PATCH",`/notifications/${assigned.id}`,stranger,{})).status,404);
  assert.equal((await call(runtime,"PATCH",`/notifications/${assigned.id}`,member,{})).status,200);
  assert.ok((await call(runtime,"GET","/session",member)).data.notifications.find(item=>item.id===assigned.id).read_at);
  assert.equal((await call(runtime,"GET","/notifications",stranger)).data.notifications.length,0);
  await call(runtime,"POST",`/global-projects/${projectId}/tasks/${task.data.id}/activity`,member,{comment:"En cours"});
  assert.ok((await call(runtime,"GET","/notifications",owner)).data.notifications.some(item=>item.title==="Nouveau commentaire sur une tâche"));

  const scheduledAt=new Date(Date.now()+90*60*1000).toISOString();
  const session=await call(runtime,"POST",`/global-projects/${projectId}/sessions`,owner,{title:"Réunion",scheduledAt,participantIds:[memberId,memberId]});
  assert.equal(session.status,201);
  const reminderId=`session-reminder:${session.data.id}:${memberId}`;
  const reminder=runtime.DB.sqlite.prepare("SELECT * FROM notifications WHERE id=?").get(reminderId);
  assert.equal(new Date(reminder.created_at).getTime(),new Date(scheduledAt).getTime()-60*60*1000);
  assert.equal((await call(runtime,"GET","/notifications",member)).data.notifications.filter(item=>item.kind==="global_session_assigned").length,1);
  assert.ok(!(await call(runtime,"GET","/notifications",member)).data.notifications.some(item=>item.id===reminderId));
  assert.equal((await call(runtime,"PATCH",`/notifications/${reminderId}`,member,{})).status,404);
  runtime.DB.sqlite.prepare("UPDATE notifications SET created_at=? WHERE id=?").run(new Date(Date.now()-1000).toISOString(),reminderId);
  assert.ok((await call(runtime,"GET","/notifications",member)).data.notifications.some(item=>item.id===reminderId));
  assert.equal((await call(runtime,"PATCH",`/notifications/${reminderId}`,member,{})).status,200);
  assert.ok((await call(runtime,"GET","/notifications",member)).data.notifications.find(item=>item.id===reminderId).read_at);

  const cancelled=await call(runtime,"POST",`/global-projects/${projectId}/sessions`,owner,{title:"À annuler",scheduledAt,participantIds:[memberId]});
  const cancelledReminder=`session-reminder:${cancelled.data.id}:${memberId}`;
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${cancelled.data.id}`,owner,{status:"cancelled"})).status,200);
  assert.equal(runtime.DB.sqlite.prepare("SELECT id FROM notifications WHERE id=?").get(cancelledReminder),undefined);
  assert.ok((await call(runtime,"GET","/notifications",member)).data.notifications.some(item=>item.kind==="global_session_updated"));
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${cancelled.data.id}`,owner,{status:"planned"})).status,200);
  assert.ok(runtime.DB.sqlite.prepare("SELECT id FROM notifications WHERE id=?").get(cancelledReminder));
  const close=await call(runtime,"POST",`/global-projects/${projectId}/sessions`,owner,{title:"Bientôt",scheduledAt:new Date(Date.now()+59*60*1000).toISOString(),participantIds:[memberId]});
  const later=await call(runtime,"POST",`/global-projects/${projectId}/sessions`,owner,{title:"Plus tard",scheduledAt:new Date(Date.now()+61*60*1000).toISOString(),participantIds:[memberId]});
  const visible=(await call(runtime,"GET","/notifications",member)).data.notifications;
  assert.ok(visible.some(item=>item.id===`session-reminder:${close.data.id}:${memberId}`));
  assert.ok(!visible.some(item=>item.id===`session-reminder:${later.data.id}:${memberId}`));
});

test("migration des rappels : séances existantes à venir uniquement",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  await register(runtime,"Participant","participant@example.ch");
  const memberId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("participant@example.ch").id;
  const ownerId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("fael@example.ch").id;
  const project=await call(runtime,"POST","/global-projects",owner,{projectNumber:"MIG-001",title:"Projet",summary:"Projet de test",participantIds:[memberId]});
  const insert=runtime.DB.sqlite.prepare("INSERT INTO global_project_sessions (id,project_id,title,scheduled_at,status,participant_ids,created_by) VALUES (?,?,?,?,?,?,?)");
  insert.run("old-future",project.data.id,"À venir",new Date(Date.now()+90*60*1000).toISOString(),"planned",JSON.stringify([memberId]),ownerId);
  insert.run("old-cancelled",project.data.id,"Annulée",new Date(Date.now()+90*60*1000).toISOString(),"cancelled",JSON.stringify([memberId]),ownerId);
  insert.run("old-past",project.data.id,"Passée",new Date(Date.now()-60*1000).toISOString(),"planned",JSON.stringify([memberId]),ownerId);
  runtime.DB.sqlite.exec(readFileSync(new URL("../drizzle/0014_notification_reminders.sql",import.meta.url),"utf8"));
  const reminders=runtime.DB.sqlite.prepare("SELECT id FROM notifications WHERE kind='global_session_reminder'").all();
  assert.deepEqual(reminders.map(item=>item.id),[`session-reminder:old-future:${memberId}`]);
});

test("projets globaux : invitations, accès participants et activation après tous les accords",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin Eurêka","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const firstParticipant=await register(runtime,"Participant Un","un@example.ch","Motdepasse2");
  const secondParticipant=await register(runtime,"Participant Deux","deux@example.ch","Motdepasse3");
  const outsider=await register(runtime,"Personne externe","externe@example.ch","Motdepasse4");
  const participantIds=["un@example.ch","deux@example.ch"].map(email=>runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get(email).id);
  const create=await call(runtime,"POST","/global-projects",owner,{projectNumber:"EUR-TEST-001",title:"Projet transverse",summary:"Résumé confidentiel aux participants.",participantIds});
  assert.equal(create.status,201);
  const projectId=create.data.id;
  assert.equal(runtime.DB.sqlite.prepare("SELECT status FROM global_projects WHERE id=?").get(projectId).status,"pending");
  assert.equal((await call(runtime,"POST","/global-projects",firstParticipant,{title:"Interdit",summary:"Non",participantIds:[participantIds[1]]})).status,403);
  const firstSession=(await call(runtime,"GET","/session",firstParticipant)).data;
  assert.equal(firstSession.globalProjects[0].title,"Projet transverse");
  assert.equal(firstSession.globalProjects[0].my_status,"pending");
  assert.ok(firstSession.notifications.some(notification=>notification.target_path===`/global-projects/${projectId}`));
  assert.equal((await call(runtime,"GET","/session",outsider)).data.globalProjects.length,0);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM notifications WHERE kind='global_project_invitation'").get().count,2);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/accept`,outsider,{})).status,403);
  const firstAcceptance=await call(runtime,"POST",`/global-projects/${projectId}/accept`,firstParticipant,{});
  assert.equal(firstAcceptance.status,200);
  assert.equal(firstAcceptance.data.status,"pending");
  assert.equal(runtime.DB.sqlite.prepare("SELECT status FROM global_projects WHERE id=?").get(projectId).status,"pending");
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks`,secondParticipant,{title:"Tâche avant confirmation"})).status,404);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks`,firstParticipant,{title:"Responsable en attente",assigneeUserId:participantIds[1]})).status,400);
  const secondAcceptance=await call(runtime,"POST",`/global-projects/${projectId}/accept`,secondParticipant,{});
  assert.equal(secondAcceptance.status,200);
  assert.equal(secondAcceptance.data.status,"active");
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM global_project_participants WHERE project_id=? AND status='accepted'").get(projectId).count,3);
  const session=await call(runtime,"POST",`/global-projects/${projectId}/sessions`,firstParticipant,{title:"Revue intermédiaire",scheduledAt:"2026-12-10T09:00:00.000Z",sessionType:"session",participantIds:[participantIds[1]]});
  assert.equal(session.status,201);
  assert.equal(session.data.session_type,"session");
  assert.equal(session.data.objective,"");
  assert.deepEqual(session.data.participant_ids,[participantIds[1]]);
  const milestoneSession=await call(runtime,"POST",`/global-projects/${projectId}/sessions`,firstParticipant,{title:"Validation du cadrage",objective:"Valider le périmètre.",scheduledAt:"2026-12-12T09:00:00.000Z",sessionType:"milestone",participantIds:[]});
  assert.equal(milestoneSession.status,201);
  assert.equal(milestoneSession.data.session_type,"milestone");
  const report={objectives:"Valider la conception.",subjects:"Architecture et planning.",conclusion:"Conception approuvée.",decisions:"Continuer le prototype.",actions:"Alex prépare le livrable.",openPoints:"Confirmer la date.",nextStep:"Revue du prototype."};
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${session.data.id}/report`,owner,{report,status:"draft"})).status,200);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${session.data.id}/report`,owner,{report,status:"submitted"})).status,200);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${session.data.id}/report`,owner,{report,status:"draft"})).status,409);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${session.data.id}/report`,firstParticipant,{status:"validated"})).status,403);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${session.data.id}/report`,owner,{status:"validated"})).status,200);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${session.data.id}/report`,owner,{status:"draft",report})).status,409);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/sessions/${session.data.id}`,owner,{status:"held"})).status,200);
  const sessionDocument=await call(runtime,"POST",`/global-projects/${projectId}/sessions/${session.data.id}/documents`,owner,await form({},"compte-rendu.pdf"));
  assert.equal(sessionDocument.status,201,JSON.stringify(sessionDocument.data));
  const sessionDocumentDownload=await handleV1Api(new Request(`https://example.test/api/v1/global-project-session-documents/${sessionDocument.data.id}/download`,{headers:{cookie:owner}}),runtime);
  assert.equal(sessionDocumentDownload.status,200);
  assert.equal(await sessionDocumentDownload.text(),"contenu");
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/sessions/${session.data.id}/documents`,outsider,await form({}))).status,404);
  const timeEntry=await call(runtime,"POST",`/global-projects/${projectId}/time-entries`,owner,{subject:"Conception",sessionId:session.data.id,startedAt:"2026-12-10T09:00:00.000Z",endedAt:"2026-12-10T11:00:00.000Z"});
  assert.equal(timeEntry.status,201);
  assert.equal(timeEntry.data.minutes,120);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/time-entries`,owner,{subject:"Période trop longue",startedAt:"2026-12-10T00:00:00.000Z",endedAt:"2026-12-11T00:01:00.000Z"})).status,400);
  const projectNote=await call(runtime,"POST",`/global-projects/${projectId}/notes`,firstParticipant,{title:"Idée pour la séance",subject:"Parcours utilisateur",description:"Revoir l’étape de confirmation.\nEn parler à la prochaine séance."});
  assert.equal(projectNote.status,201);
  assert.equal(projectNote.data.project_id,projectId);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/notes`,outsider,{title:"Note externe",subject:"Idée",description:"Non autorisée"})).status,404);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/notes`,firstParticipant,{title:"Sujet manquant",description:"Note invalide"})).status,400);
  const personalNote=await call(runtime,"POST","/global-notes",firstParticipant,{title:"À ne pas oublier",subject:"Nouvelle piste",description:"Une idée personnelle sans projet."});
  assert.equal(personalNote.status,201);
  assert.equal(personalNote.data.project_id,null);
  const firstNotes=(await call(runtime,"GET","/session",firstParticipant)).data;
  assert.equal(firstNotes.globalNotes.length,2);
  const personalProjectNote=firstNotes.globalNotes.find(note=>note.id===projectNote.data.id);
  assert.equal(personalProjectNote.project_title,"Projet transverse");
  assert.equal(personalProjectNote.description,"Revoir l’étape de confirmation.\nEn parler à la prochaine séance.");
  assert.ok(personalProjectNote.created_at);
  assert.equal(firstNotes.globalProjects[0].notes[0].title,"Idée pour la séance");
  const secondNotes=(await call(runtime,"GET","/session",secondParticipant)).data;
  assert.equal(secondNotes.globalNotes.length,0);
  assert.equal(secondNotes.globalProjects[0].notes.length,0);
  assert.equal((await call(runtime,"GET","/session",outsider)).data.globalNotes.length,0);
  const milestone=await call(runtime,"POST",`/global-projects/${projectId}/milestones`,firstParticipant,{title:"Cadrage validé",dueAt:"2026-12-01"});
  assert.equal(milestone.status,201);
  const subject=await call(runtime,"POST",`/global-projects/${projectId}/task-subjects`,firstParticipant,{name:"Marketing"});
  assert.equal(subject.status,201);
  const duplicateSubject=await call(runtime,"POST",`/global-projects/${projectId}/task-subjects`,firstParticipant,{name:"marketing"});
  assert.equal(duplicateSubject.data.id,subject.data.id);
  const task=await call(runtime,"POST",`/global-projects/${projectId}/tasks`,firstParticipant,{title:"Préparer les besoins",subject:"Modification du site",description:"Lister les besoins de l’équipe.",dueAt:"2026-12-10",assigneeUserId:participantIds[1],priority:"urgent"});
  assert.equal(task.status,201);
  assert.equal(task.data.status,"todo");
  assert.equal(task.data.subject,"Modification du site");
  assert.equal(task.data.priority,"urgent");
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks`,firstParticipant,{title:"Tâche sans responsable",subject:"Marketing",priority:"high"})).status,201);
  const freeTask=(await call(runtime,"POST",`/global-projects/${projectId}/tasks`,firstParticipant,{title:"Tâche libre",subject:"Marketing"})).data;
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks/${freeTask.id}/claim`,outsider,{})).status,404);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks/${freeTask.id}/claim`,firstParticipant,{})).status,200);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks/${freeTask.id}/claim`,secondParticipant,{})).status,409);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks/${freeTask.id}/activity`,firstParticipant,{comment:"Je prends cette tâche demain."})).status,201);
  assert.equal((await call(runtime,"PUT",`/global-projects/${projectId}/permissions/${participantIds[1]}`,owner,{canImport:true,canExport:true,canMove:false,canDelete:false})).status,200);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks`,outsider,{title:"Tâche externe"})).status,404);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks`,firstParticipant,{title:"Sujet manquant"})).status,400);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks`,firstParticipant,{title:"Date incorrecte",subject:"Marketing",dueAt:"2026-02-31"})).status,400);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/tasks/${task.data.id}`,firstParticipant,{status:"in_progress"})).status,200);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/tasks/${task.data.id}`,firstParticipant,{priority:"high"})).status,200);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/tasks/${task.data.id}`,firstParticipant,{priority:"critical"})).status,400);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/tasks/${task.data.id}`,outsider,{status:"done"})).status,404);
  const upload=await call(runtime,"POST",`/global-projects/${projectId}/tasks/${task.data.id}/documents`,secondParticipant,await form({}));
  assert.equal(upload.status,201);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks/${task.data.id}/documents`,outsider,await form({}))).status,404);
  const documentDownload=await handleV1Api(new Request(`https://example.test/api/v1/global-project-task-documents/${upload.data.id}/download`,{headers:{cookie:secondParticipant}}),runtime);
  assert.equal(documentDownload.status,200);
  assert.equal(await documentDownload.text(),"contenu");
  const deniedDownload=await handleV1Api(new Request(`https://example.test/api/v1/global-project-task-documents/${upload.data.id}/download`,{headers:{cookie:outsider}}),runtime);
  assert.equal(deniedDownload.status,404);
  const sessionQueryStart=runtime.DB.queries.length;
  const updatedSessionState=(await call(runtime,"GET","/session",owner)).data;
  const sessionQueries=runtime.DB.queries.slice(sessionQueryStart);
  assert.equal(sessionQueries.filter(query=>query.includes("FROM global_project_sessions WHERE project_id IN")).length,1);
  assert.equal(sessionQueries.filter(query=>query.includes("source_kind='session' AND d.project_id IN")).length,1);
  assert.equal(sessionQueries.filter(query=>query.includes("FROM global_project_tasks t")&&query.includes("project_id IN")).length,1);
  assert.equal(sessionQueries.filter(query=>query.includes("source_kind='task'")&&query.includes("source_id IN")).length,1);
  assert.equal(sessionQueries.filter(query=>query.includes("FROM global_project_task_events e")&&query.includes("task_id IN")).length,1);
  const updatedGlobalProject=updatedSessionState.globalProjects[0];
  assert.equal(updatedGlobalProject.milestones[0].title,"Cadrage validé");
  const updatedSession=updatedGlobalProject.sessions.find(item=>item.id===session.data.id);
  assert.equal(updatedSession.status,"held");
  assert.deepEqual(updatedSession.report,report);
  assert.equal(updatedSession.report_status,"validated");
  assert.equal(updatedSession.documents[0].original_name,"compte-rendu.pdf");
  assert.equal(updatedGlobalProject.time_entries[0].minutes,120);
  assert.ok(updatedGlobalProject.task_subjects.some(item=>item.name==="Marketing"));
  const updatedTask=updatedGlobalProject.tasks.find(item=>item.id===task.data.id);
  assert.equal(updatedTask.subject,"Modification du site");
  assert.equal(updatedTask.assignee_name,"Participant Deux");
  assert.equal(updatedTask.status,"in_progress");
  assert.equal(updatedTask.priority,"high");
  assert.equal(updatedTask.activity.find(event=>event.event_type==="status").actor_user_id,participantIds[0]);
  assert.equal(updatedTask.documents[0].original_name,"document.pdf");
  assert.ok(updatedTask.activity.some(event=>event.event_type==="document"));
  const claimedTask=(await call(runtime,"GET","/session",firstParticipant)).data.globalProjects[0].tasks.find(item=>item.id===freeTask.id);
  assert.equal(claimedTask.assignee_user_id,participantIds[0]);
  assert.ok(claimedTask.activity.some(event=>event.event_type==="comment"&&event.summary==="Je prends cette tâche demain."));
  assert.ok((await call(runtime,"GET","/session",secondParticipant)).data.globalProjects[0].tasks.find(item=>item.id===task.data.id).documents.length);
  assert.ok((await call(runtime,"GET","/session",owner)).data.notifications.some(notification=>notification.kind==="global_project_ready"));
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM notifications WHERE kind='global_project_ready'").get().count,3);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/accept`,secondParticipant,{})).data.status,"active");
});

test("projet exemple, cahier des charges verrouillable, droits appliqués et typographie globale",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Admin Eurêka","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const participant=await register(runtime,"Participant projet","participant@example.ch","Motdepasse2");
  const outsider=await register(runtime,"Utilisateur externe","outside@example.ch","Motdepasse3");
  const participantId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("participant@example.ch").id;
  const created=await call(runtime,"POST","/global-projects",owner,{projectNumber:"EUR-TEST-002",title:"Projet technique",summary:"Projet de test isolé.",participantIds:[participantId]});
  const projectId=created.data.id;
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/accept`,participant,{})).status,200);

  assert.deepEqual((await call(runtime,"GET","/site-settings/typography",participant)).data.settings,{title:28,subtitle:20,body:14,secondary:12,button:13,tab:13,input:14,table:13,card:15});
  assert.equal((await call(runtime,"PUT","/site-settings/typography",participant,{settings:{title:30,subtitle:20,body:14,secondary:12,button:13,tab:13,input:14,table:13,card:15}})).status,403);
  const typography={title:32,subtitle:21,body:15,secondary:12,button:14,tab:13,input:15,table:14,card:16};
  assert.equal((await call(runtime,"PUT","/site-settings/typography",owner,{settings:typography})).status,200);
  assert.deepEqual((await call(runtime,"GET","/site-settings/typography",participant)).data.settings,typography);
  assert.equal((await call(runtime,"PUT","/site-settings/typography",owner,{settings:{...typography,title:80}})).status,400);

  const specificationPath=`/global-projects/${projectId}/specification`;
  assert.equal((await call(runtime,"GET",specificationPath,participant)).data.content.projectName,"Projet technique");
  assert.equal((await call(runtime,"PUT",specificationPath,participant,{content:{projectName:"Cahier de test"}})).status,403);
  assert.equal((await call(runtime,"PUT",specificationPath,outsider,{content:{projectName:"Externe"}})).status,404);
  assert.equal((await call(runtime,"PUT",specificationPath,owner,{content:{projectName:"Cahier technique",technicalRequirements:"Texte libre"}})).status,200);
  const subjectA=await call(runtime,"POST",`/global-projects/${projectId}/task-subjects`,owner,{name:"Conception"});
  const subjectB=await call(runtime,"POST",`/global-projects/${projectId}/task-subjects`,owner,{name:"Validation"});
  const task=await call(runtime,"POST",`/global-projects/${projectId}/tasks`,owner,{title:"Déplacer l’élément",subject:subjectA.data.name});
  const documentTask=await call(runtime,"POST",`/global-projects/${projectId}/tasks`,owner,{title:"Contrôler les documents",subject:subjectA.data.name});
  const ownerDocument=await call(runtime,"POST",`/global-projects/${projectId}/tasks/${documentTask.data.id}/documents`,owner,await form({}));
  assert.equal(ownerDocument.status,201);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/tasks/${task.data.id}/move`,participant,{subject:subjectB.data.name})).status,403);
  assert.equal((await call(runtime,"POST",`/global-projects/${projectId}/tasks/${documentTask.data.id}/documents`,participant,await form({}))).status,403);
  assert.equal((await call(runtime,"DELETE",`/global-projects/${projectId}/tasks/${documentTask.data.id}`,participant)).status,403);
  const deniedDownload=await handleV1Api(new Request(`https://example.test/api/v1/global-project-task-documents/${ownerDocument.data.id}/download`,{headers:{cookie:participant}}),runtime);
  assert.equal(deniedDownload.status,403);
  assert.equal((await call(runtime,"PUT",`/global-projects/${projectId}/permissions/${participantId}`,owner,{canImport:true,canExport:true,canMove:true,canDelete:true,canModify:false})).status,200);
  assert.equal((await call(runtime,"PATCH",`/global-projects/${projectId}/tasks/${task.data.id}/move`,participant,{subject:subjectB.data.name})).status,200);
  assert.equal((await call(runtime,"PUT",specificationPath,participant,{content:{projectName:"Sans droit de modification"}})).status,403);
  assert.equal((await call(runtime,"PUT",`/global-projects/${projectId}/permissions/${participantId}`,owner,{canImport:true,canExport:true,canMove:true,canDelete:true,canModify:true})).status,200);
  const participantDocument=await call(runtime,"POST",`/global-projects/${projectId}/tasks/${documentTask.data.id}/documents`,participant,await form({}));
  assert.equal(participantDocument.status,201);
  const allowedDownload=await handleV1Api(new Request(`https://example.test/api/v1/global-project-task-documents/${ownerDocument.data.id}/download`,{headers:{cookie:participant}}),runtime);
  assert.equal(allowedDownload.status,200);
  assert.equal((await call(runtime,"DELETE",`/global-projects/${projectId}/tasks/${documentTask.data.id}`,participant)).status,200);
  assert.equal((await call(runtime,"PUT",specificationPath,participant,{content:{projectName:"Modifié par un participant"}})).status,200);
  assert.equal((await call(runtime,"PATCH",specificationPath,participant,{locked:true})).status,403);
  assert.equal((await call(runtime,"PATCH",specificationPath,owner,{locked:true})).status,200);
  assert.equal((await call(runtime,"PUT",specificationPath,owner,{content:{projectName:"Changement interdit"}})).status,409);
  assert.equal((await call(runtime,"PATCH",specificationPath,participant,{locked:false})).status,403);
  assert.equal((await call(runtime,"PATCH",specificationPath,owner,{locked:false})).status,200);
  const saved=(await call(runtime,"GET","/session",participant)).data.globalProjects.find(project=>project.id===projectId);
  assert.equal(JSON.parse(saved.specification.content_json).projectName,"Modifié par un participant");
  assert.equal(saved.tasks.find(item=>item.id===task.data.id).subject,"Validation");

  const example=await call(runtime,"POST","/example-project",participant,{});
  assert.equal(example.status,201);
  assert.equal((await call(runtime,"POST","/example-project",participant,{})).data.id,example.data.id);
  const ownerExamples=(await call(runtime,"GET","/session",participant)).data.globalProjects.filter(project=>project.is_example===1);
  assert.equal(ownerExamples.length,1);
  assert.equal(ownerExamples[0].tasks.length,3);
  assert.equal(ownerExamples[0].sessions.length,2);
  assert.equal(ownerExamples[0].milestones.length,2);
  assert.equal(ownerExamples[0].time_entries.length,1);
  assert.equal(ownerExamples[0].notes.length,1);
  assert.equal(ownerExamples[0].tasks[0].documents[0].original_name,"note-technique-exemple.txt");
  assert.ok((await call(runtime,"GET","/session",participant)).data.globalNotes.some(note=>note.title==="Projet exemple — rappel personnel"));
  assert.equal((await call(runtime,"GET","/session",outsider)).data.globalProjects.some(project=>project.id===example.data.id),false);
  const outsiderId=runtime.DB.sqlite.prepare("SELECT id FROM users WHERE email=?").get("outside@example.ch").id;
  assert.equal((await call(runtime,"POST",`/global-projects/${example.data.id}/participants`,participant,{participantIds:[outsiderId]})).status,201);
  assert.ok((await call(runtime,"GET","/session",outsider)).data.notifications.some(notification=>notification.target_path===`/global-projects/${example.data.id}`));
  assert.equal((await call(runtime,"POST",`/global-projects/${example.data.id}/accept`,outsider,{})).status,200);
  assert.equal((await call(runtime,"POST",`/global-projects/${example.data.id}/participants`,outsider,{participantIds:[participantId]})).status,403);
  assert.equal((await call(runtime,"GET","/session",outsider)).data.globalProjects.some(project=>project.id===example.data.id),true);
});

test("inscriptions publiques, validation métier et isolation serveur",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Fael Mendi","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const tradeA=(await call(runtime,"POST","/trades",owner,{name:"Horlogerie"})).data;
  const tradeB=(await call(runtime,"POST","/trades",owner,{name:"Architecture"})).data;
  const inviteA=await call(runtime,"POST","/admin-invitations",owner,{displayName:"Admin Horlogerie",email:"admin.h@example.ch",role:"admin_metier",tradeId:tradeA.id});
  const inviteB=await call(runtime,"POST","/admin-invitations",owner,{displayName:"Admin Architecture",email:"admin.a@example.ch",role:"admin_metier",tradeId:tradeB.id});
  const adminA=await register(runtime,"Admin Horlogerie","admin.h@example.ch","Motdepasse2",{invitationCode:inviteA.data.invitationCode});
  const adminB=await register(runtime,"Admin Architecture","admin.a@example.ch","Motdepasse2",{invitationCode:inviteB.data.invitationCode});
  for(const [email,cookie] of [["admin.h@example.ch",adminA],["admin.a@example.ch",adminB]]){
    const invite=(await call(runtime,"GET","/session",owner)).data.adminInvitations.find(item=>item.email===email);
    assert.equal((await call(runtime,"PATCH",`/admin-invitations/${invite.id}/decision`,owner,{decision:"accepted",userId:invite.account_user_id})).status,200);
    assert.equal((await call(runtime,"GET","/session",cookie)).data.memberships.length,1);
  }
  assert.equal((await call(runtime,"GET","/public/trades","")).data.trades.length,3);

  async function publicRequest(name,email,role,tradeId){
    const account=await register(runtime,name,email);
    const request=await call(runtime,"POST","/membership-requests",account,await form({tradeId,role,message:"Adhésion publique"},`${role}.pdf`));
    assert.equal(request.status,201);
    const pending=(await call(runtime,"GET","/session",account)).data;
    assert.equal(pending.memberships.length,0);
    assert.equal(pending.membershipRequests[0].status,"pending");
    return {account,requestId:request.data.id};
  }
  const freelance=await publicRequest("Freelance Public","public.free@example.ch","freelance",tradeA.id);
  const mandataire=await publicRequest("Mandataire Public","public.mand@example.ch","mandataire",tradeA.id);
  const ownerUsers=(await call(runtime,"GET","/session",owner)).data.users;
  assert.equal(ownerUsers.find(user=>user.email==="public.free@example.ch").has_pending_membership_request,1);
  const adminBState=(await call(runtime,"GET","/session",adminB)).data;
  assert.equal(adminBState.membershipRequests.some(item=>item.id===freelance.requestId||item.id===mandataire.requestId),false);
  assert.equal((await call(runtime,"PATCH",`/membership-requests/${freelance.requestId}/decision`,adminB,{decision:"accepted"})).status,403);
  assert.equal((await call(runtime,"PATCH",`/membership-requests/${mandataire.requestId}/decision`,adminB,{decision:"accepted"})).status,403);
  assert.equal((await call(runtime,"PATCH",`/membership-requests/${freelance.requestId}/decision`,adminA,{decision:"accepted"})).status,200);
  assert.equal((await call(runtime,"PATCH",`/membership-requests/${mandataire.requestId}/decision`,adminA,{decision:"accepted"})).status,200);
  assert.equal((await call(runtime,"GET","/session",freelance.account)).data.memberships[0].role,"freelance");
  assert.equal((await call(runtime,"GET","/session",mandataire.account)).data.memberships[0].role,"mandataire");
  await call(runtime,"POST","/auth/logout",freelance.account,{});
  const relogin=await call(runtime,"POST","/auth/login","",{email:"public.free@example.ch",password:"Motdepasse1"});
  assert.equal(relogin.status,200);
  assert.equal((await call(runtime,"GET","/session",relogin.cookie)).data.memberships[0].trade_id,tradeA.id);
});

test("invitations administratives validées, rôles publics interdits et spécialiste supprimé",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Fael Mendi","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const trade=(await call(runtime,"POST","/trades",owner,{name:"Horlogerie"})).data;
  const invitation=await call(runtime,"POST","/admin-invitations",owner,{displayName:"Isiane Mendi",email:"isiane.mendi@example.ch",role:"admin_eureka"});
  assert.equal(invitation.status,201);
  const invited=await register(runtime,"Isiane Mendi","isiane.mendi@example.ch","Motdepasse2",{invitationCode:invitation.data.invitationCode,role:"admin_eureka"});
  assert.equal((await call(runtime,"GET","/session",invited)).data.currentUser.globalAdmin,false);
  const ownerState=(await call(runtime,"GET","/session",owner)).data;
  const pending=ownerState.adminInvitations.find(item=>item.id===invitation.data.id);
  assert.ok(pending.account_user_id);
  assert.equal((await call(runtime,"PATCH",`/admin-invitations/${invitation.data.id}/decision`,invited,{decision:"accepted",userId:pending.account_user_id})).status,403);
  assert.equal((await call(runtime,"PATCH",`/admin-invitations/${invitation.data.id}/decision`,owner,{decision:"accepted",userId:pending.account_user_id})).status,200);
  assert.equal((await call(runtime,"GET","/session",invited)).data.currentUser.globalAdmin,true);
  assert.equal((await call(runtime,"POST","/admin-invitations",owner,{displayName:"Interdit",email:"spec@example.ch",role:"specialiste_metier",tradeId:trade.id})).status,400);
  const publicAccount=await register(runtime,"Compte Public","public@example.ch","Motdepasse3",{role:"admin_eureka"});
  assert.equal((await call(runtime,"GET","/session",publicAccount)).data.currentUser.globalAdmin,false);

  const legacyInvite=await call(runtime,"POST","/admin-invitations",owner,{displayName:"Frère Mendi",email:"invite.diff@example.ch",role:"admin_eureka"});
  const legacyAccount=await register(runtime,"Frère Mendi","compte.reel@example.ch");
  const legacyRequest=await call(runtime,"POST","/membership-requests",legacyAccount,await form({tradeId:trade.id,role:"freelance"},"adhesion.pdf"));
  assert.equal(legacyRequest.status,201);
  const linked=(await call(runtime,"GET","/session",owner)).data.adminInvitations.find(item=>item.id===legacyInvite.data.id);
  assert.ok(linked.account_user_id);
  assert.equal((await call(runtime,"PATCH",`/admin-invitations/${linked.id}/decision`,owner,{decision:"accepted",userId:linked.account_user_id})).status,200);
  assert.equal((await call(runtime,"GET","/session",legacyAccount)).data.currentUser.globalAdmin,true);
  assert.equal(runtime.DB.sqlite.prepare("SELECT status FROM membership_requests WHERE id=?").get(legacyRequest.data.id).status,"withdrawn");
});

test("bootstrap propriétaire compatible et utilisable une seule fois",async()=>{
  const runtime=env();
  runtime.DB.sqlite.prepare("INSERT INTO users (id,auth_subject,email,display_name,email_verified) VALUES (?,?,?,?,1)").run("owner-existing","legacy-owner","fael@example.ch","Fael Mendi");
  runtime.DB.sqlite.prepare("INSERT INTO profiles (user_id) VALUES (?)").run("owner-existing");
  runtime.DB.sqlite.prepare("INSERT INTO global_roles (user_id,role) VALUES (?,'admin_eureka')").run("owner-existing");

  const wrong=await call(runtime,"POST","/auth/register","",{name:"Fael Mendi",email:" fael@example.ch ",password:"Motdepasse1",ownerCode:"mauvais-code"});
  assert.equal(wrong.status,403);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM account_credentials").get().count,0);

  const created=await call(runtime,"POST","/auth/register","",{name:"Fael Mendi",email:" FAEL@example.ch ",password:"Motdepasse1",ownerCode:" owner-test-code "});
  assert.equal(created.status,201);
  assert.equal(created.data.owner,true);
  assert.equal(runtime.DB.sqlite.prepare("SELECT password_iterations FROM account_credentials WHERE user_id='owner-existing'").get().password_iterations,100000);
  assert.equal((await call(runtime,"GET","/session",created.cookie)).data.currentUser.globalAdmin,true);

  const reused=await call(runtime,"POST","/auth/register","",{name:"Fael Mendi",email:"fael@example.ch",password:"Autrepass2",ownerCode:"owner-test-code"});
  assert.equal(reused.status,409);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM account_credentials WHERE user_id='owner-existing'").get().count,1);
});

test("connexion, mauvais mot de passe et récupération",async()=>{
  const runtime=env();const cookie=await register(runtime,"Utilisateur Test","user@example.ch");
  assert.equal((await call(runtime,"POST","/auth/login","",{email:"user@example.ch",password:"incorrect1"})).status,401);
  assert.equal((await call(runtime,"POST","/auth/login","",{email:"user@example.ch",password:"Motdepasse1"})).status,200);
  const forgot=await call(runtime,"POST","/auth/forgot-password","",{email:"user@example.ch"});assert.ok(forgot.data.resetCode);
  const reset=await call(runtime,"POST","/auth/reset-password","",{email:"user@example.ch",code:forgot.data.resetCode,password:"Nouveaupass2"});assert.equal(reset.status,200);
  assert.equal((await call(runtime,"GET","/session",cookie)).status,401);
});

test("suppression sécurisée des utilisateurs et métiers",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Fael Mendi","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const disposable=await register(runtime,"Compte à supprimer","delete@example.ch");
  const disposableId=(await call(runtime,"GET","/session",disposable)).data.currentUser.id;
  const unauthorized=await call(runtime,"DELETE",`/users/${disposableId}`,disposable);
  assert.equal(unauthorized.status,403);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM users WHERE id=?").get(disposableId).count,1);

  const removed=await call(runtime,"DELETE",`/users/${disposableId}`,owner);
  assert.equal(removed.status,200);
  assert.equal(removed.data.message,"Utilisateur supprimé avec succès.");
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM users WHERE id=?").get(disposableId).count,0);
  assert.equal((await call(runtime,"GET","/session",owner)).data.users.some(user=>user.id===disposableId),false);
  assert.equal((await call(runtime,"DELETE",`/users/${disposableId}`,owner)).status,404);
  assert.equal((await call(runtime,"DELETE",`/users/${(await call(runtime,"GET","/session",owner)).data.currentUser.id}`,owner)).status,409);

  const used=await register(runtime,"Compte avec dépendance","used@example.ch");
  const usedId=(await call(runtime,"GET","/session",used)).data.currentUser.id;
  const request=await call(runtime,"POST","/membership-requests",used,await form({tradeId:"trade-rd-horlogerie",role:"freelance"},"adhesion.pdf"));
  assert.equal(request.status,201);
  const removedPendingUser=await call(runtime,"DELETE",`/users/${usedId}`,owner);
  assert.equal(removedPendingUser.status,200);
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM membership_requests WHERE user_id=?").get(usedId).count,0);
  assert.equal(runtime.BUCKET.data.size,0);

  const emptyTrade=await call(runtime,"POST","/trades",owner,{name:"Métier vide"});
  assert.equal(emptyTrade.status,201);
  const removedTrade=await call(runtime,"DELETE",`/trades/${emptyTrade.data.id}`,owner);
  assert.equal(removedTrade.status,200);
  assert.equal(removedTrade.data.message,"Métier supprimé avec succès.");
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM trades WHERE id=?").get(emptyTrade.data.id).count,0);
  assert.equal((await call(runtime,"GET","/session",owner)).data.trades.some(trade=>trade.id===emptyTrade.data.id),false);
  assert.equal((await call(runtime,"DELETE",`/trades/${emptyTrade.data.id}`,owner)).status,404);

  const usedTrade=await call(runtime,"POST","/trades",owner,{name:"Métier utilisé"});
  const member=await register(runtime,"Membre métier utilisé","member@example.ch");
  assert.equal((await call(runtime,"POST","/membership-requests",member,await form({tradeId:usedTrade.data.id,role:"mandataire"},"mandataire.pdf"))).status,201);
  assert.equal((await call(runtime,"DELETE",`/trades/${usedTrade.data.id}`,member)).status,403);
  const blockedTrade=await call(runtime,"DELETE",`/trades/${usedTrade.data.id}`,owner);
  assert.equal(blockedTrade.status,409);
  assert.equal(blockedTrade.data.code,"trade_has_dependencies");
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM trades WHERE id=?").get(usedTrade.data.id).count,1);
});

test("métiers indépendants, attribution admin et comptes de test avec identifiant Eurêka",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Fael Mendi","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const tradeA=(await call(runtime,"POST","/trades",owner,{name:"Métier A",adminName:"Ignoré",adminEmail:"ignore@example.ch"})).data;
  const tradeB=(await call(runtime,"POST","/trades",owner,{name:"Métier B"})).data;
  assert.equal(runtime.DB.sqlite.prepare("SELECT COUNT(*) count FROM admin_invitations WHERE trade_id IN (?,?)").get(tradeA.id,tradeB.id).count,0);

  const candidate=await register(runtime,"Camille Admin","camille@example.ch","Motdepasse2");
  const candidateState=(await call(runtime,"GET","/session",candidate)).data;
  assert.match(candidateState.currentUser.eurekaEmail,/^camille\.admin@eureka\.test$/);
  const unassigned=(await call(runtime,"GET","/session",owner)).data.users.find(user=>user.id===candidateState.currentUser.id);
  assert.equal(unassigned.role,"pending");
  assert.equal(unassigned.has_pending_membership_request,0);
  const assigned=await call(runtime,"POST",`/users/${candidateState.currentUser.id}/admin-trade`,owner,{tradeId:tradeA.id});
  assert.equal(assigned.status,200);
  assert.equal((await call(runtime,"GET","/session",candidate)).data.memberships[0].role,"admin_metier");
  assert.equal((await call(runtime,"GET","/session",candidate)).data.trades.some(item=>item.id===tradeB.id),false);

  const createdFreelance=await call(runtime,"POST","/member-accounts",candidate,{name:"Testeur Horloger",role:"freelance",password:"Motdepasse3"});
  assert.equal(createdFreelance.status,201);
  assert.equal(createdFreelance.data.tradeId,tradeA.id);
  assert.match(createdFreelance.data.eurekaEmail,/^testeur\.horloger@eureka\.test$/);
  const createdMandataire=await call(runtime,"POST","/member-accounts",candidate,{name:"Client Test",role:"mandataire",password:"Motdepasse4"});
  assert.equal(createdMandataire.status,201);
  const eurekaLogin=await call(runtime,"POST","/auth/login","",{email:createdFreelance.data.eurekaEmail,password:"Motdepasse3"});
  assert.equal(eurekaLogin.status,200);
  assert.equal((await call(runtime,"GET","/session",eurekaLogin.cookie)).data.memberships[0].trade_id,tradeA.id);
  assert.equal((await call(runtime,"POST","/member-accounts",eurekaLogin.cookie,{name:"Interdit",role:"freelance",password:"Motdepasse5"})).status,403);

  const invitation=await call(runtime,"POST","/admin-invitations",owner,{displayName:"Admin B",email:"admin.b@example.ch",role:"admin_metier",tradeId:tradeB.id});
  assert.equal(invitation.status,201);
  assert.equal((await call(runtime,"DELETE",`/admin-invitations/${invitation.data.id}`,candidate)).status,403);
  assert.equal((await call(runtime,"DELETE",`/admin-invitations/${invitation.data.id}`,owner)).status,200);
  assert.equal(runtime.DB.sqlite.prepare("SELECT status FROM admin_invitations WHERE id=?").get(invitation.data.id).status,"revoked");

  const ownerState=(await call(runtime,"GET","/session",owner)).data;
  const createdUser=ownerState.users.find(user=>user.id===createdFreelance.data.id);
  assert.equal(createdUser.eureka_email,createdFreelance.data.eurekaEmail);
  assert.equal(createdUser.trade_id,tradeA.id);
});

test("le sélecteur public suit les créations et suppressions de métiers",async()=>{
  const runtime=env();
  const owner=await register(runtime,"Fael Mendi","fael@example.ch","Motdepasse1",{ownerCode:"owner-test-code"});
  const before=(await call(runtime,"GET","/public/trades","")).data.trades;
  assert.ok(before.some(trade=>trade.name==="R&D horlogerie Mouvement"));
  const created=await call(runtime,"POST","/trades",owner,{name:"Métier temporaire sélecteur"});
  assert.equal(created.status,201);
  const afterCreate=(await call(runtime,"GET","/public/trades","")).data.trades;
  assert.ok(afterCreate.some(trade=>trade.id===created.data.id));
  assert.equal((await call(runtime,"DELETE",`/trades/${created.data.id}`,owner)).status,200);
  const afterDelete=(await call(runtime,"GET","/public/trades","")).data.trades;
  assert.equal(afterDelete.some(trade=>trade.id===created.data.id),false);
});
