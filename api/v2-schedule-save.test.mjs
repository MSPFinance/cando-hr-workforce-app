import test from "node:test";import assert from "node:assert/strict";import {makeHandler} from "./v2-schedule-save.js";
process.env.SUPABASE_URL="http://x";process.env.SUPABASE_ANON_KEY="k";process.env.GOOGLE_SCRIPT_URL="http://sheet";
const DAYS={monday:true,tuesday:true,wednesday:true,thursday:true,friday:true,saturday:false,sunday:false};
function sheetWorld(rows,{ignoreWrites=false}={}){const calls=[];const f=async(u)=>{const q=new URL(u).searchParams;calls.push(q.get("action"));
 if(q.get("action")==="getAll")return {ok:true,status:200,text:async()=>JSON.stringify({success:true,data:{schedules:JSON.parse(JSON.stringify(rows))}})};
 if(q.get("action")==="updateRow"){const p=JSON.parse(q.get("payload"));if(!ignoreWrites){const r=rows.find(x=>String(x.employee_id)===q.get("idValue"));Object.assign(r,p);}return {ok:true,status:200,text:async()=>JSON.stringify({success:true})};}};return {f,calls};}
function db({prepOk=true,saveOk=true}={}){return ()=>({auth:{getUser:async()=>({data:{user:{id:"u"}}})},rpc:async(n)=>{
 if(n==="magnemite_v2_schedule_prepare")return prepOk?{data:{start:"09:00",end:"18:00",days:DAYS}}:{error:{message:"Schedule access required",code:"42501"}};
 return saveOk?{data:{ok:1}}:{error:{message:"boom"}};}});}
const res=()=>{const r={headers:{},setHeader(){},status(c){r.code=c;return r;},json(b){r.body=b;return r;}};return r;};
const req=(b)=>({method:"POST",headers:{authorization:"Bearer t"},body:{employee:"7",start:"9:00",end:"18:00",days:DAYS,reason:"r",eventId:"e",...b}});
const base=()=>[{employee_id:"7",start_time_est:"10:00",end_time_est:"20:00",monday:"X",Tuesday:"X",wednesday:"X",thursday:"X",friday:"X",saturday:"OFF",sunday:"OFF"}];
test("writes sheet then db",async()=>{const rows=base();const w=sheetWorld(rows);const r=res();await makeHandler({createClient:db(),fetchImpl:w.f})(req(),r);assert.equal(r.code,200);assert.equal(r.body.dbSaved,true);assert.equal(rows[0].start_time_est,"9:00");assert.equal(rows[0].Tuesday,"X");assert.equal(rows[0].tuesday,undefined);});
test("not authorized: sheet untouched",async()=>{const w=sheetWorld(base());const r=res();await makeHandler({createClient:db({prepOk:false}),fetchImpl:w.f})(req(),r);assert.equal(r.code,403);assert.deepEqual(w.calls,[]);});
test("sheet ignores write: restored and refused",async()=>{const w=sheetWorld(base(),{ignoreWrites:true});const r=res();await makeHandler({createClient:db(),fetchImpl:w.f})(req(),r);assert.equal(r.code,502);assert.match(r.body.error,/put back/);});
test("unknown employee row: nothing written",async()=>{const w=sheetWorld(base());const r=res();await makeHandler({createClient:db(),fetchImpl:w.f})(req({employee:"999"}),r);assert.equal(r.code,409);assert.ok(!w.calls.includes("updateRow"));});
test("db failure after sheet success is reported honestly",async()=>{const w=sheetWorld(base());const r=res();await makeHandler({createClient:db({saveOk:false}),fetchImpl:w.f})(req(),r);assert.equal(r.body.sheetUpdated,true);assert.equal(r.body.dbSaved,false);});
test("requires sign-in",async()=>{const r=res();await makeHandler({createClient:db(),fetchImpl:async()=>{}})({method:"POST",headers:{},body:{}},r);assert.equal(r.code,401);});
test("check mode reports a readable reason on failure",async()=>{const r=res();await makeHandler({createClient:db(),fetchImpl:async()=>({ok:false,status:500,text:async()=>""})})({method:"POST",headers:{authorization:"Bearer t"},body:{check:true}},r);assert.equal(r.body.ok,false);assert.match(r.body.reason,/status 500/);});
test("finds the schedule rows by their columns when the section has another name",async()=>{const r=res();const sheet=async(u)=>({ok:true,status:200,text:async()=>JSON.stringify({success:true,data:{employee_schedules:[{employee_id:"1",start_time_est:"09:00",Monday:"X"}],other:[{a:1}]}})});await makeHandler({createClient:db(),fetchImpl:sheet})({method:"POST",headers:{authorization:"Bearer t"},body:{check:true}},r);assert.equal(r.body.ok,true);assert.equal(r.body.scheduleRows,1);});
