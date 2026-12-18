// Shared verification boundary for clock transaction responses. Does not grant write access.
export function verifyClockTransaction(data,{eventId,action,actor,expected,category,sub,note}){
 const fail=()=>{throw Error("Clock response could not be reconciled. Refresh before retrying.");};
 if(!["Shift Started","Status Changed","Shift Ended"].includes(action)||!eventId||!actor||!data||data.event_id!==eventId||data.action!==action)fail();
 const {closed,opened}=data;
 const present=v=>typeof v==="string"&&v.trim().length>0;
 if(action==="Shift Started"?expected!==null:!present(expected))fail();
 if(expected!==null){
  if(!closed||closed.id!==expected||closed.employee_id!==actor||!present(closed.clock_out)||!present(closed.category_end))fail();
 }else if(closed!==null)fail();
 if(action==="Shift Ended"){if(opened!==null)fail();}
 else if(!opened||opened.employee_id!==actor||opened.category!==category||(opened.sub_status??null)!==sub||(opened.disposition_note??null)!==note||!present(opened.id)||opened.id===expected||!present(opened.clock_in)||opened.clock_out!==null||opened.category_end!==null)fail();
 return [closed,opened].filter(Boolean);
}
