"""Execute the assembled 8086 door in Unicorn against the real Node watcher.
Only these synthetic DOS calls, three scratch files and a fake FOSSIL exist.
"""
import os
import sys
import time
from pathlib import Path
from unicorn import Uc, UC_ARCH_X86, UC_MODE_16, UC_HOOK_INTR
from unicorn.x86_const import (UC_X86_REG_AH as AH, UC_X86_REG_AX as AX,
    UC_X86_REG_BX as BX, UC_X86_REG_CX as CX, UC_X86_REG_DX as DX,
    UC_X86_REG_DI as DI, UC_X86_REG_EFLAGS as FLAGS, UC_X86_REG_SP as SP)

image, node = sys.argv[1:]
cpu = Uc(UC_ARCH_X86, UC_MODE_16)
cpu.mem_map(0, 65536)
cpu.mem_write(0x100, Path(image).read_bytes())
cpu.mem_write(0x80, b'\x02 1\r')
get, put = cpu.reg_read, cpu.reg_write
put(SP, 65534)
files = {}
display = bytearray()
sent = False
began = time.monotonic()
result = None
writes = 0

def path(addr):
    name = bytes(cpu.mem_read(addr, 9)).split(b'\0')[0].decode('ascii')
    assert name in ('DCC.TMP', 'DCC.REQ', 'DCC.RSP')
    return Path(node) / name

def interrupt(_, num, data):
    global result, writes, sent
    elapsed = time.monotonic() - began
    assert elapsed < 14
    fn = get(AH)
    if num == 0x14:
        assert get(DX) == 0
        if fn == 4:
            put(AX, 0x1954)
        elif fn == 3:
            put(AX, 0x6080)
        elif fn == 0x18:
            if not sent and display == b'READY':
                cpu.mem_write(get(DI), b'\xdb')
                put(AX, 1)
                sent = True
            else:
                put(AX, 0)
        elif fn == 0x19:
            writes += 1
            # Simulate a blocked write followed by short writes.
            n = 0 if writes == 1 else min(get(CX), 2)
            if n:
                display.extend(cpu.mem_read(get(DI), n))
            put(AX, n)
        else:
            raise AssertionError('unexpected FOSSIL request')
    elif num == 0x1a:
        put(DX, int(elapsed * 18.2) % 65536)
    elif num in (0x28, 0x2f):
        time.sleep(0.001)
    elif num == 0x21:
        put(FLAGS, get(FLAGS) & ~1)
        try:
            if fn == 0x2c:
                put(CX, 0x1221)
                put(DX, 0x1344)
            elif fn == 0x41:
                path(get(DX)).unlink()
            elif fn == 0x56:
                os.rename(path(get(DX)), path(get(DI)))
            elif fn in (0x5b, 0x3d):
                files[7] = open(path(get(DX)), 'xb' if fn == 0x5b else 'rb')
                put(AX, 7)
            elif fn == 0x40:
                put(AX, files[get(BX)].write(cpu.mem_read(get(DX), get(CX))))
            elif fn == 0x3e:
                files.pop(get(BX)).close()
            elif fn == 0x3f:
                b = files[get(BX)].read(get(CX))
                cpu.mem_write(get(DX), b)
                put(AX, len(b))
            elif fn == 0x4c:
                result = get(AX) & 255
                cpu.emu_stop()
            else:
                raise AssertionError('unexpected DOS request')
        except OSError:
            put(FLAGS, get(FLAGS) | 1)
            put(AX, 2)
    else:
        raise AssertionError('unexpected interrupt')

cpu.hook_add(UC_HOOK_INTR, interrupt)
cpu.emu_start(0x100, 0xffff, count=3000000)
assert result == 0 and sent
assert display == b'READYACK'
assert not files
