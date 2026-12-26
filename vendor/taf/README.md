# TAF terminal modules

These eight files come from the [Textmode Application Framework 1.3.0 candidate](https://github.com/lowtolerance/TAF/tree/3cbf466cb34d9e9bc79f9027041fffd4583a2c37/src/term) at commit `3cbf466cb34d9e9bc79f9027041fffd4583a2c37`.

The door uses TAF for ANSI rendering, CP437 encoding, keyboard input and character widths. Bundling just the terminal modules lets a sysop install the door without downloading a package at runtime.

TAF is distributed under the [MIT license](LICENSE). Keep its copyright and permission notice with these files.

The measurement helper uses relative imports for the two bundled terminal dependencies. No npm installation is required.
