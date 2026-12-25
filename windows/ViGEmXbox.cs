using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace MyGamePadViGEm
{
    internal static class Native
    {
        public static Guid GUID_DEVINTERFACE_BUSENUM_VIGEM =
            new Guid("96E42B22-F5E9-42F8-B043-ED0F932F014F");

        public const uint DIGCF_PRESENT = 0x02;
        public const uint DIGCF_DEVICEINTERFACE = 0x10;
        public const uint GENERIC_READ = 0x80000000;
        public const uint GENERIC_WRITE = 0x40000000;
        public const uint FILE_SHARE_READ = 0x01;
        public const uint FILE_SHARE_WRITE = 0x02;
        public const uint OPEN_EXISTING = 3;
        public const uint FILE_ATTRIBUTE_NORMAL = 0x80;
        public const uint FILE_FLAG_OVERLAPPED = 0x40000000;

        // CTL_CODE(FILE_DEVICE_BUS_EXTENDER=0x2A, func, METHOD_BUFFERED=0, FILE_WRITE_DATA=2)
        public const uint IOCTL_VIGEM_PLUGIN_TARGET     = 0x002AA004;
        public const uint IOCTL_VIGEM_UNPLUG_TARGET     = 0x002AA008;
        public const uint IOCTL_VIGEM_CHECK_VERSION     = 0x002AA00C;
        public const uint IOCTL_VIGEM_WAIT_DEVICE_READY = 0x002AA010;
        public const uint IOCTL_XUSB_SUBMIT_REPORT      = 0x002AA808;
        public const uint VIGEM_COMMON_VERSION          = 0x0001;

        [StructLayout(LayoutKind.Sequential)]
        public struct SP_DEVICE_INTERFACE_DATA
        {
            public uint cbSize;
            public Guid InterfaceClassGuid;
            public uint Flags;
            public IntPtr Reserved;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct VIGEM_CHECK_VERSION
        {
            public uint Size;
            public uint Version;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct VIGEM_PLUGIN_TARGET
        {
            public uint Size;
            public uint SerialNo;
            public uint TargetType; // 0 = Xbox360Wired
            public ushort VendorId;
            public ushort ProductId;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct VIGEM_UNPLUG_TARGET
        {
            public uint Size;
            public uint SerialNo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct VIGEM_WAIT_DEVICE_READY
        {
            public uint Size;
            public uint SerialNo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct XUSB_REPORT
        {
            public ushort wButtons;
            public byte bLeftTrigger;
            public byte bRightTrigger;
            public short sThumbLX;
            public short sThumbLY;
            public short sThumbRX;
            public short sThumbRY;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct XUSB_SUBMIT_REPORT
        {
            public uint Size;
            public uint SerialNo;
            public XUSB_REPORT Report;
        }

        [DllImport("setupapi.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern IntPtr SetupDiGetClassDevs(
            ref Guid ClassGuid, IntPtr Enumerator, IntPtr hwndParent, uint Flags);

        [DllImport("setupapi.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern bool SetupDiEnumDeviceInterfaces(
            IntPtr DeviceInfoSet, IntPtr DeviceInfoData, ref Guid InterfaceClassGuid,
            uint MemberIndex, ref SP_DEVICE_INTERFACE_DATA DeviceInterfaceData);

        [DllImport("setupapi.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern bool SetupDiGetDeviceInterfaceDetail(
            IntPtr DeviceInfoSet, ref SP_DEVICE_INTERFACE_DATA DeviceInterfaceData,
            IntPtr DeviceInterfaceDetailData, uint DeviceInterfaceDetailDataSize,
            out uint RequiredSize, IntPtr DeviceInfoData);

        [DllImport("setupapi.dll", SetLastError = true)]
        public static extern bool SetupDiDestroyDeviceInfoList(IntPtr DeviceInfoSet);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern SafeFileHandle CreateFile(
            string lpFileName, uint dwDesiredAccess, uint dwShareMode,
            IntPtr lpSecurityAttributes, uint dwCreationDisposition,
            uint dwFlagsAndAttributes, IntPtr hTemplateFile);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool DeviceIoControl(
            SafeFileHandle hDevice, uint dwIoControlCode,
            IntPtr lpInBuffer, uint nInBufferSize,
            IntPtr lpOutBuffer, uint nOutBufferSize,
            out uint lpBytesReturned, IntPtr lpOverlapped);
    }

    internal static class Program
    {
        private static SafeFileHandle OpenViGEmBus(out string foundPath, out string error)
        {
            foundPath = null;
            error = null;
            Guid guid = Native.GUID_DEVINTERFACE_BUSENUM_VIGEM;
            IntPtr infoSet = Native.SetupDiGetClassDevs(
                ref guid, IntPtr.Zero, IntPtr.Zero,
                Native.DIGCF_PRESENT | Native.DIGCF_DEVICEINTERFACE);

            if (infoSet == IntPtr.Zero || infoSet == new IntPtr(-1))
            {
                error = "SetupDiGetClassDevs failed: " + Marshal.GetLastWin32Error();
                return null;
            }

            try
            {
                var iface = new Native.SP_DEVICE_INTERFACE_DATA();
                iface.cbSize = (uint)Marshal.SizeOf(iface);

                for (uint i = 0; Native.SetupDiEnumDeviceInterfaces(infoSet, IntPtr.Zero, ref guid, i, ref iface); i++)
                {
                    uint requiredSize;
                    Native.SetupDiGetDeviceInterfaceDetail(infoSet, ref iface, IntPtr.Zero, 0, out requiredSize, IntPtr.Zero);
                    if (requiredSize == 0) continue;

                    IntPtr detailBuf = Marshal.AllocHGlobal((int)requiredSize);
                    try
                    {
                        Marshal.WriteInt32(detailBuf, IntPtr.Size == 8 ? 8 : 6);
                        if (!Native.SetupDiGetDeviceInterfaceDetail(infoSet, ref iface, detailBuf, requiredSize, out requiredSize, IntPtr.Zero))
                            continue;

                        string path = Marshal.PtrToStringAuto(IntPtr.Add(detailBuf, 4));
                        SafeFileHandle h = Native.CreateFile(
                            path,
                            Native.GENERIC_READ | Native.GENERIC_WRITE,
                            Native.FILE_SHARE_READ | Native.FILE_SHARE_WRITE,
                            IntPtr.Zero,
                            Native.OPEN_EXISTING,
                            Native.FILE_ATTRIBUTE_NORMAL,
                            IntPtr.Zero);

                        if (h.IsInvalid)
                        {
                            error = "CreateFile failed (" + path + "): " + Marshal.GetLastWin32Error();
                            continue;
                        }

                        var ver = new Native.VIGEM_CHECK_VERSION
                        {
                            Size = (uint)Marshal.SizeOf(typeof(Native.VIGEM_CHECK_VERSION)),
                            Version = Native.VIGEM_COMMON_VERSION
                        };
                        uint bytesRet;
                        if (SendIoctl(h, Native.IOCTL_VIGEM_CHECK_VERSION, ver, out bytesRet))
                        {
                            foundPath = path;
                            return h;
                        }
                        error = "IOCTL_VIGEM_CHECK_VERSION failed: " + Marshal.GetLastWin32Error();
                        h.Dispose();
                    }
                    finally
                    {
                        Marshal.FreeHGlobal(detailBuf);
                    }
                }
            }
            finally
            {
                Native.SetupDiDestroyDeviceInfoList(infoSet);
            }

            if (error == null) error = "ViGEmBus device interface not found.";
            return null;
        }

        private static bool SendIoctl<T>(SafeFileHandle h, uint code, T payload, out uint bytesRet) where T : struct
        {
            int size = Marshal.SizeOf(typeof(T));
            IntPtr ptr = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(payload, ptr, false);
                return Native.DeviceIoControl(h, code, ptr, (uint)size, ptr, (uint)size, out bytesRet, IntPtr.Zero);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        private static bool PlugXbox(SafeFileHandle h, uint serial, out string err)
        {
            err = null;
            var plug = new Native.VIGEM_PLUGIN_TARGET
            {
                Size = (uint)Marshal.SizeOf(typeof(Native.VIGEM_PLUGIN_TARGET)),
                SerialNo = serial,
                TargetType = 0 // Xbox360Wired
            };
            uint bytes;
            if (!SendIoctl(h, Native.IOCTL_VIGEM_PLUGIN_TARGET, plug, out bytes))
            {
                err = "PLUGIN failed: " + Marshal.GetLastWin32Error();
                return false;
            }
            var wait = new Native.VIGEM_WAIT_DEVICE_READY
            {
                Size = (uint)Marshal.SizeOf(typeof(Native.VIGEM_WAIT_DEVICE_READY)),
                SerialNo = serial
            };
            // Best-effort wait; some drivers return quickly or report ready
            SendIoctl(h, Native.IOCTL_VIGEM_WAIT_DEVICE_READY, wait, out bytes);
            return true;
        }

        private static bool UnplugXbox(SafeFileHandle h, uint serial)
        {
            var unplug = new Native.VIGEM_UNPLUG_TARGET
            {
                Size = (uint)Marshal.SizeOf(typeof(Native.VIGEM_UNPLUG_TARGET)),
                SerialNo = serial
            };
            uint bytes;
            return SendIoctl(h, Native.IOCTL_VIGEM_UNPLUG_TARGET, unplug, out bytes);
        }

        private static void Main()
        {
            string path, err;
            using (var bus = OpenViGEmBus(out path, out err))
            {
                if (bus == null)
                {
                    Console.WriteLine("ERR " + err);
                    return;
                }
                Console.WriteLine("READY " + path);
                Console.Out.Flush();

                var plugged = new HashSet<uint>();
                string line;
                while ((line = Console.ReadLine()) != null)
                {
                    string[] p = line.Trim().Split(' ');
                    if (p.Length == 0 || string.IsNullOrEmpty(p[0])) continue;

                    if (p[0] == "PLUG" && p.Length >= 2)
                    {
                        uint serial = uint.Parse(p[1]);
                        if (plugged.Contains(serial))
                        {
                            Console.WriteLine("PLUGGED " + serial);
                        }
                        else if (PlugXbox(bus, serial, out err))
                        {
                            plugged.Add(serial);
                            Console.WriteLine("PLUGGED " + serial);
                        }
                        else
                        {
                            Console.WriteLine("ERR " + err);
                        }
                        Console.Out.Flush();
                    }
                    else if (p[0] == "UNPLUG" && p.Length >= 2)
                    {
                        uint serial = uint.Parse(p[1]);
                        if (plugged.Remove(serial)) UnplugXbox(bus, serial);
                        Console.WriteLine("UNPLUGGED " + serial);
                        Console.Out.Flush();
                    }
                    else if (p[0] == "X" && p.Length == 9)
                    {
                        uint serial = uint.Parse(p[1]);
                        if (!plugged.Contains(serial))
                        {
                            string pe;
                            if (!PlugXbox(bus, serial, out pe)) continue;
                            plugged.Add(serial);
                        }
                        var rep = new Native.XUSB_SUBMIT_REPORT
                        {
                            Size = (uint)Marshal.SizeOf(typeof(Native.XUSB_SUBMIT_REPORT)),
                            SerialNo = serial,
                            Report = new Native.XUSB_REPORT
                            {
                                wButtons = ushort.Parse(p[2]),
                                bLeftTrigger = byte.Parse(p[3]),
                                bRightTrigger = byte.Parse(p[4]),
                                sThumbLX = short.Parse(p[5]),
                                sThumbLY = short.Parse(p[6]),
                                sThumbRX = short.Parse(p[7]),
                                sThumbRY = short.Parse(p[8])
                            }
                        };
                        uint bytes;
                        SendIoctl(bus, Native.IOCTL_XUSB_SUBMIT_REPORT, rep, out bytes);
                    }
                    else if (p[0] == "Q")
                    {
                        break;
                    }
                }

                foreach (uint s in plugged) UnplugXbox(bus, s);
            }
        }
    }
}
