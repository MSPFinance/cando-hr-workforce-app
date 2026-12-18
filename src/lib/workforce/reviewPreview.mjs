// Read-only scenarios, never official employee scores or payroll amounts.
export function draftScores({scheduled,worked,leave=0,type='',approved=false}) {
 if (![scheduled,worked,leave].every(Number.isFinite) || scheduled<0 || worked<0 || leave<0 || worked+leave>scheduled) return null;
 if (!scheduled) return {attendance:null,adherence:null};
 const t=String(type).toLowerCase();
 if (approved && t.startsWith('pto') && (worked!==0 || leave!==scheduled)) return null;
 if (approved && !['pto - planned','pto - unplanned','vto - planned','vto - unplanned'].includes(t)) return null;
 const exempt=approved && ['pto - planned','vto - planned'].includes(t) ? leave : 0;
 const adherenceExempt=approved && ['pto - planned','vto - planned','vto - unplanned'].includes(t) ? leave : 0;
 const score=x=>scheduled-x===0?null:Math.round(10000*Math.min(1,worked/(scheduled-x)))/100;
 return {attendance:score(exempt),adherence:score(adherenceExempt)};
}
export function scopedLeaveCounts(scheduled,requests) {
 const ids=new Set(scheduled.map(e=>String(e.employee_id||e.id)));
 const groups={pto:new Set(),vto:new Set(),sick:new Set()}; const absent=new Set();let partial=false;
 for(const r of requests){const id=String(r.employee_id||'');if(!ids.has(id))continue;
 const type=String(r.type||'').toLowerCase(); const kind=type.startsWith('pto')?'pto':type.startsWith('vto')?'vto':type==='sick leave'?'sick':null;
 if(!kind)continue; groups[kind].add(id);absent.add(id);
 if(kind==='vto' && Number(r.requested_hours)>0)partial=true;
 }
 return {pto:groups.pto.size,vto:groups.vto.size,sick:groups.sick.size,affected:absent.size,partial};
}
