/** Source of the small Windows child-process launcher. Keep the Job handle
 * private and create the shell suspended, so children cannot escape before
 * assignment. stdin carries bounded input frames and closing it signals stop;
 * the command never inherits the control pipe. */
export const runnerSource = String.raw`
using System;
using System.ComponentModel;
using System.Collections.Concurrent;
using System.IO;
using Microsoft.Win32.SafeHandles;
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
  [StructLayout(LayoutKind.Sequential)] struct StartupEx {
    public Startup startup;
    public IntPtr attributes;
  }
  [StructLayout(LayoutKind.Sequential)] struct Coord {
    public short x,y;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {
    public IntPtr process,thread;
    public uint pid,tid;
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
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool CreatePipe(out IntPtr read,out IntPtr write,IntPtr security,uint bytes);
  [DllImport("kernel32.dll")] static extern int CreatePseudoConsole(Coord size,IntPtr input,IntPtr output,uint flags,out IntPtr console);
  [DllImport("kernel32.dll")] static extern void ClosePseudoConsole(IntPtr console);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr bytes);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr bytes,IntPtr prior,IntPtr returned);
  [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr processAttr,IntPtr threadAttr,bool inherit,uint flags,IntPtr environment,string cwd,ref StartupEx startup,out ProcessInfo info);
  static volatile bool stopping;
  static void Check(bool value) { if(!value)throw new Win32Exception(Marshal.GetLastWin32Error()); }
  // An independent reader keeps parent disconnect/Stop observable even if the
  // pseudoconsole input blocks. At most 16 bounded frames can be queued.
  static void ReadControl(BlockingCollection<byte[]> queue) {
    try {
      Stream control=Console.OpenStandardInput();
      byte[] header=new byte[4];
      for(;;){
        if(!ReadExact(control,header))break;
        int length=BitConverter.ToInt32(header,0);
        if(length<=0||length>16384)break;
        byte[] payload=new byte[length];
        if(!ReadExact(control,payload)||!queue.TryAdd(payload))break;
      }
    }catch{}finally{stopping=true;queue.CompleteAdding();}
  }
  static bool ReadExact(Stream stream,byte[] bytes) {
    int offset=0;
    while(offset<bytes.Length){int count=stream.Read(bytes,offset,bytes.Length-offset);if(count==0)return false;offset+=count;}
    return true;
  }
  static FileStream OwnStream(ref IntPtr handle,FileAccess access) {
    FileStream stream=new FileStream(new SafeFileHandle(handle,true),access,4096,false);
    handle=IntPtr.Zero;
    return stream;
  }
  static void Close(ref IntPtr handle){if(handle!=IntPtr.Zero){CloseHandle(handle);handle=IntPtr.Zero;}}
  static int Main(string[] args) {
    IntPtr job=IntPtr.Zero, console=IntPtr.Zero, attributes=IntPtr.Zero, desktopPolicy=IntPtr.Zero;
    IntPtr readInput=IntPtr.Zero, writeInput=IntPtr.Zero, readOutput=IntPtr.Zero, writeOutput=IntPtr.Zero;
    FileStream output=null,input=null;
    Thread outputPump=null;
    BlockingCollection<byte[]> queue=new BlockingCollection<byte[]>(16);
    ProcessInfo p=new ProcessInfo();
    bool assigned=false, attributesReady=false;
    try {
      if(args.Length!=2&&(args.Length!=3||args[2]!="packaged"))throw new ArgumentException("Invalid launcher arguments.");
      bool packaged=args.Length==3;
      job=CreateJobObject(IntPtr.Zero,null);Check(job!=IntPtr.Zero);
      ExtendedLimits limits=new ExtendedLimits();
      limits.BasicLimitInformation.LimitFlags=0x2000; // KILL_ON_JOB_CLOSE; no breakaway
      Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits))));
      Check(CreatePipe(out readInput,out writeInput,IntPtr.Zero,0));
      Check(CreatePipe(out readOutput,out writeOutput,IntPtr.Zero,0));
      Coord size=new Coord();size.x=120;size.y=30;
      int hr=CreatePseudoConsole(size,readInput,writeOutput,0,out console);
      if(hr!=0)Marshal.ThrowExceptionForHR(hr);
      Close(ref readInput);Close(ref writeOutput);
      output=OwnStream(ref readOutput,FileAccess.Read);
      input=OwnStream(ref writeInput,FileAccess.Write);
      // Drain the pseudoconsole before launch and throughout ClosePseudoConsole.
      outputPump=new Thread(delegate(){try{Stream dest=Console.OpenStandardOutput();byte[] bytes=new byte[8192];int count;while((count=output.Read(bytes,0,bytes.Length))!=0){dest.Write(bytes,0,count);dest.Flush();}}catch{stopping=true;}});
      outputPump.IsBackground=true;outputPump.Start();
      IntPtr attrBytes=IntPtr.Zero;
      int attributeCount=packaged?2:1;
      InitializeProcThreadAttributeList(IntPtr.Zero,attributeCount,0,ref attrBytes);
      attributes=Marshal.AllocHGlobal(attrBytes);
      Check(InitializeProcThreadAttributeList(attributes,attributeCount,0,ref attrBytes));attributesReady=true;
      Check(UpdateProcThreadAttribute(attributes,0,new IntPtr(0x00020016),console,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero));
      // MSIX desktop apps otherwise launch descendants outside their desktop
      // runtime environment, which can lose Job membership through activation.
      // Keep the packaged process tree together; still assign the shell to the
      // private Job before resuming it. No weakening of the Job limits.
      if(packaged){
        desktopPolicy=Marshal.AllocHGlobal(4);
        Marshal.WriteInt32(desktopPolicy,0x02); // PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE
        Check(UpdateProcThreadAttribute(attributes,0,new IntPtr(0x00020012),desktopPolicy,new IntPtr(4),IntPtr.Zero,IntPtr.Zero));
      }
      StartupEx startup=new StartupEx();startup.startup.cb=Marshal.SizeOf(typeof(StartupEx));startup.attributes=attributes;
      // Explicit null standard handles let ConPTY install the console handles
      // rather than using redirected standard handles from this launcher.
      startup.startup.flags=0x100;
      string command="\""+args[0]+"\" "+Encoding.Unicode.GetString(Convert.FromBase64String(args[1]));
      // The child cannot execute a single instruction before Job assignment.
      // No handles, especially the parent control pipe or job, are inherited.
      Check(CreateProcess(args[0],new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,false,0x00080404,IntPtr.Zero,Environment.CurrentDirectory,ref startup,out p));
      Check(AssignProcessToJobObject(job,p.process));assigned=true;
      Thread watchdog=new Thread(delegate(){ReadControl(queue);});watchdog.IsBackground=true;watchdog.Start();
      Thread writer=new Thread(delegate(){try{foreach(byte[] bytes in queue.GetConsumingEnumerable()){input.Write(bytes,0,bytes.Length);input.Flush();}}catch{/* The process may have already exited. */}});
      writer.IsBackground=true;writer.Start();
      Console.Error.WriteLine("TIDECODE_TERMINAL_READY");Console.Error.Flush();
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
      Close(ref job);Close(ref p.thread);Close(ref p.process);
      if(attributesReady)DeleteProcThreadAttributeList(attributes);
      if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);
      if(desktopPolicy!=IntPtr.Zero)Marshal.FreeHGlobal(desktopPolicy);
      if(console!=IntPtr.Zero)ClosePseudoConsole(console);
      if(outputPump!=null)outputPump.Join(1000);
      // FileStream disposal can wait on a pending synchronous pipe operation.
      // The OS closes those two owned handles when the launcher exits, after
      // the Job and pseudoconsole have already been closed.
      Close(ref readInput);Close(ref writeInput);Close(ref readOutput);Close(ref writeOutput);
    }
  }
}
`
