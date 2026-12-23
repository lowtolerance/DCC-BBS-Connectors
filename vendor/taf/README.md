# TAF terminal modules

These seven unchanged files come from [Textmode Application Framework 1.2.0-rc.1](https://github.com/lowtolerance/TAF/tree/2d869383aaffdffa144e837db498645d1f4ef1f3/src/term). The [manifest](taf-manifest.json) records the reviewed commit and SHA-256 digests for each module and the license. Run `npm test` at the kit root to verify them offline.

The door uses TAF for ANSI rendering, CP437 encoding, keyboard input and character widths. It recognizes the SyncTERM ANSI sequences for Page Up, Page Down, End and Insert. Bundling just the terminal modules lets a sysop install the door without downloading a package at runtime. Live updates stay on the host.

TAF is distributed under the [MIT license](LICENSE). Keep its copyright and permission notice with these files.
