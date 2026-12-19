// CSV export with spreadsheet-formula protection (cells starting with = + - @ are neutralised).
export function csvCell(v){let t=v==null?"":String(v);if(/^[=+\-@\t\r]/.test(t))t="'"+t;return /[",\n\r]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;}
export function toCsv(columns,rows){return [columns.map(c=>csvCell(c.label)).join(","),...rows.map(r=>columns.map(c=>csvCell(typeof c.get==="function"?c.get(r):r[c.key])).join(","))].join("\r\n");}
export function download(name,text){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+text],{type:"text/csv;charset=utf-8"}));a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
