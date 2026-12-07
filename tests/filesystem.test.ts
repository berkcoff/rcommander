import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import { deletePath, hashFile, movePath, readFileText, statPath, writeFileText } from '../src/filesystem.js';
const roots:string[]=[]; afterEach(async()=>{await Promise.all(roots.splice(0).map(x=>rm(x,{recursive:true,force:true})));});
async function fixture(){const root=await mkdtemp(path.join(os.tmpdir(),'rcommander-fs2-'));roots.push(root);return root;}
function op(){const created=createOperationContext();created.dispose();return created.context;}
describe('dedicated filesystem tools',()=>{
 it('reads UTF-8 text and rejects oversized or invalid paths',async()=>{const root=await fixture(), file=path.join(root,'a.txt');await writeFile(file,'hello');expect((await readFileText(file)).text).toBe('hello');await expect(readFileText(file,2)).rejects.toMatchObject({code:'FILE_TOO_LARGE'});await expect(readFileText('relative')).rejects.toMatchObject({code:'INVALID_PATH'});await expect(readFileText('bad\0path')).rejects.toMatchObject({code:'INVALID_PATH'});});
 it('creates by default and requires explicit overwrite',async()=>{const root=await fixture(), file=path.join(root,'a.txt');await writeFileText(file,'one',false,op());await expect(writeFileText(file,'two',false,op())).rejects.toMatchObject({code:'ALREADY_EXISTS'});await writeFileText(file,'two',true,op());expect(await readFile(file,'utf8')).toBe('two');});
 it('returns metadata and a streaming SHA-256 digest',async()=>{const root=await fixture(), file=path.join(root,'a.txt');await writeFile(file,'abc');expect(await statPath(file)).toMatchObject({type:'file',size:3});expect(await hashFile(file)).toMatchObject({algorithm:'sha256',hash:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',bytes:3});});
 it('moves without overwriting and deletes only the exact target',async()=>{const root=await fixture(), a=path.join(root,'a.txt'), b=path.join(root,'b.txt');await writeFile(a,'x');await movePath(a,b,op());expect(await readFile(b,'utf8')).toBe('x');await writeFile(a,'occupied');await expect(movePath(b,a,op())).rejects.toMatchObject({code:'DESTINATION_EXISTS'});await deletePath(b,false,op());await expect(readFile(b)).rejects.toMatchObject({code:'ENOENT'});});
 it('deletes empty directories without recursive mode',async()=>{const root=await fixture(), dir=path.join(root,'empty');await mkdir(dir);await deletePath(dir,false,op());await expect(statPath(dir)).rejects.toMatchObject({code:'ENOENT'});});
 it('requires explicit recursive deletion for non-empty directories',async()=>{const root=await fixture(), dir=path.join(root,'d');await mkdir(dir);await writeFile(path.join(dir,'x'),'x');await expect(deletePath(dir,false,op())).rejects.toMatchObject({code:'DIRECTORY_NOT_EMPTY'});await deletePath(dir,true,op());});
});
