import {AppError} from './errors.js';
import type {PolicyDocument} from './types.js';
type DocumentProvenance=Pick<PolicyDocument,'source_sha256'|'member_sha256'|'member_path'|'final_url'|'extractor_version'>;
/** Optional observed byte identities only. They never establish official authenticity or legal validity. */
export function documentProvenance(value:Record<string,unknown>):DocumentProvenance{
  const out:DocumentProvenance={};
  for(const key of ['source_sha256','member_sha256'] as const){if(value[key]===undefined)continue;const item=value[key];if(item!==null&&(typeof item!=='string'||!/^[a-f0-9]{64}$/.test(item)))throw new AppError('invalid_input','文档字节SHA-256必须为64位小写十六进制或null。');out[key]=item;}
  if(value.member_path!==undefined){
    if(!Array.isArray(value.member_path)||value.member_path.length>2||value.member_path.some(item=>typeof item!=='string'||!item||item.length>1024||/[\x00-\x1f\x7f\\]/.test(item)||item.startsWith('/')||/^[A-Za-z]:/.test(item)||item.split('/').some(part=>part==='..'||part==='.')))throw new AppError('invalid_input','压缩包成员路径必须是至多2个安全的已观察相对名称。');
    out.member_path=[...value.member_path];
  }
  if(value.final_url!==undefined){if(value.final_url===null)out.final_url=null;else{try{if(typeof value.final_url!=='string'||value.final_url.length>3000)throw Error();const u=new URL(value.final_url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();out.final_url=value.final_url;}catch{throw new AppError('invalid_input','文档最终来源必须为无凭据HTTP(S) URL或null。');}}}
  if(value.extractor_version!==undefined){if(value.extractor_version!==null&&(typeof value.extractor_version!=='string'||value.extractor_version.length>100||/[\x00-\x1f\x7f]/.test(value.extractor_version)))throw new AppError('invalid_input','提取器版本必须是有界文本或null。');out.extractor_version=value.extractor_version as string|null;}
  return out;
}
