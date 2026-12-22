# Building and testing the door

Run commands from the repository root. The standard kit contains ready-to-use helpers for DOS and Windows. It has no runtime dependencies to install beyond Node.js 24 on the modern host.

## Check the bundle

```sh
npm test
```

The default suite uses temporary directories, generated keys, synthetic drops and a simulated connection. It verifies the example files against the generator and checks both native helpers against [SHA256SUMS](../native/SHA256SUMS). It skips the optional native execution tests unless you enable them.

To compare the files independently on Linux, use `sha256sum -c native/SHA256SUMS`. On Windows, compare the output of `Get-FileHash DCC.COM,DCCWIN.EXE -Algorithm SHA256` in PowerShell with the manifest. Checksums detect accidental changes. For independent verification, compare a fresh build from reviewed sources.

## Rebuild both native helpers

The reference build runs on Linux with GNU binutils 2.44 and Zig 0.14.1. Put `as`, `ld` and `zig` on PATH or set `ZIG` to the Zig executable. The assembler and linker need 32-bit x86 support.

```sh
npm run build:native
npm run verify:native
```

The build command creates a new `build/` directory and refuses to overwrite it. Verification builds in a temporary directory and compares the outputs byte for byte with the two files in the repository root. Different toolchains can produce different binaries. Neither command replaces the bundled files.

| File | Source | Purpose |
| --- | --- | --- |
| `DCC.COM` | [8086 assembly](../native/dcc.S) | Transfers bytes between a FOSSIL driver and a modern host watcher through a private node directory. |
| `DCCWIN.EXE` | [Win32 C](../native/dccwin.c) | Relays a connected DOOR32 socket over pipes to Node, preserving the board's copy of the socket. |

## Exercise native I/O

On Linux, install Python 3 and the Unicorn emulator in a temporary virtual environment. The test runs the bundled DOS program against a simulated FOSSIL driver and the door's real watcher.

```sh
python3 -m venv /tmp/dcc-door-tests
. /tmp/dcc-door-tests/bin/activate
python3 -m pip install unicorn==2.1.4
DCC_DOS_TEST=1 npm test
```

On Windows with Python 3 available as `python`, use PowerShell. This test passes a local TCP socket to the bundled Windows helper, exchanges bytes with a temporary Node script and checks that the board can still use its connection after the door exits.

```powershell
$env:DCC_WIN_TEST = '1'
npm test
```

These checks cover the transport contracts. Rehearse the [sysop setup](SETUP.md) with synthetic accounts on your actual board before enabling player access.
