# DCC 1.6 connector preview

Use a synthetic board first. Follow docs/SETUP.md for private directory permissions and independent fingerprint verification. Run `node dcc.mjs wizard NEW-DIR` on the BBS host. This creates a new pairing request and per-node launcher. It never edits the live menu. Submit only request.json to the owner's registration form. After approval use accept and doctor. For more nodes run setup with unique paths.

## Door options

* ENiGMA½ abracadabra can launch `node dcc.mjs enigma PRIVATE-DIR NODE` with BBSDEV_DRP pointing to a fresh 1.0 stdio drop. Configure UTF-8 and ANSI, 80×24 or larger. Substitute the actual node number. Use stable numeric IDs and prevent reuse of deleted accounts. This adapter does not detect reassignment.
* The Worldgroup preset assumes an existing external bridge supplying binary stdio and DOOR.SYS. It does not install a native module.
* For OpenSSH, dedicate an unprivileged account and one restricted board key per identity. Example authorized_keys prefix is `restrict,command="/usr/bin/node /srv/door/dcc.mjs ssh /srv/north"`. Disable alternative login methods and environment overrides. The authenticated board backend runs `ssh -T board@host dcc 42 900` with its own stable account number and remaining seconds. Pin the SSH host key. Never give callers the board key or control over the command. No shell or PTY is needed.
* For a local board backend run `node dcc.mjs gateway PRIVATE-DIR 7100`. On restart remove the previous issuer.key only after stopping the old instance. All three listeners are IPv4 loopback only. Use a dedicated trusted host. Protect issuer.key like a board credential. Send its ASCII contents, a space, numeric account ID, a space, remaining seconds and LF to port 7100. Read the one-use ticket line. Within 30 seconds pass that ticket as the RLogin remote username on 7101 or as the first ASCII line before any Telnet negotiation on 7102. Do not expose these cleartext ports to a network. A static menu alone cannot perform this exchange.

## Bulletin integration

Schedule `node dcc.mjs feed PRIVATE-DIR OUTPUT-DIR` with the summary grant and a separate existing output directory. Read dcc.txt for aggregate counts and dcc-event.json on change for initial, season or activity events. The latter file holds the latest event only. Launch with DCC_DESTINATION=/dcc/spectate or /dcc/ratings for interactive views. No individual player records are exported.

## Packaging

On a build machine use Node 24 with esbuild and postject on PATH, plus Windows SDK signtool on Windows. Run `node build-door.mjs` in a fresh checkout. The output in door-dist embeds Node. Use that executable instead of node dcc.mjs. Sign and verify before distribution. Legacy DOS and Windows socket handoff still require the existing helper files. Run `node --test gateway.test.mjs` and on Linux with OpenSSL run `node smoke.mjs` after building. The smoke test uses a synthetic local TLS endpoint and simulates the SSH forced-command environment.
