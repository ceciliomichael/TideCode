/** Source of the small Windows child-process launcher. Keep the Job handle
 * private and create the shell suspended, so children cannot escape before
 * assignment. stdin is a host lifetime/stop signal, not command input. */
export const runnerSource = String.raw`
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

class Runner {
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
    public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
    public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
    public uint ActiveProcessLimit;
    public UIntPtr Affinity;
    public uint PriorityClass, SchedulingClass;
  }
  [StructLayout(LayoutKind.Sequential)] struct IoCounters {
    public ulong Reads,Writes,Other,ReadBytes,WriteBytes,OtherBytes;
  }
  [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {
    public BasicLimits BasicLimitInformation;
    public IoCounters IoInfo;
    public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
  }
  [StructLayout(LayoutKind.Sequential)] struct Accounting {
    public long TotalUserTime,TotalKernelTime,ThisPeriodTotalUserTime,ThisPeriodTotalKernelTime;
    public uint TotalPageFaultCount,TotalProcesses,ActiveProcesses,TotalTerminatedProcesses;
  }
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct Startup {
    public int cb;
    public string reserved,desktop,title;
    public uint x,y,xSize,ySize,xCount,yCount,fill,flags;
    public ushort show,reserved2;
    public IntPtr reservedPointer,stdin,stdout,stderr;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {
    public IntPtr process,thread;
    public uint pid,tid;
  }
  [StructLayout(LayoutKind.Sequential)] struct Security {
    public int size;
    public IntPtr descriptor;
    [MarshalAs(UnmanagedType.Bool)] public bool inherit;
  }
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attr,string name);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,ref ExtendedLimits info,uint length);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int kind,out Accounting info,uint length,IntPtr returned);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint exitCode);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint exitCode);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr GetStdHandle(int which);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateFile(string path,uint access,uint share,ref Security security,uint create,uint flags,IntPtr template);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr processAttr,IntPtr threadAttr,bool inherit,uint flags,IntPtr environment,string cwd,ref Startup startup,out ProcessInfo info);
  static volatile bool stopping;
  static void Check(bool value) { if(!value)throw new Win32Exception(Marshal.GetLastWin32Error()); }
  static int Main(string[] args) {
    IntPtr job=IntPtr.Zero, nul=IntPtr.Zero;
    ProcessInfo p=new ProcessInfo();
    bool assigned=false;
    try {
      if(args.Length!=2)throw new ArgumentException("Invalid launcher arguments.");
      job=CreateJobObject(IntPtr.Zero,null);Check(job!=IntPtr.Zero);
      ExtendedLimits limits=new ExtendedLimits();
      limits.BasicLimitInformation.LimitFlags=0x2000; // KILL_ON_JOB_CLOSE; no breakaway
      Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits))));
      Security sa=new Security();sa.size=Marshal.SizeOf(typeof(Security));sa.inherit=true;
      nul=CreateFile("NUL",0x80000000,3,ref sa,3,0,IntPtr.Zero);Check(nul!=new IntPtr(-1));
      Startup startup=new Startup();startup.cb=Marshal.SizeOf(typeof(Startup));
      startup.flags=0x100;startup.stdin=nul;startup.stdout=GetStdHandle(-11);startup.stderr=GetStdHandle(-12);
      Check(SetHandleInformation(startup.stdout,1,1));Check(SetHandleInformation(startup.stderr,1,1));
      // Command's standard input is NUL. Never inherit the watchdog pipe.
      Check(SetHandleInformation(GetStdHandle(-10),1,0));
      string command="\""+args[0]+"\" "+Encoding.Unicode.GetString(Convert.FromBase64String(args[1]));
      Check(CreateProcess(args[0],new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,0x08000004,IntPtr.Zero,Environment.CurrentDirectory,ref startup,out p));
      Check(AssignProcessToJobObject(job,p.process));assigned=true;
      Thread watchdog=new Thread(delegate(){try{Console.OpenStandardInput().ReadByte();}catch{}stopping=true;});
      watchdog.IsBackground=true;watchdog.Start();
      // Handshake precedes shell output; Node treats only this first line as metadata.
      Console.Error.WriteLine("TIDECODE_TERMINAL_READY");
      Console.Error.Flush();
      Check(ResumeThread(p.thread)!=0xffffffff);
      for(;;){
        if(stopping){Check(TerminateJobObject(job,130));return 130;}
        Accounting info;
        Check(QueryInformationJobObject(job,1,out info,(uint)Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero));
        if(info.ActiveProcesses==0)break;
        Thread.Sleep(25);
      }
      uint code;Check(WaitForSingleObject(p.process,1000)==0);Check(GetExitCodeProcess(p.process,out code));
      return unchecked((int)code);
    }catch(Exception e){
      Console.Error.WriteLine("TideCode terminal launcher: "+e.Message);return 250;
    }finally{
      if(!assigned&&p.process!=IntPtr.Zero)TerminateProcess(p.process,250);
      if(job!=IntPtr.Zero)CloseHandle(job);
      if(p.thread!=IntPtr.Zero)CloseHandle(p.thread);
      if(p.process!=IntPtr.Zero)CloseHandle(p.process);
      if(nul!=IntPtr.Zero&&nul!=new IntPtr(-1))CloseHandle(nul);
    }
  }
}
`
