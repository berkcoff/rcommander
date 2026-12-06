import { lstat, opendir } from 'node:fs/promises';
import path from 'node:path';

export interface FileEntry { name: string; type: 'file' | 'directory'; size: number | null; modifiedAt: string; }
export interface ListResult { entries: FileEntry[]; offset: number; limit: number; total: number | null; truncated: boolean; }
export interface SearchResult { matches: Array<{ path: string; type: 'file' | 'directory'; size: number | null }>; visited: number; truncated: boolean; reason: 'complete' | 'depth' | 'entry_limit' | 'result_limit' | 'time_limit'; }
export class FilesystemToolError extends Error { constructor(public readonly code: string) { super(code); this.name = 'FilesystemToolError'; } }
function compareNames(a: string, b: string): number { const x=a.toLowerCase(), y=b.toLowerCase(); return x<y?-1:x>y?1:a<b?-1:a>b?1:0; }
function validateAbsolutePath(value: string): void {
  if (!path.isAbsolute(value) || value.includes('\0')) throw new FilesystemToolError('INVALID_PATH');
  if (process.platform === 'win32') {
    if (/^(?:\\\\\\?\\|\\\\\\.\\)/.test(value) || value.indexOf(':', 2) !== -1) throw new FilesystemToolError('INVALID_PATH');
    if (value.split(/[\\/]+/).some((part) => part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw new FilesystemToolError('INVALID_PATH');
  } else if (value.split(path.sep).some((part) => part === '..')) throw new FilesystemToolError('INVALID_PATH');
}
async function resolveRequestedPath(value: string): Promise<string> { validateAbsolutePath(value); return path.resolve(value); }
async function readNamesBounded(directoryPath: string, maximum: number): Promise<{names:string[];overflow:boolean}> {
 const names:string[]=[]; let overflow=false; const directory=await opendir(directoryPath);
 try { for await (const entry of directory) { names.push(entry.name); if(names.length>maximum){overflow=true;break;} } }
 finally { try { await directory.close(); } catch { /* iterator closed */ } }
 if(overflow) names.pop(); names.sort(compareNames); return {names,overflow};
}
export async function listDirectory(requestedPath:string, offset=0, limit=100):Promise<ListResult> {
 if(!Number.isInteger(offset)||offset<0||offset>10000) throw new FilesystemToolError('INVALID_OFFSET');
 if(!Number.isInteger(limit)||limit<1||limit>200) throw new FilesystemToolError('INVALID_LIMIT');
 const target=await resolveRequestedPath(requestedPath); const info=await lstat(target);
 if(!info.isDirectory()||info.isSymbolicLink()) throw new FilesystemToolError('NOT_A_DIRECTORY');
 const {names,overflow}=await readNamesBounded(target,offset+limit); const entries:FileEntry[]=[];
 for(const name of names.slice(offset,offset+limit)){ try { const item=await lstat(path.join(target,name)); if(item.isSymbolicLink()||(!item.isFile()&&!item.isDirectory()))continue; entries.push({name,type:item.isDirectory()?'directory':'file',size:item.isFile()?item.size:null,modifiedAt:item.mtime.toISOString()}); } catch { /* vanished or inaccessible */ } }
 return {entries,offset,limit,total:overflow?null:names.length,truncated:overflow||offset+limit<names.length};
}
export async function searchNames(requestedRoot:string,query:string):Promise<SearchResult> {
 if(query.length<1||query.length>128||query.includes('\0')) throw new FilesystemToolError('INVALID_QUERY');
 const root=await resolveRequestedPath(requestedRoot); const rootInfo=await lstat(root); if(!rootInfo.isDirectory()||rootInfo.isSymbolicLink())throw new FilesystemToolError('NOT_A_DIRECTORY');
 const matches:SearchResult['matches']=[]; const stack:Array<{directory:string;relative:string;depth:number}>=[{directory:root,relative:'',depth:0}]; const deadline=Date.now()+10000; let visited=0; let reason:SearchResult['reason']='complete';
 while(stack.length){ if(Date.now()>=deadline){reason='time_limit';break;} const current=stack.pop()!; const remaining=1000-visited; if(remaining<=0){reason='entry_limit';break;} let batch; try{batch=await readNamesBounded(current.directory,remaining);}catch{continue;} if(batch.overflow)reason='entry_limit';
  for(const name of batch.names){if(Date.now()>=deadline){reason='time_limit';break;} if(visited>=1000){reason='entry_limit';break;} visited++; const full=path.join(current.directory,name); const relative=current.relative?path.join(current.relative,name):name; let item; try{item=await lstat(full);}catch{continue;} if(item.isSymbolicLink()||(!item.isFile()&&!item.isDirectory()))continue;
   if(name.toLowerCase().includes(query.toLowerCase())){matches.push({path:relative,type:item.isDirectory()?'directory':'file',size:item.isFile()?item.size:null});if(matches.length>=100){reason='result_limit';break;}}
   if(item.isDirectory()){if(current.depth<8)stack.push({directory:full,relative,depth:current.depth+1});else if(reason==='complete')reason='depth';}
  } if(reason!=='complete')break;
 }
 return {matches,visited,truncated:reason!=='complete'||stack.length>0,reason};
}