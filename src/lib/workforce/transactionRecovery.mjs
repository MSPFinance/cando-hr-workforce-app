// One in-memory transaction journal per signed-in workspace. No storage of employee data on disk.
export function createTransactionRecovery({verifyActor,send,refresh}){
 if([verifyActor,send,refresh].some(x=>typeof x!=="function"))throw Error("Transaction adapters required");
 let pending=null,running=false;
 async function execute(entry){
  if(running)throw Error("Transaction already running");
  running=true;
  try{
   if(await verifyActor()!==entry.actor)throw Error("Transaction identity changed");
   if(!entry.confirmed){
    try{await send(entry.kind,entry.input);}
    catch(e){
     // The server answered with a refusal: the transaction was rolled back and nothing changed.
     // Only an unanswered request (network loss) remains uncertain and needs reconciliation.
     if(e?.code==="SERVER_REFUSED"&&pending===entry)pending=null;
     throw e;
    }
    entry.confirmed=true;
   }
   try{await refresh();}catch{return {status:"CONFIRMED_REFRESH_REQUIRED",message:entry.message};}
   pending=null;
   return {status:"CONFIRMED",message:entry.message};
  }finally{running=false;}
 }
 return Object.freeze({
  get status(){return pending?(pending.confirmed?"CONFIRMED_REFRESH_REQUIRED":"UNCERTAIN"):null;},
  async start({actor,kind,input,message}){
   if(pending||running||!actor||!kind||!input?.eventId)throw Error("Reconcile previous transaction first");
   pending={actor,kind,input:structuredClone(input),message,confirmed:false};
   return execute(pending);
  },
  async retry(){if(!pending)throw Error("No transaction to reconcile");return execute(pending);}
 });
}
