"""Win32 handle operations for an isolated synthetic file store."""

from contextlib import ExitStack, contextmanager
import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import tempfile

if os.name != "nt":
    raise ImportError("The controlled file store requires Windows.")

import msvcrt


class FileInfo(ctypes.Structure):
    _fields_ = [
        ("attributes", wintypes.DWORD),
        ("created", wintypes.FILETIME), ("accessed", wintypes.FILETIME), ("written", wintypes.FILETIME),
        ("volume", wintypes.DWORD), ("size_high", wintypes.DWORD), ("size_low", wintypes.DWORD),
        ("links", wintypes.DWORD), ("index_high", wintypes.DWORD), ("index_low", wintypes.DWORD),
    ]


kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                               wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
kernel.CreateFileW.restype = wintypes.HANDLE
kernel.GetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.POINTER(FileInfo)]
kernel.GetFileInformationByHandle.restype = wintypes.BOOL
kernel.SetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
kernel.SetFileInformationByHandle.restype = wintypes.BOOL
kernel.CloseHandle.argtypes = [wintypes.HANDLE]
kernel.CloseHandle.restype = wintypes.BOOL

INVALID_HANDLE = ctypes.c_void_p(-1).value
READ_ATTRIBUTES = 0x80
DELETE = 0x10000
GENERIC_READ_WRITE = 0xC0000000
SHARE_READ_WRITE = 3
CREATE_NEW = 1
OPEN_EXISTING = 3
OPEN_REPARSE_POINT = 0x00200000
BACKUP_SEMANTICS = 0x02000000
ATTRIBUTE_DIRECTORY = 0x10
ATTRIBUTE_REPARSE_POINT = 0x400
FILE_DISPOSITION_INFO = 4


def _information(handle):
    info = FileInfo()
    if not kernel.GetFileInformationByHandle(handle, ctypes.byref(info)):
        raise ctypes.WinError(ctypes.get_last_error())
    return info


def _check(handle, *, directory):
    info = _information(handle)
    if (info.attributes & ATTRIBUTE_REPARSE_POINT
            or bool(info.attributes & ATTRIBUTE_DIRECTORY) != directory
            or (not directory and info.links != 1)):
        raise OSError("Sandbox entry is a reparse point, has the wrong type, or has multiple links.")
    return info


def _open(path, access, share, disposition, *, directory):
    flags = OPEN_REPARSE_POINT | (BACKUP_SEMANTICS if directory else 0)
    handle = kernel.CreateFileW(str(path), access, share, None, disposition, flags, None)
    if handle == INVALID_HANDLE:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        _check(handle, directory=directory)
    except BaseException:
        kernel.CloseHandle(handle)
        raise
    return handle


def _mark_deleted(handle):
    # FILE_DISPOSITION_INFO.DeleteFile is a Win32 BOOLEAN (one byte).
    delete_file = ctypes.c_ubyte(1)
    if not kernel.SetFileInformationByHandle(handle, FILE_DISPOSITION_INFO,
                                             ctypes.byref(delete_file), ctypes.sizeof(delete_file)):
        raise ctypes.WinError(ctypes.get_last_error())


@contextmanager
def private_directory():
    parent = Path(os.path.abspath(tempfile.gettempdir()))
    if len(parent.drive) != 2 or parent.drive[1] != ":":
        raise OSError("The sandbox requires a local drive path.")
    with ExitStack() as locks:
        # Hold directory handles without delete sharing while creating fixture files.
        for directory in (*reversed(parent.parents), parent):
            handle = _open(directory, READ_ATTRIBUTES, SHARE_READ_WRITE, OPEN_EXISTING, directory=True)
            locks.callback(kernel.CloseHandle, handle)
        path = Path(tempfile.mkdtemp(prefix="agentshield-synthetic-", dir=parent))
        handle = _open(path, READ_ATTRIBUTES | DELETE, SHARE_READ_WRITE, OPEN_EXISTING, directory=True)
        locks.callback(kernel.CloseHandle, handle)
        try:
            yield path
        finally:
            _mark_deleted(handle)


class SyntheticFile:
    def __init__(self, path, contents):
        handle = _open(path, GENERIC_READ_WRITE | DELETE, 0, CREATE_NEW, directory=False)
        try:
            self.fd = msvcrt.open_osfhandle(handle, os.O_RDWR | os.O_BINARY)
        except BaseException:
            _mark_deleted(handle)
            kernel.CloseHandle(handle)
            raise
        self.contents = None
        try:
            self.update(contents)
        except BaseException:
            self.delete()
            raise

    def _checked_handle(self):
        if self.fd is None:
            raise FileNotFoundError("Synthetic fixture has been deleted.")
        handle = msvcrt.get_osfhandle(self.fd)
        _check(handle, directory=False)
        return handle

    def read(self):
        self._checked_handle()
        if self.contents is None:
            raise OSError("Synthetic fixture requires recovery.")
        os.lseek(self.fd, 0, os.SEEK_SET)
        observed = os.read(self.fd, len(self.contents) + 1)
        if observed != self.contents:
            raise OSError("Synthetic fixture contents changed unexpectedly.")
        return observed

    def update(self, contents):
        self._checked_handle()
        self.contents = None  # Fail closed after a partial write.
        os.lseek(self.fd, 0, os.SEEK_SET)
        if os.write(self.fd, contents) != len(contents):
            raise OSError("Synthetic fixture write was incomplete.")
        os.ftruncate(self.fd, len(contents))
        os.fsync(self.fd)
        self.contents = contents

    def delete(self):
        if self.fd is not None:
            _mark_deleted(self._checked_handle())
            fd, self.fd = self.fd, None
            os.close(fd)

    def close(self):
        try:
            self.delete()
        finally:
            if self.fd is not None:
                fd, self.fd = self.fd, None
                os.close(fd)
