# DCC 1.6 connector preview

Use a synthetic board first. Follow docs/SETUP.md for private directory permissions and independent fingerprint verification. Run `node dcc.mjs wizard NEW-DIR` on the BBS host. This creates a new pairing request and per-node launcher. It never edits the live menu. Submit only request.json to the owner's registration form. After approval use accept and doctor. For more nodes run setup with unique paths.

## Door options

* ENiGMA½ abracadabra can launch `node dcc.mjs enigma PRIVATE-DIR NODE` with BBSDEV_DRP pointing to a fresh 1.0 stdio drop. Configure UTF-8 and ANSI, 80×24 or larger. Substitute the actual node number. Use stable numeric IDs and prevent reuse of deleted accounts. This adapter does not detect reassignment.
* The Worldgroup preset assumes an existing external bridge supplying binary stdio and DOOR.SYS. It does not install a native module.
* For OpenSSH, dedicate an unprivileged account and one restricted board key per identity. Example authorized_keys prefix is `restrict,command="/usr/bin/node /srv/door/dcc.mjs ssh /srv/north"`. Disable alternative login methods and environment overrides. The authenticated board backend runs `ssh -T board@host dcc 42 900` with its own stable account number and remaining seconds. Pin the SSH host key. Never give callers the board key or control over the command. No shell or PTY is needed.
* For a local board backend run `node dcc.mjs gateway PRIVATE-DIR 7100`. On restart remove the previous issuer.key only after stopping the old instance. All three listeners are IPv4 loopback only. Use a dedicated trusted host. Protect issuer.key like a board credential. Send its ASCII contents, a space, numeric account ID, a space, remaining seconds and LF to port 7100. Read the one-use ticket line. Within 30 seconds pass that ticket as the RLogin remote username on 7101 or as the first ASCII line on 7102. Do not expose these cleartext ports to a network. A static menu alone cannot perform this exchange.

## Bulletin integration

Schedule `node dcc.mjs feed PRIVATE-DIR OUTPUT-DIR` with the summary grant and a separate existing output directory. Read dcc.txt for aggregate counts and dcc-event.json on change for initial, season or activity events. The latter file holds the latest event only. Launch with DCC_DESTINATION=/dcc/spectate or /dcc/ratings for interactive views. No individual player records are exported.

## Packaging

Follow [PACKAGING.md](PACKAGING.md) to build and verify a native standalone kit.

## Hosted remote doors

Run the gateway on a host-managed machine under a separate restricted account
for each paired board. Assign each a distinct base port and the next two
ports. Keep all three on loopback. Use a private network namespace or
dedicated host when other users on that machine are untrusted.

For a board with OpenSSH, restrict its public key to a forced command like
`/srv/door/dcc ssh-ticket /srv/north 7100`. Restrict local forwarding to
127.0.0.1 ports 7101 and 7102, disable remote forwarding, shells, user
environment, PTYs and agent forwarding. Pin the host key on the BBS.
The board backend can keep these forwards running on a trusted machine:

```sh
ssh -NT -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=yes \
  -L 127.0.0.1:7101:127.0.0.1:7101 -L 127.0.0.1:7102:127.0.0.1:7102 north@doors
```

On each launch the BBS backend runs `ssh -T north@doors ticket 42 900`
with its own immutable numeric user ID and remaining seconds. For a gateway
on the same machine, use `dcc ticket PRIVATE-DIR 7100 42 900` instead.
Capture the output privately. Supply that single-use string as the RLogin
remote username or first Telnet line as described above. Disable local
echo and prompt logging. Never send a reusable credential through Telnet.
For clients that cannot send a ticket, use the SSH
stdio door or local universal connector. When restarting the gateway,
stop the old process before removing its issuer.key. Pending tickets expire.

## Account menu and board reports

Launch a second door with the same settings and `DCC_ACCOUNT_MENU=1`
only for private, protected caller sessions. The host must enable linking on
both boards. Start on the home board, confirm, then enter the one-use code
on the visitor board within two minutes. A visiting board can act as that
crawler. Only link boards you trust. To remove all visits, close the game
and use option 3 at home. The game keeps each board's original save separate.

For boards approved to share named standings, use these commands on the
trusted board backend. The original one-argument bulletin remains aggregate.

```sh
dcc bulletin PRIVATE-DIR --ansi
dcc report PRIVATE-DIR boards json
dcc scores PRIVATE-DIR --cp437
dcc subscribe PRIVATE-DIR news
```

The bulletin includes the latest released episode’s daily totals when available. The reports contain released data only, at least 120 seconds behind play.
The subscription emits newline-delimited JSON on changes, polling every
five seconds. See [SDK.md](SDK.md) for topics and formats. A named report
grant also opts your board's public handles into other participating boards'
reports. Inform callers before enabling that option.
