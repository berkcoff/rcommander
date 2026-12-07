import { spawn } from 'node:child_process';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { OperationContext, OperationTracker } from './operations/context.js';
import { runBoundedOperation, OperationFailure } from './operations/context.js';
import { HostLifecycle, HostShuttingDownError } from './operations/host-lifecycle.js';

const MAX_OUT = 2 * 1024 * 1024;
const ALLOWED_KEYS = new Set<string>([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'ENTER','ESC','TAB','SPACE','BACKSPACE','DELETE','INSERT','HOME','END','PAGEUP','PAGEDOWN','UP','DOWN','LEFT','RIGHT','SHIFT','CTRL','ALT', ...Array.from({length:12},(_,i)=>'F'+(i+1))]);
export class DesktopToolError extends Error { constructor(public readonly code:string){super(code);this.name='DesktopToolError';} }
export function validateDesktopKey(key:string):string { const k=key.toUpperCase(); if(!ALLOWED_KEYS.has(k)) throw new DesktopToolError('INVALID_KEY'); return k; }
export function validateDesktopChord(keys:string[]):string[] { if(keys.length<1||keys.length>4) throw new DesktopToolError('INVALID_CHORD'); const k=keys.map(validateDesktopKey); if(new Set(k).size!==k.length) throw new DesktopToolError('INVALID_CHORD'); if(k.includes('CTRL')&&k.includes('ALT')&&k.includes('DELETE')) throw new DesktopToolError('PROHIBITED_KEY_SEQUENCE'); return k; }
export function validateDesktopPoint(x:number,y:number,monitors:Array<{x:number;y:number;width:number;height:number}>):void { if(!Number.isInteger(x)||!Number.isInteger(y)||!monitors.some(m=>x>=m.x&&y>=m.y&&x<m.x+m.width&&y<m.y+m.height)) throw new DesktopToolError('INVALID_COORDINATES'); }

const PS = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies @('System.Drawing.dll','System.Windows.Forms.dll') -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Forms;
namespace RCommanderDesktop {
 public sealed class Mon { public string device{get;set;} public bool primary{get;set;} public int x{get;set;} public int y{get;set;} public int width{get;set;} public int height{get;set;} public int workX{get;set;} public int workY{get;set;} public int workWidth{get;set;} public int workHeight{get;set;} }
 public sealed class Win { public string hwnd{get;set;} public int pid{get;set;} public string processName{get;set;} public string creationTime{get;set;} public string title{get;set;} public int x{get;set;} public int y{get;set;} public int width{get;set;} public int height{get;set;} }
 public sealed class Shot { public string device{get;set;} public int width{get;set;} public int height{get;set;} public string base64{get;set;} }
 public static class N {
  [DllImport("wtsapi32.dll",SetLastError=true)] static extern bool WTSQuerySessionInformation(IntPtr server,int session,int info,out IntPtr buffer,out uint bytes);
  [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr buffer);
  [DllImport("user32.dll",SetLastError=true)] static extern IntPtr OpenInputDesktop(uint f,bool i,uint a);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h,int i,StringBuilder s,uint n,out uint need);
  [DllImport("user32.dll")] static extern bool EnumWindows(Proc p,IntPtr x); delegate bool Proc(IntPtr h,IntPtr x);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out R r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,uint c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f,uint x,uint y,int d,UIntPtr e);
  [DllImport("user32.dll")] static extern void keybd_event(byte k,byte s,uint f,UIntPtr e);
  [StructLayout(LayoutKind.Sequential)] struct KI{public ushort vk,scan;public uint flags,time;public UIntPtr extra;}
  [StructLayout(LayoutKind.Sequential)] struct MI{public int dx,dy;public uint mouseData,flags,time;public UIntPtr extra;}
  [StructLayout(LayoutKind.Explicit)] struct IU{[FieldOffset(0)]public KI ki;[FieldOffset(0)]public MI mi;}
  [StructLayout(LayoutKind.Sequential)] struct INP{public uint type;public IU u;}
  [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint n,INP[] inputs,int size);
  [StructLayout(LayoutKind.Sequential)] struct R{public int L,T,Rt,B;}
  const uint READ=1, CLOSE=0x10, LDN=2,LUP=4,RDN=8,RUP=16,MDN=32,MUP=64,WHEEL=0x800,KUP=2,KUNI=4;
  static void E(string c){throw new InvalidOperationException(c);}
  public static void Check(){int session=Process.GetCurrentProcess().SessionId;if(session<=0||!SystemInformation.UserInteractive)E("DESKTOP_NOT_INTERACTIVE");IntPtr state=IntPtr.Zero;uint bytes;if(!WTSQuerySessionInformation(IntPtr.Zero,session,8,out state,out bytes)||state==IntPtr.Zero||bytes<4)E("DESKTOP_NOT_INTERACTIVE");try{if(Marshal.ReadInt32(state)!=0)E("DESKTOP_NOT_INTERACTIVE");}finally{WTSFreeMemory(state);}var d=OpenInputDesktop(0,false,READ);if(d==IntPtr.Zero)E("DESKTOP_NOT_INTERACTIVE");try{var b=new StringBuilder(256);uint n;if(!GetUserObjectInformation(d,2,b,(uint)(b.Capacity*2),out n)||b.ToString()!="Default")E("DESKTOP_NOT_INTERACTIVE");}finally{CloseDesktop(d);}}
  public static Mon[] Monitors(){Check();var a=new List<Mon>();foreach(var s in Screen.AllScreens)a.Add(new Mon{device=s.DeviceName,primary=s.Primary,x=s.Bounds.X,y=s.Bounds.Y,width=s.Bounds.Width,height=s.Bounds.Height,workX=s.WorkingArea.X,workY=s.WorkingArea.Y,workWidth=s.WorkingArea.Width,workHeight=s.WorkingArea.Height});return a.ToArray();}
  public static Win[] Windows(){Check();var a=new List<Win>();int session=Process.GetCurrentProcess().SessionId;EnumWindows((h,x)=>{if(!IsWindowVisible(h)||a.Count>=100)return true;uint id;GetWindowThreadProcessId(h,out id);try{using(var p=Process.GetProcessById((int)id)){if(p.SessionId!=session)return true;var t=new StringBuilder(512);GetWindowText(h,t,t.Capacity);R r;if(!GetWindowRect(h,out r))return true;a.Add(new Win{hwnd=h.ToInt64().ToString(),pid=(int)id,processName=p.ProcessName,creationTime=p.StartTime.ToUniversalTime().ToString("o"),title=t.ToString(),x=r.L,y=r.T,width=Math.Max(0,r.Rt-r.L),height=Math.Max(0,r.B-r.T)});}}catch{}return true;},IntPtr.Zero);return a.ToArray();}
  static IntPtr Validate(string hs,int pid,string ct){ulong raw;if(!UInt64.TryParse(hs,out raw))E("INVALID_WINDOW");var h=new IntPtr(unchecked((long)raw));if(!IsWindow(h))E("STALE_WINDOW");uint actual;GetWindowThreadProcessId(h,out actual);if((int)actual!=pid)E("STALE_WINDOW");try{using(var p=Process.GetProcessById(pid)){if(p.SessionId!=Process.GetCurrentProcess().SessionId||p.StartTime.ToUniversalTime().ToString("o")!=ct)E("STALE_WINDOW");}}catch{E("STALE_WINDOW");}return h;}
  public static object Focus(string h,int p,string c){Check();var w=Validate(h,p,c);IntPtr before=GetForegroundWindow();uint beforePid;GetWindowThreadProcessId(before,out beforePid);ShowWindow(w,9);bool requested=SetForegroundWindow(w);IntPtr after=GetForegroundWindow();uint afterPid;GetWindowThreadProcessId(after,out afterPid);if(requested&&after!=w){for(int i=0;i<8&&after!=w;i++){Thread.Sleep(25);after=GetForegroundWindow();GetWindowThreadProcessId(after,out afterPid);}}if(!requested||after!=w)return new{focused=false,error="FOCUS_DENIED",targetHwnd=h,targetPid=p,foregroundBefore=before.ToInt64().ToString(),foregroundBeforePid=beforePid,foregroundAfter=after.ToInt64().ToString(),foregroundAfterPid=afterPid,setForegroundAccepted=requested};return new{focused=true,hwnd=h,pid=p,foregroundHwnd=after.ToInt64().ToString(),foregroundPid=afterPid};}
  public static object Control(string h,int p,string c,string a){Check();var w=Validate(h,p,c);bool ok=false;if(a=="minimize"){ShowWindow(w,6);ok=true;}else if(a=="maximize"){ShowWindow(w,3);ok=true;}else if(a=="restore"){ShowWindow(w,9);ok=true;}else if(a=="close")ok=PostMessage(w,CLOSE,IntPtr.Zero,IntPtr.Zero);else E("INVALID_WINDOW_ACTION");return new{accepted=ok,hwnd=h,action=a};}
  static void CheckPoint(int x,int y){foreach(var s in Screen.AllScreens){if(x>=s.Bounds.Left&&y>=s.Bounds.Top&&x<s.Bounds.Right&&y<s.Bounds.Bottom)return;}E("INVALID_COORDINATES");}
  public static object Mouse(string a,int x,int y,int x2,int y2,string b,int count,int scroll){Check();CheckPoint(x,y);if(!SetCursorPos(x,y))E("INPUT_DENIED");uint dn=b=="left"?LDN:b=="right"?RDN:MDN,up=b=="left"?LUP:b=="right"?RUP:MUP;if(a=="move")return new{action=a,x,y};if(a=="click"){for(int i=0;i<count;i++){mouse_event(dn,0,0,0,UIntPtr.Zero);mouse_event(up,0,0,0,UIntPtr.Zero);}return new{action=a,x,y,button=b,count};}if(a=="drag"){CheckPoint(x2,y2);mouse_event(LDN,0,0,0,UIntPtr.Zero);try{if(!SetCursorPos(x2,y2))E("INPUT_DENIED");}finally{mouse_event(LUP,0,0,0,UIntPtr.Zero);}return new{action=a,x,y,x2,y2};}if(a=="scroll"){if(scroll==0||Math.Abs(scroll)>1200)E("INVALID_SCROLL");mouse_event(WHEEL,0,0,scroll,UIntPtr.Zero);return new{action=a,x,y,delta=scroll};}E("INVALID_MOUSE_ACTION");return null;}
  static byte Key(string k){if(k.Length==1&&((k[0]>='A'&&k[0]<='Z')||(k[0]>='0'&&k[0]<='9')))return(byte)k[0];switch(k){case"ENTER":return 13;case"ESC":return 27;case"TAB":return 9;case"SPACE":return 32;case"BACKSPACE":return 8;case"DELETE":return 46;case"INSERT":return 45;case"HOME":return 36;case"END":return 35;case"PAGEUP":return 33;case"PAGEDOWN":return 34;case"UP":return 38;case"DOWN":return 40;case"LEFT":return 37;case"RIGHT":return 39;case"SHIFT":return 16;case"CTRL":return 17;case"ALT":return 18;default:if(k.StartsWith("F")){int n;if(Int32.TryParse(k.Substring(1),out n)&&n>=1&&n<=12)return(byte)(111+n);}E("INVALID_KEY");return 0;}}
  public static object Keyboard(string a,string k,string[] keys,string text,int hold){Check();if(a=="text"){if(text==null||text.Length>4000)E("INVALID_TEXT");foreach(char c in text){var inputs=new INP[2];inputs[0].type=1;inputs[0].u.ki=new KI{vk=0,scan=c,flags=KUNI,extra=UIntPtr.Zero};inputs[1].type=1;inputs[1].u.ki=new KI{vk=0,scan=c,flags=KUNI|KUP,extra=UIntPtr.Zero};if(SendInput(2,inputs,Marshal.SizeOf(typeof(INP)))!=2)E("INPUT_DENIED");}return new{action=a,characters=text.Length};}if(a=="press"||a=="hold"){byte v=Key(k);keybd_event(v,0,0,UIntPtr.Zero);try{if(a=="hold")Thread.Sleep(hold);}finally{keybd_event(v,0,KUP,UIntPtr.Zero);}return new{action=a,key=k};}if(a=="chord"){if(keys==null||keys.Length<1||keys.Length>4)E("INVALID_CHORD");if(Array.IndexOf(keys,"WIN")>=0||(Array.IndexOf(keys,"CTRL")>=0&&Array.IndexOf(keys,"ALT")>=0&&Array.IndexOf(keys,"DELETE")>=0))E("PROHIBITED_KEY_SEQUENCE");var v=new List<byte>();foreach(string s in keys)v.Add(Key(s));int n=0;try{foreach(byte x in v){keybd_event(x,0,0,UIntPtr.Zero);n++;}}finally{for(int i=n-1;i>=0;i--)keybd_event(v[i],0,KUP,UIntPtr.Zero);}return new{action=a,keys};}E("INVALID_KEYBOARD_ACTION");return null;}
  public static Shot Screenshot(string dev,int mw,int mh){Check();Screen s=null;foreach(var x in Screen.AllScreens)if(String.Equals(x.DeviceName,dev,StringComparison.OrdinalIgnoreCase))s=x;if(s==null)E("MONITOR_NOT_FOUND");using(var src=new Bitmap(s.Bounds.Width,s.Bounds.Height))using(var g=Graphics.FromImage(src)){g.CopyFromScreen(s.Bounds.Location,System.Drawing.Point.Empty,s.Bounds.Size);double scale=Math.Min(1.0,Math.Min((double)mw/src.Width,(double)mh/src.Height));int w=Math.Max(1,(int)(src.Width*scale)),h=Math.Max(1,(int)(src.Height*scale));using(var dst=new Bitmap(w,h))using(var dg=Graphics.FromImage(dst))using(var ms=new MemoryStream()){dg.DrawImage(src,0,0,w,h);dst.Save(ms,ImageFormat.Jpeg);return new Shot{device=s.DeviceName,width=w,height=h,base64=Convert.ToBase64String(ms.ToArray())};}}}
 }
}
'@
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__PAYLOAD__'))|ConvertFrom-Json
try {
 switch($p.action){
 'monitors'{$r=[RCommanderDesktop.N]::Monitors()}
 'windows'{$r=[RCommanderDesktop.N]::Windows()}
 'screenshot'{$r=[RCommanderDesktop.N]::Screenshot([string]$p.device,[int]$p.maxWidth,[int]$p.maxHeight)}
 'focus'{$r=[RCommanderDesktop.N]::Focus([string]$p.hwnd,[int]$p.pid,[string]$p.creationTime)}
 'control'{$r=[RCommanderDesktop.N]::Control([string]$p.hwnd,[int]$p.pid,[string]$p.creationTime,[string]$p.windowAction)}
 'mouse'{$r=[RCommanderDesktop.N]::Mouse([string]$p.mouseAction,[int]$p.x,[int]$p.y,[int]$p.x2,[int]$p.y2,[string]$p.button,[int]$p.count,[int]$p.scroll)}
 'keyboard'{$r=[RCommanderDesktop.N]::Keyboard([string]$p.keyboardAction,[string]$p.key,[string[]]$p.keys,[string]$p.text,[int]$p.holdMs)}
 default{throw 'INVALID_DESKTOP_ACTION'}
 }
 @{ok=$true;result=$r}|ConvertTo-Json -Depth 8 -Compress
} catch {
 $c=$_.Exception.Message
 if($c -notmatch '^(DESKTOP_NOT_INTERACTIVE|STALE_WINDOW|INVALID_WINDOW|FOCUS_DENIED|INPUT_DENIED|INVALID_COORDINATES|INVALID_SCROLL|INVALID_MOUSE_ACTION|INVALID_WINDOW_ACTION|INVALID_KEY|INVALID_CHORD|PROHIBITED_KEY_SEQUENCE|INVALID_TEXT|INVALID_KEYBOARD_ACTION|MONITOR_NOT_FOUND)$'){$c='DESKTOP_OPERATION_FAILED'}
 @{ok=$false;error=$c}|ConvertTo-Json -Compress
}
`;

function b64(v:unknown):string{return Buffer.from(JSON.stringify(v),'utf8').toString('base64');}
async function runDesktop(action:string,payload:Record<string,unknown>,op:OperationContext,mutation=false):Promise<any>{
 if(process.platform!=='win32')throw new DesktopToolError('WINDOWS_ONLY');op.throwIfAborted();if(mutation)op.markSideEffectStarted();
 const script=PS.replace('__PAYLOAD__',b64({...payload,action}));
 return await new Promise((resolve,reject)=>{
  const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command','-'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let out='',err='',settled=false,overflow=false;
  const finish=(v:any)=>{if(settled)return;settled=true;op.signal.removeEventListener('abort',abort);resolve(v);};
  const abort=()=>{child.kill();if(!settled){settled=true;reject(new OperationFailure(op.sideEffectState==='NOT_STARTED'?'CANCELLED':'OUTCOME_UNKNOWN','Desktop operation interrupted.'));}};
  op.signal.addEventListener('abort',abort,{once:true});
  child.stdout.setEncoding('utf8').on('data',(s:string)=>{if(out.length+s.length>MAX_OUT)overflow=true;out+=s.slice(0,Math.max(0,MAX_OUT-out.length));});
  child.stderr.setEncoding('utf8').on('data',(s:string)=>{err+=s.slice(0,Math.max(0,16384-err.length));});
  child.once('error',()=>{if(!settled){settled=true;op.signal.removeEventListener('abort',abort);reject(new DesktopToolError('DESKTOP_OPERATION_FAILED'));}});
  child.once('close',(code)=>{if(mutation&&op.sideEffectState==='STARTED')op.markSideEffectCompleted();if(overflow||code!==0){finish({ok:false,error:'DESKTOP_OPERATION_FAILED'});return;}try{const lines=out.trim().split(/\r?\n/);finish(JSON.parse(lines[lines.length-1]??''));}catch{finish({ok:false,error:'DESKTOP_OPERATION_FAILED'});}});
  child.stdin.once('error',()=>{});child.stdin.end(script + '\n','utf8');
 });
}
function unwrap(v:any):any{if(!v||v.ok!==true)throw new DesktopToolError(v?.error??'DESKTOP_OPERATION_FAILED');return v.result;}
export function desktopErrorCode(e:unknown):string{if(e instanceof OperationFailure)return e.code;if(e instanceof HostShuttingDownError)return'HOST_SHUTTING_DOWN';if(e instanceof DesktopToolError)return e.code;return'DESKTOP_OPERATION_FAILED';}
const identity={hwnd:z.string().min(1).max(32),pid:z.number().int().min(1).max(0x7fffffff),creationTime:z.string().min(1).max(64)};
export function registerDesktopTools(server:McpServer,lifecycle:HostLifecycle|undefined,tracker:OperationTracker):void{
 const reg=(name:string,description:string,schema:z.ZodType,handler:(a:any,o:OperationContext)=>Promise<any>,timeout=15000,image=false)=>{
  server.registerTool(name,{description,inputSchema:schema},async(a:any,request)=>{
   let release:(()=>void)|undefined,active:OperationContext|undefined;
   try{release=lifecycle?.beginOperation();const value=await runBoundedOperation(async(o)=>{active=o;o.throwIfAborted();return handler(a,o);},{timeoutMs:timeout,requestSignal:request.mcpReq.signal,...(lifecycle?{shutdownSignal:lifecycle.signal}:{}),tracker,...(release?{onSettled:release}:{})});
    if(image&&value?.base64){const{base64,...meta}=value;return{content:[{type:'text' as const,text:JSON.stringify(meta)},{type:'image' as const,data:base64,mimeType:'image/jpeg' as const}]};}
    return{content:[{type:'text' as const,text:JSON.stringify(value)}]};
   }catch(e){return{isError:true,content:[{type:'text' as const,text:active?.sideEffectState==='STARTED'?'OUTCOME_UNKNOWN':desktopErrorCode(e)}]};}
  });
 };
 reg('desktop_monitors','Enumerate attached displays on the current interactive Windows desktop.',z.object({}).strict(),async(_a,o)=>unwrap(await runDesktop('monitors',{},o)));
 reg('desktop_windows','Enumerate up to 100 visible top-level windows in the Host session. Includes HWND, PID, process creation identity, title and bounds; no command lines.',z.object({}).strict(),async(_a,o)=>unwrap(await runDesktop('windows',{},o)));
 reg('desktop_screenshot','Capture one monitor only on explicit request; returns JPEG up to 1280x720 and creates no files.',z.object({device:z.string().min(1).max(128).optional(),maxWidth:z.number().int().min(320).max(1280).default(1280),maxHeight:z.number().int().min(200).max(720).default(720)}).strict(),async(a,o)=>{const ms=unwrap(await runDesktop('monitors',{},o));const device=a.device??ms.find((m:any)=>m.primary)?.device;if(!device)throw new DesktopToolError('MONITOR_NOT_FOUND');return unwrap(await runDesktop('screenshot',{device,maxWidth:a.maxWidth,maxHeight:a.maxHeight},o));},20000,true);
 reg('desktop_window_focus','Restore and focus an exact HWND after revalidating PID, process creation identity and session. Windows foreground restrictions apply.',z.object(identity).strict(),async(a,o)=>unwrap(await runDesktop('focus',a,o,true)));
 reg('desktop_window_control','Minimize, maximize, restore or post WM_CLOSE to an exact revalidated window; never force-terminates the process.',z.object({...identity,action:z.enum(['minimize','maximize','restore','close'])}).strict(),async(a,o)=>unwrap(await runDesktop('control',{...a,windowAction:a.action},o,true)));
 reg('desktop_mouse','Perform one bounded move, click, drag or scroll on the physical virtual desktop.',z.object({action:z.enum(['move','click','drag','scroll']),x:z.number().int().min(-32768).max(32767),y:z.number().int().min(-32768).max(32767),x2:z.number().int().min(-32768).max(32767).optional(),y2:z.number().int().min(-32768).max(32767).optional(),button:z.enum(['left','right','middle']).default('left'),count:z.number().int().min(1).max(2).default(1),scroll:z.number().int().min(-1200).max(1200).optional()}).strict().superRefine((a,c)=>{if(a.action==='drag'&&(a.x2===undefined||a.y2===undefined))c.addIssue({code:'custom',message:'drag requires x2/y2'});if(a.action==='scroll'&&(!a.scroll||a.scroll===0))c.addIssue({code:'custom',message:'scroll requires non-zero delta'});}),async(a,o)=>{const ms=unwrap(await runDesktop('monitors',{},o));validateDesktopPoint(a.x,a.y,ms);if(a.action==='drag')validateDesktopPoint(a.x2!,a.y2!,ms);return unwrap(await runDesktop('mouse',{mouseAction:a.action,x:a.x,y:a.y,x2:a.x2??a.x,y2:a.y2??a.y,button:a.button,count:a.count,scroll:a.scroll??0},o,true));});
 reg('desktop_keyboard','Send one allowlisted key, bounded hold, chord or Unicode text to the foreground app. No key capture or persistent key-down state.',z.object({action:z.enum(['press','hold','chord','text']),key:z.string().max(16).optional(),keys:z.array(z.string().max(16)).max(4).optional(),text:z.string().max(4000).optional(),holdMs:z.number().int().min(1).max(1000).default(250)}).strict().superRefine((a,c)=>{if(a.action==='text'&&a.text===undefined)c.addIssue({code:'custom',message:'text required'});if((a.action==='press'||a.action==='hold')&&!a.key)c.addIssue({code:'custom',message:'key required'});if(a.action==='chord'&&(!a.keys||a.keys.length===0))c.addIssue({code:'custom',message:'keys required'});}),async(a,o)=>{if(a.key)validateDesktopKey(a.key);const keys=a.keys?validateDesktopChord(a.keys):[];return unwrap(await runDesktop('keyboard',{keyboardAction:a.action,key:a.key??'',keys,text:a.text??'',holdMs:a.holdMs},o,true));});
}
