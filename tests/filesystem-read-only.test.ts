import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FilesystemToolError, listDirectory, searchNames } from '../src/filesystem-read-only.js';
const fixtures:string[]=[];
afterEach(async()=>{await Promise.all(fixtures.splice(0).map((x)=>rm(x,{recursive:true,force:true})));});
async function fixture(){const root=await mkdtemp(path.join(os.tmpdir(),'rcommander-fs-'));fixtures.push(root);await mkdir(path.join(root,'Nested'));await writeFile(path.join(root,'alpha.txt'),'alpha');await writeFile(path.join(root,'Nested','report.log'),'report');return root;}
describe('account-permission filesystem operations',()=>{
 it('lists an absolute directory without a configured root allowlist',async()=>{const root=await fixture();const result=await listDirectory(root,0,1);expect(result.entries).toHaveLength(1);expect(result.entries[0]).toMatchObject({name:'alpha.txt',type:'file',size:5});expect(result).toMatchObject({offset:0,limit:1,total:null,truncated:true});const complete=await listDirectory(root,0,10);expect(complete).toMatchObject({total:2,truncated:false});expect(result.entries[0]).not.toHaveProperty('content');});
 it('searches names recursively and returns relative paths',async()=>{const root=await fixture();const result=await searchNames(root,'REPORT');expect(result.matches).toEqual([{path:path.join('Nested','report.log'),type:'file',size:6}]);expect(result.reason).toBe('complete');});
 it('rejects relative paths and invalid pagination',async()=>{const root=await fixture();await expect(listDirectory('.')).rejects.toMatchObject({code:'INVALID_PATH'});await expect(listDirectory(root,10001)).rejects.toMatchObject({code:'INVALID_OFFSET'});await expect(listDirectory(root,0,201)).rejects.toMatchObject({code:'INVALID_LIMIT'});});
 it('uses operating-system access checks for inaccessible or missing paths',async()=>{await expect(listDirectory(path.join(os.tmpdir(),'rcommander-does-not-exist'))).rejects.toBeInstanceOf(Error);});
});