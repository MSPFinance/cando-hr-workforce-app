const formatters=new Map();
export function cachedDateFormatter(locale,options={}) {
 const key=JSON.stringify([locale,Object.entries(options).sort(([a],[b])=>a.localeCompare(b))]);
 if(formatters.has(key))return formatters.get(key);
 const formatter=new Intl.DateTimeFormat(locale,options);
 if(formatters.size>=96)formatters.delete(formatters.keys().next().value);
 formatters.set(key,formatter);return formatter;
}
