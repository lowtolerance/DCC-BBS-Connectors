# Choosing a legacy door

Run `node dcc.mjs profiles` to list the launch presets. A packaged install uses
`dcc` in place of `node dcc.mjs`. Use one private node directory per simultaneous
caller. The board must write a fresh drop file on each launch. Disable password
export and never send a real drop file to another operator.

| Board | Preferred input | Notes |
|---|---|---|
| Wildcat! or a compatible writer | CALLINFO.BBS | Numeric account on line 8, COLOR or G on line 6, rows on line 23, REMOTE or LOCAL on line 28, port on line 29. Extended writers can specify the node on line 35. |
| SpitFire | SFDOORS.DAT | Numeric user ID on line 1, serial port on line 6, time in minutes on line 7, TRUE or T on line 10, node on line 24. |
| PCBoard | DOOR.SYS | Select the compatible text export. The binary PCBOARD.SYS layout is unsupported. |
| WWIV | CHAIN.TXT | Remaining seconds may have a decimal fraction. The connector rounds down. WWIV's DOOR32.SYS variant identifies itself on line 4 and reports seconds on line 9. |
| RemoteAccess or RBBS | DORINFOx.DEF | Write a fresh DCC.ID sidecar with the permanent numeric account. Select ANSI in the BBS. QuickBBS-style writers use 1, RBBS-style writers use 2. |
| ENiGMA½ | BBSDEV.DRP | Choose stdio, ANSI and matching terminal encoding. UTF-8 is the preset. The drop file itself is always UTF-8. |
| Synchronet | DOOR32.SYS or BBSDEV.DRP | Choose native stdio and set matching terminal encoding. In BBSDEV mode the user key includes the first-login time, protecting callers from recycled user numbers. |

Use account identifiers that remain stable across calls and are never
reassigned. A recycled account number could inherit another crawler.
BBSDEV keys are opaque and case-sensitive. Switching an existing Synchronet
node from numeric IDs to its compound BBSDEV key creates a distinct identity.
Keep the same key format across all launchers for a board.
CALLINFO and SFDOORS do not have a dedicated alias field, so they always
produce private, generated handles. If the writer has no reliable account
number, select a different format or a trusted board adapter.

For a DOS node, set the COM number to the active FOSSIL port in the wizard.
The board runs PLAY.BAT in the node directory. Run the watcher on the modern
host. Both sides need the same per-node directory. Use 80×24 or 80×25 CP437.
On a modern board that supplies binary standard I/O, pass `stdio` to `setup`
to override the preset. See [setup](docs/SETUP.md) for enrollment and access
control.

## Offline checks

The examples use synthetic callers. These commands make no network requests.

```sh
node dcc.mjs inspect examples/wildcat/CALLINFO.BBS 1
node dcc.mjs inspect examples/spitfire/SFDOORS.DAT 1
node --test test/door.test.mjs test/fixtures.test.mjs legacy.test.mjs
```

On Linux with Python 3 and Unicorn installed, include the real bundled 8086
helper and a simulated DOS/FOSSIL driver.

```sh
DCC_DOS_TEST=1 node --test test/native.test.mjs legacy.test.mjs
```

## Cross-project checks

Use trusted development checkouts of the matching DCC 1.6 branch and the BBS
software. Run the tests from the connector directory with Node 24 and OpenSSL
on PATH. DCC needs its TAF dependency installed. The tests use temporary
settings, a disposable TLS service on loopback and a synthetic caller.

```sh
node legacy-network.mjs ../Dungeon-Caller-Crawl
node legacy-enigma.mjs ../enigma-bbs ../Dungeon-Caller-Crawl
```

The first command enters the dungeon and logs off through CHAIN.TXT, then
checks the same saved crawler through five other drop formats. To check
WWIV output, pass a directory of **synthetic only** lowercase chain.txt,
callinfo.bbs, door.sys and door32.sys files from the same local-mode WWIV
session, followed by the node number. For example, run
`node legacy-network.mjs ../Dungeon-Caller-Crawl ../lab-wwiv 2`.
DOOR32 must have mode 0 to exercise stdio.

The second command uses the ENiGMA½ checkout's test setup, drop writer and
PTY door launcher. Install its dependencies including a working node-pty.
The test generates four drop files and uses BBSDEV.DRP to launch the CLI,
enter the dungeon, log off, and check that the BBS regained the terminal.
It exercises these components with a synthetic caller, without running an
installed BBS login service. A preset or simulated serial session alone
does not qualify original hardware or a particular BBS release.

### Reference implementations

- [WWIV drop writers](https://github.com/wwivbbs/wwiv/blob/f67fc1f1fc05bc0cda914f9a1dfe500c97b0510b/bbs/dropfile.cpp)
- [Synchronet drop writers](https://github.com/SynchronetBBS/sbbs/blob/3382ee0709ec9a19babffcf5ca3b075f0a9bee9d/src/sbbs3/xtrn_sec.cpp)
- [BBSDEV 1.0 identity fields](https://github.com/RealDeuce/bbsdev.drp/blob/51dc3ae5335942b8a3f9bacc8fa91e85d9c28725/README.md#identity-fields)
- [OpenDoors CALLINFO and SFDOORS readers](https://github.com/RealDeuce/OpenDoors/blob/f4efa11ab017b536f2afcdc23d282baf27e1d173/src/ODInEx1.c)
- [ENiGMA½ drop writer](https://github.com/NuSkooler/enigma-bbs/blob/0d3850abd1a36b0716828a9f949a409e31a64dcb/core/dropfile.js) and [PTY door handler](https://github.com/NuSkooler/enigma-bbs/blob/0d3850abd1a36b0716828a9f949a409e31a64dcb/core/door.js)
