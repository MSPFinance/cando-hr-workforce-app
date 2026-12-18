// Scoped local read model. Server RLS remains the authority; never reuse an absent profile.
export function scopedReferenceRows(profiles, balances) {
 const byId=new Map();
 for(const b of balances){if(!b?.employee_id) continue; if(byId.has(b.employee_id)) throw Error('Duplicate employee balance');byId.set(b.employee_id,b);}
 const seen=new Set();
 return profiles.map(profile=>{if(!profile?.employee_id || seen.has(profile.employee_id)) throw Error('Invalid or duplicate employee profile');seen.add(profile.employee_id);return {profile,balance:byId.get(profile.employee_id)||null};});
}
export function scopedCurrentUser(identity,employees) {
 const match=employees.find(e=>e.employee_id===identity.employee_id);
 if(!match)return identity;
 return {...match,id:identity.id,employee_id:identity.employee_id,full_name:identity.full_name,email:identity.email,access_level:identity.access_level,role:identity.role,payroll_tab_access:identity.payroll_tab_access,employment_status:identity.employment_status};
}
// Text beginning with formula triggers is escaped; numeric values remain numeric when opened in spreadsheets.
export function safeCsvCell(value){
 let v=String(value??'');
 if(typeof value!=='number' && /^[\s\u0000-\u001f]*[=+@-]/.test(v))v="'"+v;
 if(typeof value!=='number' && /^[\t\r\n]/.test(v) && !v.startsWith("'"))v="'"+v;
 return '"'+v.replaceAll('"','""')+'"';
}
