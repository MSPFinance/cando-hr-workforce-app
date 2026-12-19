// Plain-language messages for server refusals (nothing was saved when these appear).
const MAP=[
 [/Activity already active/i,"You're already in that status."],
 [/Schedule override required/i,"It's more than 15 minutes before your shift starts. Ask your manager for a schedule override."],
 [/Schedule exception required for off-day/i,"Today is your day off. Ask your manager to add a schedule exception first."],
 [/full-day leave conflicts/i,"You have approved time off today, so clock-in is blocked."],
 [/Holiday clocking/i,"Today is a holiday. Ask your manager before clocking in."],
 [/Ambiguous activity requires review/i,"Your time record needs a manager's review before you can continue. Please contact your manager."],
 [/Active activity changed or locked|Stale working date/i,"Your status changed in another window or device. Click Refresh, then try again."],
 [/Unverified (timezone|shift times|master off-days|schedule version|exception)|Ambiguous (schedule|Eastern)/i,"Your schedule needs to be checked before you can clock in. Please contact your manager."],
 [/Unauthorized|permission denied|42501/i,"You don't have access to do that."],
 [/Payroll period|submitted period|payroll review/i,"That pay period is already in payroll review, so it can't be changed."],
 [/Outside authorized management scope/i,"That person isn't on your team."],
 [/Stale, locked, incomplete or previously reviewed/i,"One of those records changed or was already reviewed. Refresh and try again."],
];
export function friendlyRefusal(detail){
 const text=String(detail||"");
 for(const [re,msg] of MAP)if(re.test(text))return msg;
 return /^[A-Z][^\n]{3,200}$/.test(text)&&!/violates|syntax|relation|function|column|null value/i.test(text)?text:"That wasn't saved. Please refresh and try again.";
}
