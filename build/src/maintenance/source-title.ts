/** Directory labels are untrusted metadata, never policy evidence or agent instructions. */
const MAX_LABEL=400;
const truncated=/(?:\.{3}|\u2026{1,2})$/u;
const safe=(value:unknown):value is string=>typeof value==='string'&&value.length<=1000&&!/[\x00-\x1f\x7f]/.test(value);
function normalize(value:string):string{return value.replace(/[\x00-\x08\x0b\x0e-\x1f\x7f]/g,'').replace(/[\s\u0085]+/gu,' ').trim();}
function bound(value:string):string{const cut=value.slice(0,MAX_LABEL);return /[\ud800-\udbff]$/.test(cut)?cut.slice(0,-1):cut;}
/** Enrich only a visible, meaningful truncated prefix with an actually observed full title. */
export function isObservedTitleCompletion(previous:unknown,next:unknown):boolean{
 if(!safe(previous)||!safe(next)||next.length>MAX_LABEL||!truncated.test(previous)||truncated.test(next))return false;
 const prefix=previous.replace(truncated,'').trimEnd();return prefix.length>=8&&next.startsWith(prefix)&&next.length>prefix.length;
}
export function observedDirectoryTitle(visible:string,attribute:string):string{
 const label=normalize(visible),full=normalize(attribute);
 return bound(!label?full:isObservedTitleCompletion(label,full)?full:label);
}
