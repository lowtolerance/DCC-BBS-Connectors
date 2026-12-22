# Sysop setup guide

[Back to the connector kit](../README.md)

Run these commands from the unpacked kit directory on the modern Windows or Linux host. Choose one pairing method per board. The Windows examples use an existing, access-controlled transfer folder at `C:\DCCexchange`. Keep the private settings folder separate and let the door create it.

On Linux substitute absolute paths, for example `/srv/mystic-private` and `/srv/dcc-exchange/north-request.json`. Filenames are case sensitive.

## Join an InterBBS world

1. Agree on a public callsign with the owner. Use 2–16 lowercase letters, digits or hyphens, starting with a letter or digit. `local` is reserved. Pick a profile from the [compatibility table](../README.md#choose-a-profile). Create a new private folder through the request command. Keep it outside the board, download folders, DOS mounts and the kit. Use account-only Windows ACLs or Unix mode 0700.

```bat
node dcc.mjs request mystic C:\MysticPrivate north C:\DCCexchange\north-request.json
```

2. Send **only north-request.json** to the owner. Confirm the printed SHA-256 with the owner over a trusted channel. They will return a reply file. Verify its SHA-256 with the owner **before accepting it** using PowerShell `Get-FileHash C:\DCCexchange\north-reply.json` or Linux `sha256sum /srv/dcc-exchange/north-reply.json`.

```bat
node dcc.mjs accept C:\MysticPrivate C:\DCCexchange\north-reply.json
node dcc.mjs doctor C:\MysticPrivate
node dcc.mjs bulletin C:\MysticPrivate
```

3. The host must be running for doctor and bulletin. Allow outbound TCP to the owner's agreed address and port. Proceed to **Generate one launcher per node**. Skip local enrollment. Keep `port` set to `null` in board.json. The host and port come from the signed-in board configuration. If using DOS, substitute the correct profile and folder such as `renegade C:\DCCprivate`.
4. Keep `subject.key`, `pending.json` and `remote.json` private. Back up the whole private folder securely. Losing subject.key breaks player continuity. To rotate before the one-year client certificate expires, run `node dcc.mjs renew C:\MysticPrivate C:\DCCexchange\north-new.json`, have the owner use **replace**, and accept their fresh reply. Replacement ends old sessions. Restart DOS watchers after changing settings.

In the lobby press **X** for Night Shift. Press **E** to enter and **K** in a safe room for the crew board. **L** lists you for five minutes. Friends on the same floor can select you and press **Enter**. Press **Y** to accept. **V** shows party bearings and rally points. **T** reaches your party and nearby crawlers.

## Alternative for a local service

**Skip this section if you paired by request and reply.** Local enrollment works only on the same machine as an existing DCC service.

Run the following as the modern host account responsible for the door. Substitute the actual board ID and port assigned by the service operator. Use a new private directory outside the BBS tree and outside every DOS mount.

```bat
node dcc.mjs init renegade C:\DCCprivate north-bbs 9443
```

1. Back up `subject.key` securely. It maps stable account numbers to opaque DCC identities. Losing it changes which character each player receives. Reuse this directory across all nodes of **one** board. Use separate directories and IDs for other boards.
2. Put the private CA's **public certificate** in `ca.pem` and the service operator's one-time enrollment code in `setup.code` inside that directory. The code expires within five minutes. Never pass credentials through a menu, command argument or drop file.
3. Restrict the directory to the door account. On Unix use mode 0700 for the directory and 0600 for private files. On Windows apply a private NTFS ACL and keep this directory outside the guest share. The kit cannot verify Windows ACLs.
4. Run the following commands from the kit directory.

```bat
node dcc.mjs enroll C:\DCCprivate
node dcc.mjs doctor C:\DCCprivate
```

Enrollment stores `board.secret` and removes the consumed setup file. To replace credentials use a new setup.code and the `rotate` command. Rotation ends existing sessions. Preserve subject.key. If the service is down, the board must return the caller to its menu. No local world is started.

For Linux use paths such as `/srv/dcc-private` in place of Windows paths. Use the same private directory across that board's nodes.

## Generate one launcher per node

The arguments are `setup PRIVATE-DIR DROP-FILE NODE NEW-FOLDER [dos|stdio|socket] [COM]`. Supply the exact **host-side** drop path, including capitalization on Linux. Run this on the machine where the launcher will execute. It records absolute paths and refuses to overwrite an existing folder. No drop needs to exist yet.

### DOS FOSSIL

```bat
node dcc.mjs setup C:\DCCprivate C:\BBS\NODE1\DOOR.SYS 1 C:\DCCnode1 dos 1
```

- On the host run the generated `WATCH.CMD` or `WATCH.sh` **before** enabling the door. Leave one watcher running per node. A watcher neither starts DCC nor listens on a network port.
- Copy **only DCC.COM and PLAY.BAT** from the generated folder to the DOS node's working directory. Set the BBS to create a fresh drop there before every call. Have its external door entry execute `PLAY.BAT` with that directory current. The DOS path may differ from the host path.
- The final argument selects the active FOSSIL port, 1 through 9. It must match the drop. Node number and COM port are separate settings. For node 2 running on COM1, use node 2 and COM 1 with a different directory.
- The real-mode helper needs a block-I/O FOSSIL driver with carrier detect, and shared file visibility, atomic rename and write access on both sides. An emulator that caches directory listings without refreshing cannot run this bridge. This release does not drive a modem, UART, local DOS console or ANSI.SYS directly.
- Reserve `DCC.REQ`, `DCC.RSP`, `DCC.TMP`, `DCC.NEW` and `DCC.LCK` exclusively for the bridge. The exchange can briefly contain private screen text and keystrokes. Keep it out of public folders, synchronization tools, backups and logs. Use a private RAM disk where practical. After an unclean shutdown stop the node and confirm no watcher is running before clearing a stale lock.
- From the host you can also start the watcher directly with `node dcc.mjs watch C:\DCCprivate C:\BBS\NODE1\DOOR.SYS 1`. Press Ctrl+C to stop it.

### DOOR32 sockets

```bat
node dcc.mjs setup C:\MysticPrivate C:\Mystic\temp1\door32.sys 1 C:\MysticDoor1 socket
```

Create `C:\MysticPrivate` with the mystic profile first. Select a native external program that supplies **DOOR32 mode 2** and an inheritable connected TCP socket. Paste the direct command from SETUP.TXT. Avoid shells that discard inherited handles. A typical Windows entry looks like this.

```bat
C:\DCC\DCCWIN.EXE "C:\Program Files\nodejs\node.exe" C:\MysticPrivate C:\Mystic\temp1\door32.sys 1
```

On Linux the equivalent direct entry is

```sh
/usr/bin/node /opt/dcc/dcc.mjs play /srv/mystic-private /srv/mystic/temp1/door32.sys 1 socket
```

The board passes its existing connection to the door. A number written to DOOR32.SYS alone cannot transfer an open socket. The launcher must inherit it. For SSH or web callers whose session is encrypted or framed by the BBS, use **redirected stdio** through the host's terminal layer when supported. Never point the raw socket adapter at an SSH transport. Serial DOOR32 mode 1 is unsupported.

### Redirected IO

```sh
node dcc.mjs setup /srv/board-private /srv/bbs/node1/DOOR.SYS 1 /srv/door1 stdio
```

Configure the external program for native, binary redirected standard input and output. Run PLAY.sh or PLAY.CMD. The board handles Telnet, SSH or web translation. Disable line editing, newline conversion and local echo. With DOOR32 select mode 0. A DOS-only batch file cannot spawn Node without a modern host.

## Identity, graphics and time

| Input | Stable account | Time allowance | ANSI indication |
| --- | --- | --- | --- |
| DOOR.SYS | Line 26 | Seconds on 18, minutes on 19 | GR or ANSI on 20 |
| DOOR32.SYS | Line 5 | Minutes on 9 | 1 on 10 |
| CHAIN.TXT | Line 1 | Seconds on 16 | 1 on 14 |
| DORINFOx.DEF | Board-generated DCC.ID | Minutes on 12 | 1 on 10 |

For DORINFO the board must overwrite `DCC.ID` beside the drop with the authenticated user's **stable positive numeric ID** every launch. It must contain only the number and an optional line ending. Never use a node number, caller-supplied text, real name, alias, or a shared constant. If the board cannot supply a reliable ID, choose a numbered drop format. Do not reuse account numbers for different people. Retire or remap identities before recycling a slot.

Pass the exact path to the drop file and put any required DCC.ID beside it. It rejects stale files over two minutes old, wrong declared node numbers, invalid graphics, expired time and missing identities. Run `inspect DROP-FILE NODE` to check the layout without submitting or displaying a caller record. Inspection skips the age check.

Edit `board.json` while the node is stopped. Default public handles are pseudonyms. Set `alias` to true only when the board supplies a safe public alias on DOOR.SYS line 36, DOOR32 line 7 or CHAIN line 2. Unsupported aliases keep the pseudonym. The door forwards an opaque identity, public handle and terminal dimensions. It omits BBS passwords, real-name fields, access levels and raw account numbers. No BBS security level grants game operator access.

The `maxMinutes` setting caps every session, including idle time. Default 60. Set `cols` and `rows` to supported terminal limits. Default 80×25, with 80×24 supported. Use `cp437` for DOS and classic callers, or `utf8` for modern terminal streams. The `telnet` flag applies only to socket handoff. It defaults to true for a Telnet connection already negotiated by the board. Set it to false for a raw TCP byte stream.

## Health and integration utilities

- **Doctor** checks the TLS chain, DCC protocol version and play grant without joining a caller.
- **Bulletin** uses the optional summary grant. `node dcc.mjs bulletin PRIVATE-DIR` prints one CRLF-terminated ASCII line with the season, living crawlers and online count. To publish a local bulletin, redirect it to a temporary file and replace the last good copy only when the command exits successfully.
- **Inspect** validates a synthetic or operator-supplied drop without opening a network connection. Errors omit caller records and credentials.
- **Play** polls while idle. It verifies incoming cells, serializes key presses, and resumes an uncertain request with the same attempt ID. If recovery fails, the caller returns to the board. **Q** leaves the game lobby. In the dungeon use **Esc**, then confirm safe logoff. Board disconnects count as dropped lines.
