using System;
using System.Text;
using System.Runtime.InteropServices;

public static class RCommanderSupervisorNative
{
    const uint WAIT_OBJECT_0 = 0;
    const uint WAIT_ABANDONED = 0x80;
    const uint WAIT_TIMEOUT = 258;
    const uint CREATE_SUSPENDED = 0x4;
    const uint CREATE_NO_WINDOW = 0x08000000;
    const uint STARTF_USESTDHANDLES = 0x100;
    const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    const uint GENERIC_READ = 0x80000000;
    const uint GENERIC_WRITE = 0x40000000;
    const uint FILE_SHARE_READ = 1;
    const uint FILE_SHARE_WRITE = 2;
    const uint OPEN_EXISTING = 3;
    const uint FILE_ATTRIBUTE_NORMAL = 0x80;
    const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    const uint SYNCHRONIZE = 0x00100000;

    [StructLayout(LayoutKind.Sequential)]
    struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public int bInheritHandle; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO
    {
        public int cb;
        public IntPtr lpReserved, lpDesktop, lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public uint dwProcessId, dwThreadId; }
    [StructLayout(LayoutKind.Sequential)]
    struct FILETIME { public uint Low, High; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl, uint revision, out IntPtr descriptor, out uint size);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern uint GetSecurityInfo(IntPtr handle, int objectType, uint securityInfo, out IntPtr owner, out IntPtr group, out IntPtr dacl, out IntPtr sacl, out IntPtr descriptor);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool GetSecurityDescriptorControl(IntPtr descriptor, out ushort control, out uint revision);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool GetSecurityDescriptorOwner(IntPtr descriptor, out IntPtr owner, out bool defaulted);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool GetSecurityDescriptorDacl(IntPtr descriptor, out bool present, out IntPtr dacl, out bool defaulted);
    [StructLayout(LayoutKind.Sequential)]
    struct ACL_SIZE_INFORMATION { public uint AceCount, AclBytesInUse, AclBytesFree; }
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool GetAclInformation(IntPtr acl, out ACL_SIZE_INFORMATION info, uint length, int infoClass);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool GetAce(IntPtr acl, uint index, out IntPtr ace);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern uint GetLengthSid(IntPtr sid);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool ConvertSidToStringSidW(IntPtr sid, out IntPtr text);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateMutexW(ref SECURITY_ATTRIBUTES attributes, bool initialOwner, string name);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr OpenMutexW(uint access, bool inherit, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReleaseMutex(IntPtr mutex);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint creationFlags, IntPtr environment, string currentDirectory, ref STARTUPINFO startup, out PROCESS_INFORMATION processInfo);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateFileW(string name, uint access, uint share, ref SECURITY_ATTRIBUTES attributes, uint creation, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetProcessTimes(IntPtr process, out FILETIME creation, out FILETIME exit, out FILETIME kernel, out FILETIME user);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder image, ref uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateProcess(IntPtr process, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool MoveFileExW(string existingFile, string newFile, uint flags);
    [DllImport("kernel32.dll")]
    static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    static extern uint GetCurrentProcessId();
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")]
    static extern IntPtr LocalFree(IntPtr memory);

    public sealed class MutexResult
    {
        public IntPtr Handle { get; set; }
        public bool Acquired { get; set; }
        public bool Abandoned { get; set; }
        public uint WaitResult { get; set; }
    }
    public sealed class HostResult
    {
        public IntPtr ProcessHandle { get; set; }
        public uint ProcessId { get; set; }
        public ulong CreationFileTime { get; set; }
        public string ImagePath { get; set; }
    }
    public sealed class ProcessIdentity
    {
        public uint ProcessId { get; set; }
        public ulong CreationFileTime { get; set; }
        public string ImagePath { get; set; }
        public uint ImageQueryError { get; set; }
        public bool IsAlive { get; set; }
    }

    static void Check(bool ok, string operation)
    {
        if (!ok) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), operation);
    }
    static ulong ToUInt64(FILETIME value) { return ((ulong)value.High << 32) | value.Low; }

    public static MutexResult AcquireMutex(string name, string sddl, string expectedSid)
    {
        IntPtr descriptor = IntPtr.Zero;
        try
        {
            uint size;
            Check(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, out descriptor, out size), "ConvertStringSecurityDescriptorToSecurityDescriptorW");
            SECURITY_ATTRIBUTES sa = new SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), lpSecurityDescriptor = descriptor, bInheritHandle = 0 };
            IntPtr handle = CreateMutexW(ref sa, false, name);
            if (handle == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "CreateMutexW");
            VerifyMutexDacl(handle, expectedSid);
            uint wait = WaitForSingleObject(handle, 0);
            return new MutexResult { Handle = handle, Acquired = wait == WAIT_OBJECT_0 || wait == WAIT_ABANDONED, Abandoned = wait == WAIT_ABANDONED, WaitResult = wait };
        }
        finally { if (descriptor != IntPtr.Zero) LocalFree(descriptor); }
    }

    public static void VerifyMutexDacl(IntPtr handle, string expectedSid)
    {
        IntPtr owner, group, dacl, sacl, descriptor;
        uint status = GetSecurityInfo(handle, 6, 1 | 4, out owner, out group, out dacl, out sacl, out descriptor);
        if(status != 0) throw new System.ComponentModel.Win32Exception((int)status, "GetSecurityInfo(mutex)");
        try
        {
            ushort control; uint revision;
            Check(GetSecurityDescriptorControl(descriptor, out control, out revision), "GetSecurityDescriptorControl(mutex)");
            if((control & 0x1000) == 0) throw new InvalidOperationException("Mutex DACL is not protected.");
            IntPtr ownerSid; bool ownerDefaulted;
            Check(GetSecurityDescriptorOwner(descriptor, out ownerSid, out ownerDefaulted), "GetSecurityDescriptorOwner(mutex)");
            IntPtr ownerText;
            Check(ConvertSidToStringSidW(ownerSid, out ownerText), "ConvertSidToStringSidW(owner)");
            string actualOwner; try { actualOwner = Marshal.PtrToStringUni(ownerText); } finally { LocalFree(ownerText); }
            if(!String.Equals(actualOwner, expectedSid, StringComparison.Ordinal)) throw new InvalidOperationException("Mutex owner SID mismatch: " + actualOwner);
            bool present, daclDefaulted; IntPtr acl;
            Check(GetSecurityDescriptorDacl(descriptor, out present, out acl, out daclDefaulted), "GetSecurityDescriptorDacl(mutex)");
            if(!present || acl == IntPtr.Zero || daclDefaulted) throw new InvalidOperationException("Mutex DACL is absent or defaulted.");
            ACL_SIZE_INFORMATION info;
            Check(GetAclInformation(acl, out info, (uint)Marshal.SizeOf(typeof(ACL_SIZE_INFORMATION)), 2), "GetAclInformation(mutex)");
            if(info.AceCount != 3) throw new InvalidOperationException("Mutex DACL must contain exactly three ACEs.");
            System.Collections.Generic.HashSet<string> seen = new System.Collections.Generic.HashSet<string>(StringComparer.Ordinal);
            string[] allowed = new string[] { expectedSid, "S-1-5-18", "S-1-5-32-544" };
            for(uint i=0;i<info.AceCount;i++)
            {
                IntPtr ace; Check(GetAce(acl,i,out ace), "GetAce(mutex)");
                byte type=Marshal.ReadByte(ace,0), flags=Marshal.ReadByte(ace,1); int mask=Marshal.ReadInt32(ace,4);
                if(type != 0 || flags != 0 || mask != 0x001F0001) throw new InvalidOperationException("Unexpected mutex ACE type/flags/access mask.");
                IntPtr sid=IntPtr.Add(ace,8), sidText;
                Check(ConvertSidToStringSidW(sid,out sidText), "ConvertSidToStringSidW(ACE)");
                string value; try { value=Marshal.PtrToStringUni(sidText); } finally { LocalFree(sidText); }
                if(Array.IndexOf(allowed,value)<0 || !seen.Add(value)) throw new InvalidOperationException("Unexpected or duplicate mutex DACL principal: "+value);
            }
            if(seen.Count != 3) throw new InvalidOperationException("Mutex DACL principal set mismatch.");
        }
        finally { if(descriptor != IntPtr.Zero) LocalFree(descriptor); }
    }

    public static IntPtr OpenMutexHandle(string name)
    {
        IntPtr handle = OpenMutexW(0x001F0001, false, name);
        if (handle == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "OpenMutexW");
        return handle;
    }
    public static uint WaitMutex(IntPtr handle, uint milliseconds) { return WaitForSingleObject(handle, milliseconds); }
    public static void ReleaseMutexHandle(IntPtr handle) { Check(ReleaseMutex(handle), "ReleaseMutex"); }
    public static void Close(IntPtr handle) { if (handle != IntPtr.Zero && handle != new IntPtr(-1)) CloseHandle(handle); }
    public static void AtomicReplaceFile(string source, string destination) { Check(MoveFileExW(source, destination, 0x1 | 0x8), "MoveFileExW(REPLACE_EXISTING|WRITE_THROUGH)"); }

    public static IntPtr CreateKillOnCloseJob()
    {
        IntPtr job = CreateJobObjectW(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "CreateJobObjectW");
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        try
        {
            Check(SetInformationJobObject(job, 9, ref info, (uint)Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION))), "SetInformationJobObject(KILL_ON_JOB_CLOSE)");
            return job;
        }
        catch { CloseHandle(job); throw; }
    }

    public static HostResult StartHost(string nodeExe, string hostScript, IntPtr job)
    {
        IntPtr nulIn = IntPtr.Zero, nulOut = IntPtr.Zero;
        PROCESS_INFORMATION pi = new PROCESS_INFORMATION();
        try
        {
            SECURITY_ATTRIBUTES inherit = new SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), lpSecurityDescriptor = IntPtr.Zero, bInheritHandle = 1 };
            nulIn = CreateFileW("NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, ref inherit, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, IntPtr.Zero);
            if (nulIn == new IntPtr(-1)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "Open NUL stdin");
            nulOut = CreateFileW("NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, ref inherit, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, IntPtr.Zero);
            if (nulOut == new IntPtr(-1)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "Open NUL stdout");
            STARTUPINFO si = new STARTUPINFO();
            si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
            si.dwFlags = (int)STARTF_USESTDHANDLES;
            si.hStdInput = nulIn; si.hStdOutput = nulOut; si.hStdError = nulOut;
            string args = Quote(nodeExe) + " " + Quote(hostScript);
            Check(CreateProcessW(nodeExe, new StringBuilder(args), IntPtr.Zero, IntPtr.Zero, true, CREATE_SUSPENDED | CREATE_NO_WINDOW, IntPtr.Zero, System.IO.Path.GetDirectoryName(hostScript), ref si, out pi), "CreateProcessW(CREATE_SUSPENDED)");
            Check(AssignProcessToJobObject(job, pi.hProcess), "AssignProcessToJobObject");
            uint resumed = ResumeThread(pi.hThread);
            if (resumed == 0xFFFFFFFF) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "ResumeThread");
            ProcessIdentity identity = GetProcessIdentity(pi.hProcess, pi.dwProcessId);
            CloseHandle(pi.hThread); pi.hThread = IntPtr.Zero;
            HostResult result = new HostResult { ProcessHandle = pi.hProcess, ProcessId = pi.dwProcessId, CreationFileTime = identity.CreationFileTime, ImagePath = identity.ImagePath };
            pi.hProcess = IntPtr.Zero;
            return result;
        }
        catch
        {
            if (pi.hProcess != IntPtr.Zero) { TerminateProcess(pi.hProcess, 0xD3); CloseHandle(pi.hProcess); }
            if (pi.hThread != IntPtr.Zero) CloseHandle(pi.hThread);
            throw;
        }
        finally { if (nulIn != IntPtr.Zero && nulIn != new IntPtr(-1)) CloseHandle(nulIn); if (nulOut != IntPtr.Zero && nulOut != new IntPtr(-1)) CloseHandle(nulOut); }
    }

    static string Quote(string value) { return "\"" + value.Replace("\"", "\\\"") + "\""; }

    static ProcessIdentity GetProcessIdentity(IntPtr handle, uint pid)
    {
        FILETIME creation, exit, kernel, user;
        Check(GetProcessTimes(handle, out creation, out exit, out kernel, out user), "GetProcessTimes");
        uint wait = WaitForSingleObject(handle, 0);
        if(wait == WAIT_OBJECT_0) return new ProcessIdentity { ProcessId = pid, CreationFileTime = ToUInt64(creation), ImagePath = null, ImageQueryError = 0, IsAlive = false };
        if(wait != WAIT_TIMEOUT) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "WaitForSingleObject(process identity)");
        StringBuilder image = new StringBuilder(32768); uint length = (uint)image.Capacity;
        bool imageOk = QueryFullProcessImageNameW(handle, 0, image, ref length);
        uint imageError = imageOk ? 0u : (uint)Marshal.GetLastWin32Error();
        return new ProcessIdentity { ProcessId = pid, CreationFileTime = ToUInt64(creation), ImagePath = imageOk ? image.ToString() : null, ImageQueryError = imageError, IsAlive = true };
    }
    public static ProcessIdentity CurrentProcessIdentity()
    {
        return GetProcessIdentity(GetCurrentProcess(), GetCurrentProcessId());
    }
    public static ProcessIdentity GetProcessIdentity(uint pid)
    {
        IntPtr process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, false, pid);
        if (process == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "OpenProcess for identity");
        try { return GetProcessIdentity(process, pid); }
        finally { CloseHandle(process); }
    }
    public static bool IsSignaled(IntPtr processHandle) { return WaitForSingleObject(processHandle, 0) == WAIT_OBJECT_0; }
    public static uint WaitProcess(IntPtr processHandle, uint milliseconds) { return WaitForSingleObject(processHandle, milliseconds); }
    public static uint ExitCode(IntPtr processHandle) { uint code; Check(GetExitCodeProcess(processHandle, out code), "GetExitCodeProcess"); return code; }
}