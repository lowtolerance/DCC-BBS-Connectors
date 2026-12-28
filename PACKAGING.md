# Standalone DCC door

## Install on a BBS

Choose a kit built for the modern host's operating system and CPU. Extract it into its permanent directory. Check the distributor's signature or compare SHA256SUMS against a trusted copy before executing anything. Keep DCC.COM alongside the launcher for DOS setups. Keep DCCWIN.EXE there for Windows socket handoff. Neither Node.js nor npm is needed on the BBS.

From PowerShell on Windows, always specify the .exe extension so the shell cannot select the DOS helper.

```powershell
.\dcc.exe profiles
.\dcc.exe wizard C:\DCCprivate
```

On Linux and macOS, use a fresh directory under a parent writable only by the door account.

```sh
./dcc profiles
./dcc wizard "$HOME/dcc-private"
```

1. Enter the profile name, public board ID, node number and full drop-file path. Use a permanent numeric account number for every caller. Keep private settings outside the BBS, DOS mounts and public directories. On Windows configure a private NTFS ACL before setup.
2. Submit **only request.json** from the new private directory. Verify the request fingerprint with the operator. Check the reply's SHA-256 through a trusted channel before accepting it.
3. Run `./dcc accept PRIVATE-DIR REPLY.json`, then `./dcc doctor PRIVATE-DIR`. Substitute `.\dcc.exe` on Windows. Follow launch/SETUP.TXT under the private directory. Use `setup PRIVATE-DIR DROP-FILE NODE NEW-FOLDER` for each additional node, with a separate drop-file path and launch directory.
4. Keep a secure backup of the private directory, including subject.key. Upgrades should retain this directory. Regenerate launchers if you move the executable.

## Build on the target platform

Use a clean checkout. The package contains the runtime of the machine doing the build. Build separately on each target, including Linux ARM64 or macOS when needed. Each target needs a supported Node runtime for that architecture. Older x86 hardware can use the DOS helper with a modern host.

Use Node 26 and the full LICENSE file from that exact Node distribution. In a disposable build checkout, run

```sh
npm install --ignore-scripts --no-save --no-audit --no-fund esbuild@0.28.2
node packaging/build.mjs ../dcc-kit /path/to/node/LICENSE
node packaging/verify.mjs ../dcc-kit
```

On Windows use an absolute path to the matching LICENSE file. For Node 24 install postject@1.0.0-alpha.6 alongside esbuild in the same install command. The Node 24 Windows path also requires Windows SDK signtool. macOS requires codesign. For either runtime choose a new destination under a trusted parent directory. Existing destinations are refused.

The build bundles only the CLI and imported code, checks helper hashes, copies license notices, writes SHA256SUMS and runs verification. Verification runs the standalone binary with an empty PATH, creates temporary synthetic profiles and drop files, and checks DOS, socket and redirected launchers. It makes no network connections. On Linux, for a local TLS smoke test with OpenSSL, build to a fresh door-dist directory and run `node smoke.mjs` from the checkout.

Distribute the whole output folder. The build does not publish or provide a trusted signing identity. For releases, sign as required for your target, update SHA256SUMS after signing, verify again and authenticate the final archive separately. Package checks do not qualify a real BBS installation or hardware.
