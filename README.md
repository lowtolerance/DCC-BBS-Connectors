# DCC BBS Connectors

**1.6 RC4** · [Setup and remote doors](GATEWAYS.md) · [Standalone builds](PACKAGING.md) · [Legacy formats](legacy.md) · [JavaScript SDK](SDK.md) · [Web SDK and delayed event feed](web/README.md)

Bring **Dungeon Caller Crawl** to your BBS door menu. Callers on different boards can enter the same dungeon, form a party, watch a run or vote on the Night Shift broadcast. The BBS handles login and time limits. The door translates keys and ANSI screens. A separate DCC host runs the shared world.

[**Download the RC4 kit**](https://github.com/lowtolerance/DCC-BBS-Connectors/archive/refs/heads/qualification/rc4-1.6.zip) · [Sysop setup guide](docs/SETUP.md) · [Native sources and checksums](native/)

## Try it offline

Unpack the entire ZIP on a modern Windows or Linux machine with **Node.js 24**. From the folder containing `dcc.mjs`, run these commands in a terminal.

```sh
node dcc.mjs profiles
node dcc.mjs inspect examples/renegade/DOOR.SYS 1
node dcc.mjs inspect examples/mystic/DOOR32.SYS 1
```

Each inspection should report `OK   80x25`. These checks use synthetic records, print no caller details and make no network requests. The kit bundles the [TAF terminal modules](vendor/taf/README.md) and both native helpers. You can run it without npm installation or a compiler.

**Playing requires an invitation from a DCC v1 host.** Each active caller uses an outbound TLS 1.3 connection. You can connect through a private LAN or VPN. The door never starts its own world.

## Choose a profile

| Profile | BBS | Suggested settings | What the board runs |
| --- | --- | --- | --- |
| `renegade` | Renegade DOS | Write DOOR.SYS in the node directory, keep the port active | PLAY.BAT via FOSSIL |
| `tag` | T.A.G. | Use DOOR.SYS if offered, or DORINFO1.DEF plus DCC.ID | PLAY.BAT via FOSSIL |
| `iniquity` | Iniquity DOS | Select DOOR.SYS and a per-node external batch file | PLAY.BAT via FOSSIL |
| `mystic` | Mystic | Native DOOR32.SYS with an inherited TCP socket for Telnet | Direct command in SETUP.TXT |
| `synchronet` | Synchronet | Native redirected standard I/O, local DOOR32.SYS or DOOR.SYS | PLAY.CMD or PLAY.sh |
| `wwiv` | WWIV | CHAIN.TXT with redirected I/O, or select dos for a serial installation | PLAY.CMD, PLAY.sh or PLAY.BAT |
| `ra` | RemoteAccess | DORINFO1.DEF plus DCC.ID, or use DOOR.SYS when available | PLAY.BAT via FOSSIL |
| `enigma` | ENiGMA½ | BBSDEV.DRP | Binary stdio |
| `worldgroup` | Worldgroup | DOOR.SYS with external bridge | Binary stdio |
| `wildcat` | Wildcat! | CALLINFO.BBS with permanent user ID | DOS watcher |
| `spitfire` | SpitFire | SFDOORS.DAT | DOS watcher |
| `pcboard` | PCBoard | DOOR.SYS | DOS watcher |
| `generic` | Other ANSI hosts | Fresh DOOR.SYS with binary stdin and stdout | PLAY.CMD or PLAY.sh |

The board authenticates the caller and checks age, access, node ownership and time limits before launch. Use **80×24 or larger for DOS and CP437 drop files**. A UTF-8 client and a compact-capable host can negotiate down to 40×14. After launch, Telnet resizes follow the host’s negotiated grid range. A temporary undersized grid during rotation leaves the last usable grid active. Set a dedicated, private working directory for each simultaneous node. Never allow callers to write arbitrary files there. Do not put it in a download area.

## Put the door on your menu

1. [Pair your board](docs/SETUP.md#join-an-interbbs-world) with the host owner. Use one board identity across that board's nodes. Verify both pairing fingerprints before using the connection.
2. Run `node dcc.mjs doctor PRIVATE-DIR` to verify access. Run `node dcc.mjs bulletin PRIVATE-DIR` for an optional one-line season update.
3. [Generate a launcher for each node](docs/SETUP.md#generate-one-launcher-per-node). Follow its `SETUP.TXT` for the exact command. Choose [DOS FOSSIL](docs/SETUP.md#dos-fossil), [inherited DOOR32 socket](docs/SETUP.md#door32-sockets) or [redirected I/O](docs/SETUP.md#redirected-io).
4. Test with a disposable account. Enter with **E**, log off from a safe room with **Esc**, then return through the same board to check character continuity. **Q** returns from the lobby to the BBS.

Presets describe the drop files and transports that the door understands. Check your specific BBS version, emulator, terminal mode and driver before enabling the menu entry. Keep a fallback route to the BBS menu if the host is offline.

### Keep board data private

Store board settings, pairing files, live drops and launchers outside the kit, public shares and download areas. Back up `subject.key` securely. Losing it changes the identity that returning players receive. Keep the [example files](examples/) for inspection only. Never use them as live drop files.

If you report a problem, include the profile, operating system, transport and redacted error text. Never post caller records, screenshots containing private messages, credentials, private keys or pairing files in an issue.

## Test or rebuild

Run `npm test` with Node 24 for standalone tests of launchers, synthetic drops, pairing requests, session recovery, terminal handling and native checksums. No active board or game host is necessary. See [Building and testing](docs/BUILD.md) to reproduce the two helpers and exercise the optional native tests.

## Display settings for TAF 1.6

Existing board.json files work unchanged. Legacy CP437 defaults to 16 colors
and a 5 fps idle budget. UTF-8 defaults to truecolor and a 60 fps ceiling.
Optional settings are `color` (16, 256 or "truecolor"), `maxFPS` (integer
1 through 60) and `reducedMotion` (boolean). These are board policy,
independent of the sysop's local terminal. The connector sends these
limited settings only to a DCC service advertising display support. It
sends no terminal probes. The door filters late SyncTERM and graphics
replies before decoding keys, including replies split across Telnet packets.
The bounded input queue accepts a full 100-character chat line. Ctrl+C
still ends the call immediately, even with a full queue. DOS FOSSIL, Telnet
sizing and DOOR32 remain independent of enhanced terminal support.

### Separate Watch and ratings menu entries

Use the usual authenticated door with the same private board identity.
Set `DCC_DESTINATION=/dcc/spectate` or `DCC_DESTINATION=/dcc/ratings`
in that menu entry's launch environment. On DOS, set it for the host
watcher. To default all launches to a view, add a `"destination"` string to
the private `board.json`. A per-launch setting takes precedence.

A specific released crawler can be requested with `/dcc/spectate/42`.
Only positive decimal IDs without leading zeroes are accepted. Keep the
destination under sysop control. Never interpolate caller input into a shell.
The service controls spectator delays and availability. A shortcut opens a
view inside an ordinary play session and grants no additional permissions.

Run `node dcc.mjs doctor PRIVATE-DIR` to check host support. Older hosts
receive an ordinary lobby join. Reconnecting returns to the caller's actual
screen. No shortcut is replayed.
