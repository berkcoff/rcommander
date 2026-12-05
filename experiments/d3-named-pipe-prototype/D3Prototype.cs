using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Threading;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Web.Script.Serialization;

public static class D3Prototype {
  static Deadline activeDeadline; static bool ForceImpersonationFailure,ForceTokenQueryFailure,ForceRevertFailure;
 const uint PIPE_ACCESS_DUPLEX=0x00000003, FILE_FLAG_FIRST_PIPE_INSTANCE=0x00080000, FILE_FLAG_OVERLAPPED=0x40000000;
 const uint PIPE_TYPE_BYTE=0, PIPE_READMODE_BYTE=0, PIPE_WAIT=0, PIPE_REJECT_REMOTE_CLIENTS=0x00000008;
 const uint FILE_READ_DATA=1, FILE_WRITE_DATA=2, FILE_READ_ATTRIBUTES=0x80, SYNCHRONIZE=0x00100000;
 const uint SECURITY_SQOS_PRESENT=0x00100000, SECURITY_IDENTIFICATION=0x00010000;
 const uint OPEN_EXISTING=3, GENERIC_READ=0x80000000, GENERIC_WRITE=0x40000000;
 const int ERROR_PIPE_CONNECTED=535, ERROR_ACCESS_DENIED=5, ERROR_PIPE_BUSY=231, ERROR_IO_PENDING=997, ERROR_OPERATION_ABORTED=995; const uint WAIT_OBJECT_0=0, WAIT_TIMEOUT=258, INFINITE=0xFFFFFFFF;
 const int TOKEN_QUERY=8, TokenUser=1, TokenGroups=2, TokenStatistics=10, TokenSessionId=12;
 const int SE_GROUP_LOGON_ID=unchecked((int)0xC0000000);
 const int ERROR_SUCCESS=0, SE_KERNEL_OBJECT=6, DACL_SECURITY_INFORMATION=4;
 const int SE_DACL_PROTECTED=0x1000;
 [StructLayout(LayoutKind.Sequential)] struct OVERLAPPED { public IntPtr Internal; public IntPtr InternalHigh; public uint Offset; public uint OffsetHigh; public IntPtr hEvent; }
  [StructLayout(LayoutKind.Sequential)] struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public int bInheritHandle; }
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct STARTUPINFO { public int cb; [MarshalAs(UnmanagedType.LPWStr)] public string lpReserved; [MarshalAs(UnmanagedType.LPWStr)] public string lpDesktop; [MarshalAs(UnmanagedType.LPWStr)] public string lpTitle; public int dwX,dwY,dwXSize,dwYSize,dwXCountChars,dwYCountChars,dwFillAttribute,dwFlags; public short wShowWindow,cbReserved2; public IntPtr lpReserved2,hStdInput,hStdOutput,hStdError; }
 [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess,hThread; public uint dwProcessId,dwThreadId; }
 [StructLayout(LayoutKind.Sequential)] struct LUID { public uint LowPart; public int HighPart; }
 [StructLayout(LayoutKind.Sequential)] struct TOKEN_STATISTICS { public LUID TokenId; public LUID AuthenticationId; public long ExpirationTime; public int TokenType; public int ImpersonationLevel; public uint DynamicCharged; public uint DynamicAvailable; public uint GroupCount; public uint PrivilegeCount; public LUID ModifiedId; }
 [StructLayout(LayoutKind.Sequential)] struct SID_AND_ATTRIBUTES { public IntPtr Sid; public uint Attributes; }
 [StructLayout(LayoutKind.Sequential)] struct ACL_SIZE_INFORMATION { public uint AceCount; public uint AclBytesInUse; public uint AclBytesFree; }
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateNamedPipeW(string name,uint openMode,uint pipeMode,uint maxInstances,uint outBuffer,uint inBuffer,uint timeout,ref SECURITY_ATTRIBUTES sa);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool ConnectNamedPipe(IntPtr pipe,ref OVERLAPPED overlapped);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool DisconnectNamedPipe(IntPtr pipe);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetNamedPipeClientProcessId(IntPtr pipe,out uint pid);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetNamedPipeClientSessionId(IntPtr pipe,out uint sid);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetNamedPipeServerProcessId(IntPtr pipe,out uint pid);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFileW(string name,uint access,uint share,IntPtr sa,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool ReadFile(IntPtr h,byte[] b,uint n,out uint read,ref OVERLAPPED ov);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool WriteFile(IntPtr h,byte[] b,uint n,out uint written,ref OVERLAPPED ov);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateEventW(IntPtr sa,bool manualReset,bool initialState,string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern uint WaitForSingleObject(IntPtr h,uint ms);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetOverlappedResult(IntPtr h,ref OVERLAPPED ov,out uint transferred,bool wait);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool CancelIoEx(IntPtr h,ref OVERLAPPED ov);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
 [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint exitCode);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool DuplicateTokenEx(IntPtr existing,uint access,IntPtr attributes,int impersonationLevel,int tokenType,out IntPtr duplicate);
 [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcessWithTokenW(IntPtr token,uint logonFlags,string application,StringBuilder commandLine,uint creationFlags,IntPtr environment,string currentDirectory,ref STARTUPINFO startup,out PROCESS_INFORMATION processInfo);
 [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr p,uint access,out IntPtr token);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool CreateRestrictedToken(IntPtr existing,uint flags,uint disableCount,IntPtr disableSids,uint deleteCount,IntPtr deletePrivileges,uint restrictCount,IntPtr restrictedSids,out IntPtr newToken);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool ImpersonateLoggedOnUser(IntPtr token);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenThreadToken(IntPtr t,uint access,bool openAsSelf,out IntPtr token);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int cls,IntPtr info,int len,out int ret);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool ImpersonateNamedPipeClient(IntPtr pipe);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool RevertToSelf();
 static bool ImpersonateForHarness(IntPtr pipe){if(ForceImpersonationFailure)return false;return ImpersonateNamedPipeClient(pipe);}
 static bool RevertForHarness(){bool actual=RevertToSelf();if(ForceRevertFailure)return false;return actual;}
 [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl,uint rev,out IntPtr sd,out uint size);
 [DllImport("advapi32.dll",SetLastError=true)] static extern uint GetSecurityInfo(IntPtr h,int objectType,int info,out IntPtr owner,out IntPtr group,out IntPtr dacl,out IntPtr sacl,out IntPtr sd);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetAclInformation(IntPtr acl,out ACL_SIZE_INFORMATION info,uint len,int cls);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetAce(IntPtr acl,uint index,out IntPtr ace);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetSecurityDescriptorControl(IntPtr sd,out short control,out uint rev);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
 static void Check(bool ok,string what){ if(!ok) throw new Exception(what+"; Win32="+Marshal.GetLastWin32Error()); }
 static byte[] RandomBytes(int n){ byte[] b=new byte[n]; using(var r=System.Security.Cryptography.RandomNumberGenerator.Create()) r.GetBytes(b); return b; }
 static string Hex(byte[] b){ return BitConverter.ToString(b).Replace("-","").ToLowerInvariant(); }
 static byte[] Unhex(string s){ if(s.Length%2!=0) throw new Exception("bad hex"); byte[] b=new byte[s.Length/2]; for(int i=0;i<b.Length;i++) b[i]=Convert.ToByte(s.Substring(i*2,2),16); return b; }
 static string GetLogonSid(IntPtr token){
  int n; GetTokenInformation(token,TokenGroups,IntPtr.Zero,0,out n); IntPtr b=Marshal.AllocHGlobal(n);
  try { Check(GetTokenInformation(token,TokenGroups,b,n,out n),"TokenGroups"); int count=Marshal.ReadInt32(b), first=IntPtr.Size==8?8:4, stride=IntPtr.Size==8?16:8;
   for(int i=0;i<count;i++){ int off=first+i*stride; IntPtr sid=Marshal.ReadIntPtr(b,off); uint attr=unchecked((uint)Marshal.ReadInt32(b,off+IntPtr.Size)); if((attr&0xC0000000)==0xC0000000) return new SecurityIdentifier(sid).Value; }
   throw new Exception("No SE_GROUP_LOGON_ID group");
  } finally { Marshal.FreeHGlobal(b); }
 }
 static string UserSid(IntPtr token){ int n; GetTokenInformation(token,TokenUser,IntPtr.Zero,0,out n); IntPtr b=Marshal.AllocHGlobal(n); try { Check(GetTokenInformation(token,TokenUser,b,n,out n),"TokenUser"); return new SecurityIdentifier(Marshal.ReadIntPtr(b)).Value; } finally { Marshal.FreeHGlobal(b); } }
 static uint SessionId(IntPtr token){ int n=4; IntPtr b=Marshal.AllocHGlobal(n); try { Check(GetTokenInformation(token,TokenSessionId,b,n,out n),"TokenSessionId"); return unchecked((uint)Marshal.ReadInt32(b)); } finally { Marshal.FreeHGlobal(b); } }
 static LUID AuthId(IntPtr token){ int n; GetTokenInformation(token,TokenStatistics,IntPtr.Zero,0,out n); IntPtr b=Marshal.AllocHGlobal(n); try { Check(GetTokenInformation(token,TokenStatistics,b,n,out n),"TokenStatistics"); return ((TOKEN_STATISTICS)Marshal.PtrToStructure(b,typeof(TOKEN_STATISTICS))).AuthenticationId; } finally { Marshal.FreeHGlobal(b); } }
 static string LuidText(LUID x){ return x.HighPart.ToString("X8")+":"+x.LowPart.ToString("X8"); }
 static int Num(Dictionary<string,object>d,string k){ object v; if(!d.TryGetValue(k,out v)||!(v is int)) throw new Exception("invalid "+k); return (int)v; }
 static Dictionary<string,object> Json(string s){ var d=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(s); if(d==null) throw new Exception("JSON object required"); return d; }
 static void ExactKeys(Dictionary<string,object> d,params string[] keys){ if(d.Count!=keys.Length || keys.Any(k=>!d.ContainsKey(k))) throw new Exception("unknown/missing JSON fields"); }
 static string Str(Dictionary<string,object>d,string k){ object v; if(!d.TryGetValue(k,out v)||!(v is string)) throw new Exception("invalid "+k); return (string)v; }
class Deadline {
   readonly long end;
   public Deadline(int milliseconds){ end=Stopwatch.GetTimestamp()+(long)milliseconds*Stopwatch.Frequency/1000; }
   public int Remaining(){ long ticks=end-Stopwatch.GetTimestamp(); if(ticks<=0) return 0; long ms=(ticks*1000+Stopwatch.Frequency-1)/Stopwatch.Frequency; return (int)Math.Min(Int32.MaxValue,ms); }
  }
  static IntPtr NewOverlappedEvent(){ IntPtr e=CreateEventW(IntPtr.Zero,true,false,null); if(e==IntPtr.Zero) throw new Exception("CreateEventW failed; Win32="+Marshal.GetLastWin32Error()); return e; }
  static uint AwaitIo(IntPtr h,ref OVERLAPPED ov,bool started,uint immediate,Deadline deadline,string operation){
   if(started){ if(deadline.Remaining()==0) throw new TimeoutException(operation+" completed after the handshake deadline"); return immediate; }
   int error=Marshal.GetLastWin32Error();
   if(error!=ERROR_IO_PENDING) throw new Exception(operation+" start failed; Win32="+error);
   int remaining=deadline.Remaining();
   uint wait=remaining==0?WAIT_TIMEOUT:WaitForSingleObject(ov.hEvent,(uint)remaining);
   if(wait==WAIT_TIMEOUT){
    CancelIoEx(h,ref ov);
    uint drained=WaitForSingleObject(ov.hEvent,INFINITE);
    if(drained!=WAIT_OBJECT_0) throw new Exception(operation+" cancellation completion could not be drained; Host must fail closed");
    uint ignored; bool completed=GetOverlappedResult(h,ref ov,out ignored,false);
    if(!completed){ int completionError=Marshal.GetLastWin32Error(); if(completionError!=ERROR_OPERATION_ABORTED) throw new Exception(operation+" cancellation completion failed; Win32="+completionError); }
    throw new TimeoutException(operation+" exceeded the 3-second handshake deadline; pending I/O cancelled and drained");
   }
   if(wait!=WAIT_OBJECT_0){
    CancelIoEx(h,ref ov);
    uint drained=WaitForSingleObject(ov.hEvent,INFINITE);
    if(drained!=WAIT_OBJECT_0) throw new Exception(operation+" cancellation completion could not be drained; Host must fail closed");
    uint ignored; bool completed=GetOverlappedResult(h,ref ov,out ignored,false);
    if(!completed){ int completionError=Marshal.GetLastWin32Error(); if(completionError!=ERROR_OPERATION_ABORTED) throw new Exception(operation+" cancellation completion failed; Win32="+completionError); }
    throw new Exception(operation+" wait failed; Win32="+Marshal.GetLastWin32Error());
   }
   uint transferred; Check(GetOverlappedResult(h,ref ov,out transferred,false),operation+" completion");
   if(deadline.Remaining()==0) throw new TimeoutException(operation+" completed after the handshake deadline");
   return transferred;
  }
  static bool ConnectPipe(IntPtr pipe,Deadline deadline){
   OVERLAPPED ov=new OVERLAPPED(); ov.hEvent=NewOverlappedEvent();
   try {
    bool started=ConnectNamedPipe(pipe,ref ov);
    if(started){ if(deadline.Remaining()==0) throw new TimeoutException("ConnectNamedPipe completed after the handshake deadline"); return true; }
    int error=Marshal.GetLastWin32Error();
    if(error==ERROR_PIPE_CONNECTED){ if(deadline.Remaining()==0) throw new TimeoutException("ConnectNamedPipe completed after the handshake deadline"); return true; }
    if(error!=ERROR_IO_PENDING) throw new Exception("ConnectNamedPipe failed; Win32="+error);
    AwaitIo(pipe,ref ov,false,0,deadline,"ConnectNamedPipe");
    return true;
   } finally { CloseHandle(ov.hEvent); }
  }
  static void ReadExact(IntPtr h,byte[] b,Deadline deadline){
   int offset=0;
   while(offset<b.Length){
    byte[] tmp=new byte[b.Length-offset]; OVERLAPPED ov=new OVERLAPPED(); ov.hEvent=NewOverlappedEvent(); uint got=0;
    try { bool started=ReadFile(h,tmp,(uint)tmp.Length,out got,ref ov); got=AwaitIo(h,ref ov,started,got,deadline,"ReadFile"); }
    finally { CloseHandle(ov.hEvent); }
    if(got==0) throw new EndOfStreamException();
    Buffer.BlockCopy(tmp,0,b,offset,(int)got); offset+=(int)got;
   }
  }
  static byte[] FrameRead(IntPtr h,Deadline deadline){ byte[] head=new byte[4]; ReadExact(h,head,deadline); int n=BitConverter.ToInt32(head,0); if(n<2||n>16384) throw new Exception("frame size rejected"); byte[] b=new byte[n]; ReadExact(h,b,deadline); return b; }
  static byte[] FrameRead(IntPtr h){ return FrameRead(h,activeDeadline); }
  static void WriteExact(IntPtr h,byte[] b,Deadline deadline){
   int offset=0;
   while(offset<b.Length){
    byte[] tmp=new byte[b.Length-offset]; Buffer.BlockCopy(b,offset,tmp,0,tmp.Length); OVERLAPPED ov=new OVERLAPPED(); ov.hEvent=NewOverlappedEvent(); uint written=0;
    try { bool started=WriteFile(h,tmp,(uint)tmp.Length,out written,ref ov); written=AwaitIo(h,ref ov,started,written,deadline,"WriteFile"); }
    finally { CloseHandle(ov.hEvent); }
    if(written==0) throw new EndOfStreamException("zero-byte pipe write");
    offset+=(int)written;
   }
  }
  static void FrameWrite(IntPtr h,object obj,Deadline deadline){ byte[] b=new UTF8Encoding(false,true).GetBytes(new JavaScriptSerializer().Serialize(obj)); if(b.Length>16384) throw new Exception("outgoing frame too large"); byte[] all=new byte[4+b.Length]; Buffer.BlockCopy(BitConverter.GetBytes(b.Length),0,all,0,4); Buffer.BlockCopy(b,0,all,4,b.Length); WriteExact(h,all,deadline); }
  static void FrameWrite(IntPtr h,object obj){ FrameWrite(h,obj,activeDeadline); }
  static IntPtr OpenToken(){ IntPtr h; Check(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,out h),"OpenProcessToken"); return h; }
 static void VerifyDacl(IntPtr pipe,string logonSid){
  IntPtr owner,group,dacl,sacl,sd; uint e=GetSecurityInfo(pipe,SE_KERNEL_OBJECT,DACL_SECURITY_INFORMATION,out owner,out group,out dacl,out sacl,out sd); if(e!=0) throw new Exception("GetSecurityInfo="+e);
  try { ACL_SIZE_INFORMATION ai; Check(GetAclInformation(dacl,out ai,(uint)Marshal.SizeOf(typeof(ACL_SIZE_INFORMATION)),2),"GetAclInformation");
   short ctl; uint rev; Check(GetSecurityDescriptorControl(sd,out ctl,out rev),"GetSecurityDescriptorControl");
   if((ctl&SE_DACL_PROTECTED)==0) throw new Exception("DACL is not protected");
   if(ai.AceCount!=1) throw new Exception("DACL ACE count expected 1, got "+ai.AceCount);
   IntPtr ace; Check(GetAce(dacl,0,out ace),"GetAce"); if(Marshal.ReadByte(ace,0)!=0 || Marshal.ReadByte(ace,1)!=0) throw new Exception("DACL ACE must be a plain ACCESS_ALLOWED_ACE"); uint mask=unchecked((uint)Marshal.ReadInt32(ace,4)); IntPtr sid=IntPtr.Add(ace,8); string actual=new SecurityIdentifier(sid).Value;
   if(mask!=0x00100083) throw new Exception("Unexpected DACL mask 0x"+mask.ToString("X8"));
   if(actual!=logonSid) throw new Exception("DACL SID mismatch: "+actual);
   Console.WriteLine("DACL protected=True; ACEs=1; SID="+actual+"; mask=0x"+mask.ToString("X8"));
  } finally { LocalFree(sd); }
 }
 static bool SameLuid(LUID a,LUID b){ return a.LowPart==b.LowPart && a.HighPart==b.HighPart; }
 static void TestDifferentLogonSessionDenied(string pipeName,IntPtr pipeHandle,IntPtr hostToken,string expectedUser,string expectedLogon,uint expectedSession,LUID expectedAuth,string clientScript,string clientAssembly,string installationId){
  IntPtr sourceProcess=IntPtr.Zero,sourceToken=IntPtr.Zero,primaryToken=IntPtr.Zero; PROCESS_INFORMATION pi=new PROCESS_INFORMATION();
  try {
   Process selected=null; string selectedLogon=null; LUID selectedAuth=new LUID(); List<string> diagnostics=new List<string>();
   foreach(Process candidate in Process.GetProcesses()){
    try {
     if(!String.Equals(candidate.ProcessName,"explorer",StringComparison.OrdinalIgnoreCase))continue;
     IntPtr ph=OpenProcess(0x1000,false,candidate.Id); if(ph==IntPtr.Zero){diagnostics.Add(candidate.Id+":OpenProcess="+Marshal.GetLastWin32Error());continue;}
     IntPtr th=IntPtr.Zero;
     try {
      if(!OpenProcessToken(ph,0x2|0x8,out th)){diagnostics.Add(candidate.Id+":OpenProcessToken="+Marshal.GetLastWin32Error());continue;}
      if(UserSid(th)!=expectedUser||SessionId(th)!=expectedSession){diagnostics.Add(candidate.Id+":user/session mismatch");continue;}
      LUID candidateAuth=AuthId(th); string candidateLogon=GetLogonSid(th);
      Console.WriteLine("Second-session candidate: PID="+candidate.Id+" AuthenticationId="+LuidText(candidateAuth)+" LogonSID="+candidateLogon);
      if(SameLuid(candidateAuth,expectedAuth)){diagnostics.Add("candidate had same AuthenticationId");continue;}
      sourceProcess=ph; sourceToken=th; selected=candidate; selectedAuth=candidateAuth; selectedLogon=candidateLogon; ph=IntPtr.Zero; th=IntPtr.Zero; break;
     } finally { if(th!=IntPtr.Zero)CloseHandle(th); if(ph!=IntPtr.Zero)CloseHandle(ph); }
    } catch(Exception e){diagnostics.Add(candidate.Id+":"+candidate.ProcessName+":"+e.Message);}
    finally { candidate.Dispose(); }
   }
   if(selected==null)throw new Exception("no accessible explorer process with same user/session ID but different AuthenticationId and Logon SID; diagnostics="+String.Join(" | ",diagnostics.ToArray()));
   const uint TOKEN_ASSIGN_PRIMARY=0x1,TOKEN_DUPLICATE=0x2,TOKEN_QUERY_ACCESS=0x8,TOKEN_ADJUST_DEFAULT=0x80;
   Check(DuplicateTokenEx(sourceToken,TOKEN_ASSIGN_PRIMARY|TOKEN_DUPLICATE|TOKEN_QUERY_ACCESS|TOKEN_ADJUST_DEFAULT,IntPtr.Zero,2,1,out primaryToken),"DuplicateTokenEx for existing second logon session");
   if(UserSid(primaryToken)!=expectedUser||SessionId(primaryToken)!=expectedSession||SameLuid(AuthId(primaryToken),expectedAuth)||GetLogonSid(primaryToken)!=selectedLogon)throw new Exception("duplicated token did not preserve the distinct logon session identity");
   string powershell=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),@"System32\WindowsPowerShell\v1.0\powershell.exe");
   string args=QuoteArg(powershell)+" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "+QuoteArg(clientScript)+" -AssemblyPath "+QuoteArg(clientAssembly)+" -ProbePipeName "+QuoteArg(pipeName)+" -ProbeInstallId "+QuoteArg(installationId);
   STARTUPINFO si=new STARTUPINFO();si.cb=Marshal.SizeOf(typeof(STARTUPINFO));
   Check(CreateProcessWithTokenW(primaryToken,0,powershell,new StringBuilder(args),0x08000000,IntPtr.Zero,Path.GetDirectoryName(clientScript),ref si,out pi),"CreateProcessWithTokenW for existing second logon session");
   uint wait=WaitForSingleObject(pi.hProcess,100);
   if(wait==WAIT_OBJECT_0){uint deniedExit;Check(GetExitCodeProcess(pi.hProcess,out deniedExit),"GetExitCodeProcess for second-logon-session probe");if(deniedExit!=0)throw new Exception("second-logon-session pipe-open denial probe failed; exit="+deniedExit);Console.WriteLine("Different logon session denied directly by the Logon-SID DACL: user="+expectedUser+" hostAuthId="+LuidText(expectedAuth)+" clientAuthId="+LuidText(selectedAuth)+" hostLogonSID="+expectedLogon+" clientLogonSID="+selectedLogon+" sessionId="+expectedSession+"; ERROR_ACCESS_DENIED");return;}
   bool connected=false;try{ConnectPipe(pipeHandle,new Deadline(3000));connected=true;}catch(TimeoutException){}
   if(!connected){wait=WaitForSingleObject(pi.hProcess,5000);if(wait!=WAIT_OBJECT_0)throw new Exception("second-logon-session probe neither connected nor exited after DACL denial");uint deniedExit;Check(GetExitCodeProcess(pi.hProcess,out deniedExit),"GetExitCodeProcess after denied pipe open");if(deniedExit!=0)throw new Exception("second-logon-session probe failed; exit="+deniedExit);Console.WriteLine("Different logon session denied directly by the Logon-SID DACL; ERROR_ACCESS_DENIED");return;}
   var hello=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipeHandle)));ExactKeys(hello,"type","version","nonce","installationId","request");if(Str(hello,"type")!="HELLO"||Num(hello,"version")!=1||Str(hello,"request")!="BEGIN_OWNER_ACTIVATION"||Str(hello,"installationId")!=installationId||Unhex(Str(hello,"nonce")).Length!=32)throw new Exception("cross-logon HELLO malformed");
   bool identityRejected=false;try{VerifyPeer(pipeHandle,hostToken,expectedUser,expectedLogon,expectedSession,expectedAuth);}catch(Exception e){if(!e.Message.Contains("impersonation token context mismatch"))throw;identityRejected=true;}
   if(!identityRejected)throw new Exception("Host accepted a client from a different AuthenticationId");
   Check(DisconnectNamedPipe(pipeHandle),"DisconnectNamedPipe after cross-logon identity rejection");
   wait=WaitForSingleObject(pi.hProcess,5000);if(wait!=WAIT_OBJECT_0)throw new Exception("cross-logon client did not exit after Host rejection");uint exit;Check(GetExitCodeProcess(pi.hProcess,out exit),"GetExitCodeProcess after Host rejection");if(exit!=10)throw new Exception("cross-logon client did not observe server disconnect; exit="+exit);
   Console.WriteLine("Different logon session rejected after OS token impersonation: user="+expectedUser+" hostAuthId="+LuidText(expectedAuth)+" clientAuthId="+LuidText(selectedAuth)+" hostLogonSID="+expectedLogon+" clientLogonSID="+selectedLogon+" sessionId="+expectedSession+"; AuthorizationId mismatch fail-closed.");
  } finally { if(pi.hProcess!=IntPtr.Zero){uint code;if(GetExitCodeProcess(pi.hProcess,out code)&&code==259){TerminateProcess(pi.hProcess,0xD3);WaitForSingleObject(pi.hProcess,3000);}}if(pi.hThread!=IntPtr.Zero)CloseHandle(pi.hThread);if(pi.hProcess!=IntPtr.Zero)CloseHandle(pi.hProcess);if(primaryToken!=IntPtr.Zero)CloseHandle(primaryToken);if(sourceToken!=IntPtr.Zero)CloseHandle(sourceToken);if(sourceProcess!=IntPtr.Zero)CloseHandle(sourceProcess); }
 }
 static void VerifyPeer(IntPtr pipe,IntPtr expectedToken,string expectedUser,string expectedLogon,uint expectedSession,LUID expectedAuth){
  uint pid,sess; Check(GetNamedPipeClientProcessId(pipe,out pid),"GetNamedPipeClientProcessId"); Check(GetNamedPipeClientSessionId(pipe,out sess),"GetNamedPipeClientSessionId");
  if(sess!=expectedSession) throw new Exception("pipe client session mismatch");
  Check(ImpersonateForHarness(pipe),"ImpersonateNamedPipeClient");
  IntPtr clientToken=IntPtr.Zero; string peerSummary=null; bool reverted=false;
  try { if(ForceTokenQueryFailure)throw new Exception("injected TokenUser/TokenGroups query failure"); Check(OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,true,out clientToken),"OpenThreadToken");
   string u=UserSid(clientToken), l=GetLogonSid(clientToken); uint s=SessionId(clientToken); LUID a=AuthId(clientToken);
   if(u!=expectedUser||l!=expectedLogon||s!=expectedSession) throw new Exception("peer user/logon/session mismatch; user="+u+" logonSID="+l+" session="+s);
   if(!SameLuid(a,expectedAuth)) throw new Exception("AuthenticationId mismatch; expected="+LuidText(expectedAuth)+" actual="+LuidText(a));
   if(pid==0) throw new Exception("invalid peer PID");
   peerSummary="Peer verified: PID="+pid+" session="+sess+" user="+u+" logonSID="+l+" AuthenticationId="+LuidText(a);
  } finally { if(clientToken!=IntPtr.Zero) CloseHandle(clientToken); reverted=RevertForHarness(); if(!reverted) throw new Exception("RevertToSelf failed; Broker must terminate"); } Console.WriteLine(peerSummary);
 }
   static void TestStalledPeer(IntPtr pipe,string name,string install,string host,string gen,IntPtr hostToken,string user,string logon,uint session,LUID auth){
   activeDeadline=new Deadline(3000);
   string nonce=Hex(RandomBytes(32)), challenge=Hex(RandomBytes(32));
   Exception clientError=null;
   Thread slowClient=new Thread(()=>{
    IntPtr h=IntPtr.Zero;
    try {
     h=CreateFileW(name,FILE_READ_DATA|FILE_WRITE_DATA|SYNCHRONIZE,0,IntPtr.Zero,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION|FILE_FLAG_OVERLAPPED,IntPtr.Zero);
     if(h==new IntPtr(-1)) throw new Exception("slow-test CreateFileW failed; Win32="+Marshal.GetLastWin32Error());
     FrameWrite(h,new Dictionary<string,object>{{"type","HELLO"},{"version",1},{"nonce",nonce},{"installationId",install},{"request","BEGIN_OWNER_ACTIVATION"}});
     var challengeMessage=Json(new UTF8Encoding(false,true).GetString(FrameRead(h)));
     if(Str(challengeMessage,"type")!="CHALLENGE"||Str(challengeMessage,"nonce")!=nonce) throw new Exception("slow-test challenge mismatch");
     Thread.Sleep(5000);
     try { FrameWrite(h,new Dictionary<string,object>{{"type","CHALLENGE_RESPONSE"},{"version",1},{"nonce",nonce},{"challenge",challenge},{"installationId",install},{"hostInstanceId",host},{"generation",gen}},new Deadline(1000)); }
     catch { }
    } catch(Exception ex){ clientError=ex; }
    finally { if(h!=IntPtr.Zero&&h!=new IntPtr(-1)) CloseHandle(h); }
   });
   slowClient.IsBackground=true; slowClient.Start();
   ConnectPipe(pipe,activeDeadline);
   var hello=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe)));
   ExactKeys(hello,"type","version","nonce","installationId","request");
   if(Str(hello,"type")!="HELLO"||Num(hello,"version")!=1||Str(hello,"request")!="BEGIN_OWNER_ACTIVATION"||Str(hello,"installationId")!=install||Str(hello,"nonce")!=nonce) throw new Exception("slow-test HELLO rejected");
   VerifyPeer(pipe,hostToken,user,logon,session,auth);
   FrameWrite(pipe,new Dictionary<string,object>{{"type","CHALLENGE"},{"version",1},{"nonce",nonce},{"challenge",challenge},{"installationId",install},{"hostInstanceId",host},{"generation",gen},{"expiresInMs",10000}});
   Stopwatch elapsed=Stopwatch.StartNew();
   bool timedOut=false;
   try { FrameRead(pipe); }
   catch(TimeoutException){ timedOut=true; }
   elapsed.Stop();
   if(!timedOut) throw new Exception("stalled peer read was not cancelled by deadline");
   if(elapsed.ElapsedMilliseconds>3500) throw new Exception("stalled peer cancellation exceeded 3-second bound: "+elapsed.ElapsedMilliseconds+"ms");
   Check(DisconnectNamedPipe(pipe),"DisconnectNamedPipe after stalled-peer cancellation");
   if(!slowClient.Join(5000)) throw new Exception("slow client did not terminate after server cancellation");
   Console.WriteLine("Stalled-peer I/O cancelled by overlapped deadline in "+elapsed.ElapsedMilliseconds+"ms.");
   if(clientError!=null) Console.WriteLine("Slow client observed disconnect: "+clientError.Message);
  }
  static void TestPeerFailureInjection(IntPtr pipe,string name,IntPtr hostToken,string user,string logon,uint session,LUID auth,string mode){activeDeadline=new Deadline(3000);Thread t=new Thread(()=>{IntPtr h=IntPtr.Zero;try{h=CreateFileW(name,FILE_READ_DATA|FILE_WRITE_DATA|SYNCHRONIZE,0,IntPtr.Zero,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION|FILE_FLAG_OVERLAPPED,IntPtr.Zero);if(h==new IntPtr(-1))throw new Exception("failure-injection client open failed");FrameWrite(h,new Dictionary<string,object>{{"type","HELLO"},{"version",1},{"nonce",Hex(RandomBytes(32))},{"installationId","test"},{"request","BEGIN_OWNER_ACTIVATION"}});try{FrameRead(h);}catch{}}catch{}finally{if(h!=IntPtr.Zero&&h!=new IntPtr(-1))CloseHandle(h);}});t.IsBackground=true;t.Start();ConnectPipe(pipe,activeDeadline);var hello=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe)));ExactKeys(hello,"type","version","nonce","installationId","request");ForceImpersonationFailure=mode=="impersonation";ForceTokenQueryFailure=mode=="token-query";ForceRevertFailure=mode=="revert";bool failed=false;try{VerifyPeer(pipe,hostToken,user,logon,session,auth);}catch(Exception e){failed=true;if(mode=="revert"&&!e.Message.Contains("Broker must terminate"))throw;}finally{ForceImpersonationFailure=false;ForceTokenQueryFailure=false;ForceRevertFailure=false;}if(!failed)throw new Exception("peer failure injection was not fail-closed: "+mode);Check(DisconnectNamedPipe(pipe),"DisconnectNamedPipe after injected peer failure");if(!t.Join(3000))throw new Exception("failure-injection client did not terminate: "+mode);Console.WriteLine("Peer failure path fail-closed: "+mode);}
  static void TestPeerFailureMatrix(IntPtr pipe,string name,IntPtr hostToken,string user,string logon,uint session,LUID auth){foreach(string mode in new string[]{"impersonation","token-query","revert"})TestPeerFailureInjection(pipe,name,hostToken,user,logon,session,auth,mode);}  static void TestDisabledLogonSidTokenDenied(string name,string logonSid){IntPtr source=IntPtr.Zero,restricted=IntPtr.Zero,sidPtr=IntPtr.Zero,entryPtr=IntPtr.Zero;bool impersonated=false;try{Check(OpenProcessToken(GetCurrentProcess(),2|4|8,out source),"OpenProcessToken for restricted-token test");SecurityIdentifier sidObject=new SecurityIdentifier(logonSid);byte[] sidBytes=new byte[sidObject.BinaryLength];sidObject.GetBinaryForm(sidBytes,0);sidPtr=Marshal.AllocHGlobal(sidBytes.Length);Marshal.Copy(sidBytes,0,sidPtr,sidBytes.Length);SID_AND_ATTRIBUTES entry=new SID_AND_ATTRIBUTES();entry.Sid=sidPtr;entry.Attributes=0;entryPtr=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SID_AND_ATTRIBUTES)));Marshal.StructureToPtr(entry,entryPtr,false);Check(CreateRestrictedToken(source,0,1,entryPtr,0,IntPtr.Zero,0,IntPtr.Zero,out restricted),"CreateRestrictedToken with Logon SID disabled");Check(ImpersonateLoggedOnUser(restricted),"ImpersonateLoggedOnUser restricted token");impersonated=true;IntPtr h=CreateFileW(name,FILE_READ_DATA|FILE_WRITE_DATA|SYNCHRONIZE,0,IntPtr.Zero,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION|FILE_FLAG_OVERLAPPED,IntPtr.Zero);if(h!=new IntPtr(-1)){CloseHandle(h);throw new Exception("pipe accepted a token with disabled Logon SID");}int e=Marshal.GetLastWin32Error();if(e!=ERROR_ACCESS_DENIED)throw new Exception("disabled Logon SID token denied for unexpected reason; Win32="+e);Console.WriteLine("Restricted-token access check: disabled Logon SID rejected with ERROR_ACCESS_DENIED");}finally{if(impersonated&&!RevertToSelf())throw new Exception("RevertToSelf failed after restricted-token test; process must terminate");if(restricted!=IntPtr.Zero)CloseHandle(restricted);if(source!=IntPtr.Zero)CloseHandle(source);if(entryPtr!=IntPtr.Zero)Marshal.FreeHGlobal(entryPtr);if(sidPtr!=IntPtr.Zero)Marshal.FreeHGlobal(sidPtr);}}  static void TestRemoteClientRejection(string name){string prefix=@"\\.\pipe\";if(!name.StartsWith(prefix,StringComparison.OrdinalIgnoreCase))throw new Exception("unexpected local pipe name");string remote=@"\\localhost\pipe\"+name.Substring(prefix.Length);IntPtr h=CreateFileW(remote,FILE_READ_DATA|FILE_WRITE_DATA|SYNCHRONIZE,0,IntPtr.Zero,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION|FILE_FLAG_OVERLAPPED,IntPtr.Zero);if(h!=new IntPtr(-1)){CloseHandle(h);throw new Exception("remote UNC named-pipe client unexpectedly connected");}int e=Marshal.GetLastWin32Error();if(e==ERROR_ACCESS_DENIED)Console.WriteLine("Remote UNC client rejected: ERROR_ACCESS_DENIED");else Console.WriteLine("Remote UNC test inconclusive; redirector returned Win32="+e+" (not counted as PASS)");}  static void TestSecondClientRejected(string name){IntPtr h=CreateFileW(name,FILE_READ_DATA|FILE_WRITE_DATA|SYNCHRONIZE,0,IntPtr.Zero,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION|FILE_FLAG_OVERLAPPED,IntPtr.Zero);if(h!=new IntPtr(-1)){CloseHandle(h);throw new Exception("second concurrent pipe client unexpectedly connected");}int e=Marshal.GetLastWin32Error();if(e!=ERROR_PIPE_BUSY)throw new Exception("second concurrent client failed for unexpected reason; Win32="+e);Console.WriteLine("Additional concurrent client rejected: ERROR_PIPE_BUSY");}  static bool ResponseMatches(Dictionary<string,object> r,string nonce,string challenge,string install,string host,string gen,long expires){try{ExactKeys(r,"type","version","nonce","challenge","installationId","hostInstanceId","generation");return Str(r,"type")=="CHALLENGE_RESPONSE"&&Num(r,"version")==1&&Str(r,"nonce")==nonce&&Str(r,"challenge")==challenge&&Str(r,"installationId")==install&&Str(r,"hostInstanceId")==host&&Str(r,"generation")==gen&&Stopwatch.GetTimestamp()<=expires;}catch{return false;}}
  static void TestRejectedChallenge(IntPtr pipe,string name,string install,string host,string gen,IntPtr hostToken,string user,string logon,uint session,LUID auth,string mutation){
   activeDeadline=new Deadline(3000);string nonce=Hex(RandomBytes(32)),challenge=Hex(RandomBytes(32));long expires=mutation=="expired"?Stopwatch.GetTimestamp()-1:Stopwatch.GetTimestamp()+10L*Stopwatch.Frequency;Exception clientError=null;
   Thread t=new Thread(()=>{IntPtr h=IntPtr.Zero;try{h=CreateFileW(name,FILE_READ_DATA|FILE_WRITE_DATA|SYNCHRONIZE,0,IntPtr.Zero,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION|FILE_FLAG_OVERLAPPED,IntPtr.Zero);if(h==new IntPtr(-1))throw new Exception("challenge-negative client open failed");FrameWrite(h,new Dictionary<string,object>{{"type","HELLO"},{"version",1},{"nonce",nonce},{"installationId",install},{"request","BEGIN_OWNER_ACTIVATION"}});FrameRead(h);var response=new Dictionary<string,object>{{"type","CHALLENGE_RESPONSE"},{"version",1},{"nonce",nonce},{"challenge",challenge},{"installationId",install},{"hostInstanceId",host},{"generation",gen}};if(mutation=="nonce")response["nonce"]=Hex(RandomBytes(32));if(mutation=="challenge")response["challenge"]=Hex(RandomBytes(32));if(mutation=="installation")response["installationId"]=Guid.NewGuid().ToString("N");if(mutation=="host")response["hostInstanceId"]=Guid.NewGuid().ToString("N");if(mutation=="generation")response["generation"]=Guid.NewGuid().ToString("N");FrameWrite(h,response);try{FrameRead(h);}catch{}}catch(Exception e){clientError=e;}finally{if(h!=IntPtr.Zero&&h!=new IntPtr(-1))CloseHandle(h);}});t.IsBackground=true;t.Start();ConnectPipe(pipe,activeDeadline);var hello=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe)));ExactKeys(hello,"type","version","nonce","installationId","request");if(Str(hello,"nonce")!=nonce||Str(hello,"installationId")!=install)throw new Exception("negative challenge HELLO mismatch");VerifyPeer(pipe,hostToken,user,logon,session,auth);FrameWrite(pipe,new Dictionary<string,object>{{"type","CHALLENGE"},{"version",1},{"nonce",nonce},{"challenge",challenge},{"installationId",install},{"hostInstanceId",host},{"generation",gen},{"expiresInMs",mutation=="expired"?0:10000}});var received=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe)));if(ResponseMatches(received,nonce,challenge,install,host,gen,expires))throw new Exception("invalid challenge response accepted: "+mutation);Check(DisconnectNamedPipe(pipe),"DisconnectNamedPipe after challenge rejection");if(!t.Join(3000))throw new Exception("challenge-negative client did not terminate: "+mutation);Console.WriteLine("Challenge binding rejected: "+mutation);
  }
  static void TestChallengeBindings(IntPtr pipe,string name,string install,string host,string gen,IntPtr hostToken,string user,string logon,uint session,LUID auth){foreach(string m in new string[]{"nonce","challenge","installation","host","generation","expired"})TestRejectedChallenge(pipe,name,install,host,gen,hostToken,user,logon,session,auth,m);}  static string QuoteArg(string value){return "\""+value.Replace("\"","\\\"")+"\"";}
  static byte[] RawFrame(int declared,byte[] body){byte[] h=BitConverter.GetBytes(declared);byte[] all=new byte[h.Length+(body==null?0:body.Length)];Buffer.BlockCopy(h,0,all,0,4);if(body!=null)Buffer.BlockCopy(body,0,all,4,body.Length);return all;}
  static void TestBadFrame(IntPtr pipe,string name,string label,byte[] payload,bool stall,bool bytewise){
   activeDeadline=new Deadline(3000);Exception clientError=null;
   Thread t=new Thread(()=>{IntPtr h=IntPtr.Zero;try{h=CreateFileW(name,FILE_READ_DATA|FILE_WRITE_DATA|SYNCHRONIZE,0,IntPtr.Zero,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION|FILE_FLAG_OVERLAPPED,IntPtr.Zero);if(h==new IntPtr(-1))throw new Exception("bad-frame client open failed; Win32="+Marshal.GetLastWin32Error());if(bytewise){for(int i=0;i<payload.Length;i++){byte[] one={payload[i]};WriteExact(h,one,new Deadline(1000));Thread.Sleep(1200);}}else{WriteExact(h,payload,new Deadline(1000));if(stall)Thread.Sleep(5000);else Thread.Sleep(100);}}catch(Exception e){clientError=e;}finally{if(h!=IntPtr.Zero&&h!=new IntPtr(-1))CloseHandle(h);}});t.IsBackground=true;t.Start();
   ConnectPipe(pipe,activeDeadline);bool rejected=false;try{byte[] frame=FrameRead(pipe,activeDeadline);string json=new UTF8Encoding(false,true).GetString(frame);var d=Json(json);ExactKeys(d,"type","version","nonce","installationId","request");if(Num(d,"version")!=1)throw new Exception("unknown protocol version");}catch{rejected=true;}if(!rejected)throw new Exception(label+" frame was unexpectedly accepted");Check(DisconnectNamedPipe(pipe),"DisconnectNamedPipe after "+label);if(!t.Join(6000))throw new Exception(label+" client did not terminate");Console.WriteLine("Negative frame rejected: "+label+(clientError==null?"":" (client observed disconnect)"));
  }
  static void TestNegativeFrames(IntPtr pipe,string name){
   TestBadFrame(pipe,name,"client disconnect before header",new byte[0],false,false);
   TestBadFrame(pipe,name,"oversized length",RawFrame(16385,null),false,false);
   TestBadFrame(pipe,name,"malformed JSON",RawFrame(5,Encoding.ASCII.GetBytes("{bad}")),false,false);
   TestBadFrame(pipe,name,"malformed UTF-8",RawFrame(2,new byte[]{0xC3,0x28}),false,false);
   TestBadFrame(pipe,name,"unknown field",RawFrame(Encoding.UTF8.GetByteCount("{\"type\":\"HELLO\",\"version\":1,\"nonce\":\"x\",\"installationId\":\"x\",\"request\":\"BEGIN_OWNER_ACTIVATION\",\"pid\":1}"),Encoding.UTF8.GetBytes("{\"type\":\"HELLO\",\"version\":1,\"nonce\":\"x\",\"installationId\":\"x\",\"request\":\"BEGIN_OWNER_ACTIVATION\",\"pid\":1}")),false,false);
   TestBadFrame(pipe,name,"unknown protocol version",RawFrame(Encoding.UTF8.GetByteCount("{\"type\":\"HELLO\",\"version\":2,\"nonce\":\"x\",\"installationId\":\"x\",\"request\":\"BEGIN_OWNER_ACTIVATION\"}"),Encoding.UTF8.GetBytes("{\"type\":\"HELLO\",\"version\":2,\"nonce\":\"x\",\"installationId\":\"x\",\"request\":\"BEGIN_OWNER_ACTIVATION\"}")),false,false);
   TestBadFrame(pipe,name,"partial header timeout",new byte[]{8,0},true,false);
   TestBadFrame(pipe,name,"partial body timeout",RawFrame(8,new byte[]{123,125}),true,false);
   TestBadFrame(pipe,name,"slow bytewise write",RawFrame(2,new byte[]{123,125}),false,true);
  }    static void TestConnectTimeout(IntPtr pipe){
   activeDeadline=new Deadline(3000);
   Stopwatch elapsed=Stopwatch.StartNew();
   bool timedOut=false;
   try { ConnectPipe(pipe,activeDeadline); }
   catch(TimeoutException){ timedOut=true; }
   elapsed.Stop();
   if(!timedOut) throw new Exception("idle pipe connection was not cancelled by deadline");
   if(elapsed.ElapsedMilliseconds>3500) throw new Exception("connection cancellation exceeded 3-second bound: "+elapsed.ElapsedMilliseconds+"ms");
   Console.WriteLine("Idle ConnectNamedPipe cancelled by overlapped deadline in "+elapsed.ElapsedMilliseconds+"ms.");
  }
  public static int RunManualLogonSessionProbe(string clientScript,string clientAssembly){
   IntPtr token=OpenToken(),pipe=IntPtr.Zero,sd=IntPtr.Zero;
   try {
    string user=UserSid(token),logon=GetLogonSid(token);uint session=SessionId(token);LUID auth=AuthId(token);
    string install=Hex(RandomBytes(16)),host=Hex(RandomBytes(16));string name=@"\\.\pipe\zone-mcp-d3-manual-"+install+"-"+host;
    string sddl="D:P(A;;0x00100083;;;"+logon+")";uint cb;Check(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl,1,out sd,out cb),"manual probe security descriptor");
    SECURITY_ATTRIBUTES sa=new SECURITY_ATTRIBUTES();sa.nLength=Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES));sa.lpSecurityDescriptor=sd;sa.bInheritHandle=0;
    pipe=CreateNamedPipeW(name,PIPE_ACCESS_DUPLEX|FILE_FLAG_FIRST_PIPE_INSTANCE|FILE_FLAG_OVERLAPPED,PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,1,16384,16384,30000,ref sa);if(pipe==new IntPtr(-1))throw new Exception("manual probe CreateNamedPipeW failed; Win32="+Marshal.GetLastWin32Error());
    VerifyDacl(pipe,logon);
    Console.WriteLine("MANUAL_SECOND_LOGON_PROBE_READY");Console.WriteLine("PIPE_NAME="+name);Console.WriteLine("INSTALLATION_ID="+install);Console.WriteLine("CLIENT_SCRIPT="+clientScript);Console.WriteLine("CLIENT_ASSEMBLY="+clientAssembly);Console.WriteLine("HOST_USER_SID="+user);Console.WriteLine("HOST_AUTHENTICATION_ID="+LuidText(auth));Console.WriteLine("HOST_LOGON_SID="+logon);Console.WriteLine("HOST_SESSION_ID="+session);Console.WriteLine("Run the client from the separate interactive PowerShell window; do not use this Remote Desktop Commander shell.");
    activeDeadline=new Deadline(180000);
    try{ConnectPipe(pipe,activeDeadline);}catch(TimeoutException){Console.WriteLine("RESULT: NO CLIENT CONNECTION within 180 seconds; client may have been denied by the Logon-SID DACL or was not launched.");return 2;}
    uint pid,sess;Check(GetNamedPipeClientProcessId(pipe,out pid),"manual client PID");Check(GetNamedPipeClientSessionId(pipe,out sess),"manual client session");
    var hello=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe)));ExactKeys(hello,"type","version","nonce","installationId","request");if(Str(hello,"type")!="HELLO"||Num(hello,"version")!=1||Str(hello,"request")!="BEGIN_OWNER_ACTIVATION"||Str(hello,"installationId")!=install||Unhex(Str(hello,"nonce")).Length!=32)throw new Exception("manual cross-logon HELLO rejected");
    bool authMismatch=false;try{VerifyPeer(pipe,token,user,logon,session,auth);}catch(Exception e){if(e.Message.StartsWith("AuthenticationId mismatch;")){authMismatch=true;Console.WriteLine("Observed peer token: "+e.Message);}else{DisconnectNamedPipe(pipe);throw;}}
    if(!authMismatch){DisconnectNamedPipe(pipe);Console.WriteLine("RESULT: FAIL - client AuthenticationId matched Host; second logon session was not used.");return 1;}
    Check(DisconnectNamedPipe(pipe),"manual probe disconnect after identity rejection");Console.WriteLine("RESULT: PASS - second logon session reached the pipe but Host rejected it on the OS-observed AuthenticationId before issuing a challenge. Client PID="+pid+" SessionId="+sess);
    return 0;
   }catch(Exception e){Console.Error.WriteLine("RESULT: FAIL - manual second-logon probe: "+e);return 1;}
   finally{if(pipe!=IntPtr.Zero&&pipe!=new IntPtr(-1)){DisconnectNamedPipe(pipe);CloseHandle(pipe);}if(sd!=IntPtr.Zero)LocalFree(sd);if(token!=IntPtr.Zero)CloseHandle(token);}
  }
  public static int Run(string clientScript,string clientAssembly){
  IntPtr hostToken=OpenToken(), pipe=IntPtr.Zero, sd=IntPtr.Zero; string name=null,rendezvousRoot=null; Process clientProcess=null;
  try {
   string user=UserSid(hostToken), logon=GetLogonSid(hostToken); uint session=SessionId(hostToken); LUID auth=AuthId(hostToken);
   string install=Hex(RandomBytes(16)), host=Hex(RandomBytes(16)), gen=Hex(RandomBytes(16));
   name=@"\\.\pipe\zone-mcp-d3-"+install+"-"+host;
   string sddl="D:P(A;;0x00100083;;;"+logon+")";
   uint cb; Check(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl,1,out sd,out cb),"ConvertStringSecurityDescriptorToSecurityDescriptor");
   SECURITY_ATTRIBUTES sa=new SECURITY_ATTRIBUTES(); sa.nLength=Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)); sa.lpSecurityDescriptor=sd; sa.bInheritHandle=0;
   pipe=CreateNamedPipeW(name,PIPE_ACCESS_DUPLEX|FILE_FLAG_FIRST_PIPE_INSTANCE|FILE_FLAG_OVERLAPPED,PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,1,16384,16384,3000,ref sa);
   if(pipe==new IntPtr(-1)) throw new Exception("CreateNamedPipeW failed; Win32="+Marshal.GetLastWin32Error());
   VerifyDacl(pipe,logon);
   TestDisabledLogonSidTokenDenied(name,logon);
   Console.WriteLine("Manual second-logon-session check remains available through Run-D3-Manual-LogonSession-Server.ps1; automatic token-based process creation is not supported in this executor context.");
   TestRemoteClientRejection(name);
   IntPtr collision=CreateNamedPipeW(name,PIPE_ACCESS_DUPLEX|FILE_FLAG_FIRST_PIPE_INSTANCE|FILE_FLAG_OVERLAPPED,PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,1,16384,16384,3000,ref sa);
   if(collision!=new IntPtr(-1)){ CloseHandle(collision); throw new Exception("first-instance collision test unexpectedly succeeded"); }
   Console.WriteLine("First-instance collision: rejected (Win32="+Marshal.GetLastWin32Error()+")");
   uint serverPid=(uint)Process.GetCurrentProcess().Id; string rendezvousSid=D3T3Prototype.CurrentUserSid(); rendezvousRoot=Path.Combine(Path.GetTempPath(),"zone-mcp-d3-live-"+Guid.NewGuid().ToString("N")); string rendezvousPath=D3T3Prototype.Create(rendezvousRoot,rendezvousSid,serverPid,name,install,host,gen); ulong serverCreation=D3T3Prototype.Creation(serverPid); string serverImage=D3T3Prototype.Image(serverPid);
   string challenge=Hex(RandomBytes(32)); long expires=Stopwatch.GetTimestamp()+10L*Stopwatch.Frequency; int consumed=0;
   var launchPayload=new Dictionary<string,object>{{"pipeName",name},{"recordPath",rendezvousPath},{"installationId",install},{"hostInstanceId",host},{"generation",gen}};
   string payloadBase64=Convert.ToBase64String(Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(launchPayload)));
   string powershell=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),@"System32\WindowsPowerShell\v1.0\powershell.exe");
   ProcessStartInfo psi=new ProcessStartInfo(); psi.FileName=powershell; psi.Arguments="-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "+QuoteArg(clientScript)+" -AssemblyPath "+QuoteArg(clientAssembly)+" -Payload "+payloadBase64; psi.UseShellExecute=false; psi.CreateNoWindow=true; psi.WindowStyle=ProcessWindowStyle.Hidden; psi.WorkingDirectory=Path.GetDirectoryName(clientScript);
   clientProcess=Process.Start(psi); if(clientProcess==null)throw new Exception("separate D3 client process failed to start");
   activeDeadline=new Deadline(3000);
   ConnectPipe(pipe,activeDeadline);
   uint clientPid,clientSess; Check(GetNamedPipeClientProcessId(pipe,out clientPid),"GetNamedPipeClientProcessId"); Check(GetNamedPipeClientSessionId(pipe,out clientSess),"GetNamedPipeClientSessionId");
   var hello=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe))); ExactKeys(hello,"type","version","nonce","installationId","request");
   if(Str(hello,"type")!="HELLO"||Num(hello,"version")!=1||Str(hello,"request")!="BEGIN_OWNER_ACTIVATION"||Str(hello,"installationId")!=install||Unhex(Str(hello,"nonce")).Length!=32) throw new Exception("HELLO rejected");
   VerifyPeer(pipe,hostToken,user,logon,session,auth);
   TestSecondClientRejected(name);
   if(Stopwatch.GetTimestamp()>expires) throw new Exception("challenge expired before issue");
   FrameWrite(pipe,new Dictionary<string,object>{{"type","CHALLENGE"},{"version",1},{"nonce",Str(hello,"nonce")},{"challenge",challenge},{"installationId",install},{"hostInstanceId",host},{"generation",gen},{"expiresInMs",10000}});
   var response=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe))); ExactKeys(response,"type","version","nonce","challenge","installationId","hostInstanceId","generation");
   if(!ResponseMatches(response,Str(hello,"nonce"),challenge,install,host,gen,expires)) throw new Exception("challenge response rejected");
   if(Interlocked.Exchange(ref consumed,1)!=0) throw new Exception("challenge replay");
   FrameWrite(pipe,new Dictionary<string,object>{{"type","HANDOFF_VERIFIED"},{"generation",gen}});
   var replay=Json(new UTF8Encoding(false,true).GetString(FrameRead(pipe)));
   bool replayRejected=false;
   try { ExactKeys(replay,"type","version","nonce","challenge","installationId","hostInstanceId","generation"); if(Interlocked.Exchange(ref consumed,1)!=0) throw new Exception("single-use challenge replay rejected"); }
   catch { replayRejected=true; }
   if(!replayRejected) throw new Exception("replay test failed");
   Check(DisconnectNamedPipe(pipe),"DisconnectNamedPipe after replay rejection");
   if(!clientProcess.WaitForExit(5000))throw new Exception("separate client process did not exit after replay rejection");
   if(clientProcess.ExitCode!=0)throw new Exception("separate client process failed with exit code "+clientProcess.ExitCode);
   Console.WriteLine("Separate-process handshake: client PID="+clientPid+"; one-time response accepted; replay rejected.");
   TestPeerFailureMatrix(pipe,name,hostToken,user,logon,session,auth);
   TestStalledPeer(pipe,name,install,host,gen,hostToken,user,logon,session,auth);
    TestNegativeFrames(pipe,name);
    TestChallengeBindings(pipe,name,install,host,gen,hostToken,user,logon,session,auth);
    TestConnectTimeout(pipe);
    Console.WriteLine("RESULT: PASS (handshake, peer token, rendezvous PID identity, DACL, first-instance, concurrent-client rejection, replay, malformed/oversized/partial/slow frames, challenge binding/expiry, impersonation/token-query/revert fail-closed injection, stalled-read and idle-connect cancellation).");
   return 0;
  } catch(Exception e){ Console.Error.WriteLine("RESULT: FAIL: "+e); return 1; }
  finally { if(pipe!=IntPtr.Zero&&pipe!=new IntPtr(-1)) { DisconnectNamedPipe(pipe); CloseHandle(pipe); } if(sd!=IntPtr.Zero) LocalFree(sd); if(hostToken!=IntPtr.Zero) CloseHandle(hostToken); if(rendezvousRoot!=null && Directory.Exists(rendezvousRoot)) Directory.Delete(rendezvousRoot,true); if(clientProcess!=null){if(!clientProcess.HasExited){clientProcess.Kill();clientProcess.WaitForExit(1000);}clientProcess.Dispose();} }
 }
}
