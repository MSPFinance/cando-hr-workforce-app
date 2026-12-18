import {getAvailablePrimaryStatuses,getDefaultSubStatus,isSecondaryRequired} from "../dispositions.js";
// Preserve V1 role policy and V2's existing scheduled Lunch option.
// UI availability is not certification of a database write path.
export function clockPrimaryOptions(role){
 const values=getAvailablePrimaryStatuses(role);
 return [...new Set([...values.slice(0,2),"Lunch",...values.slice(2)])];
}
// Match the existing local SQL transaction allowlist exactly.
const localSubStatuses=Object.freeze({
 Working:[null,"Customer / Production Work","Project / Assigned Task"],
 Break:[null,"Scheduled Break"],Lunch:[null],Bathroom:[null,"Bathroom"],
 Meeting:["Team Building","TownHall","Team Huddle","1:1 / Performance Review","HR / Compliance Meeting","RoundTable"],
 Training:["Training / Refresher"],
 Coaching:["QA Coaching","Performance Coaching","Attendance / Schedule Coaching"],
 "System Issue":["Infinity","uContact","Internet / Connectivity","Computer / Hardware","Access / Credentials","Receiving Support"]
});
export function clockDispositionCapability(status,subStatus,role){
 if(!clockPrimaryOptions(role).includes(status)) return {supported:false,reason:"This activity is not available for your role."};
 if(isSecondaryRequired(status)&&!subStatus) return {supported:false,reason:"Select a reason / sub-classification."};
 if(!["Working","Break","Lunch","Bathroom","Meeting","Training","Coaching","System Issue"].includes(status)) return {supported:false,reason:"This activity is listed for review; its saving workflow is not yet certified."};
 // Department-specific work types remain blocked until server-side scope rules are implemented.
 if(status==="Working" && subStatus && ![getDefaultSubStatus(status),"Project / Assigned Task"].includes(subStatus)) return {supported:false,reason:"Saving this activity type is not yet certified."};
 if(!localSubStatuses[status]?.includes(subStatus===""||subStatus==null?null:subStatus))return {supported:false,reason:"Select a valid reason for this activity."};
 return {supported:true,reason:""};
}
