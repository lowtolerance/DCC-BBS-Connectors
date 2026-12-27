# TAF terminal modules

These ten files come from the [Textmode Application Framework 1.6 development branch](https://github.com/lowtolerance/TAF/tree/c4e792e0b458e4723933d3a14c95fb1f2280ba09/src/term) at commit `c4e792e0b458e4723933d3a14c95fb1f2280ba09`.

The door uses TAF for ANSI rendering, CP437 encoding, keyboard input and character widths. Bundling just the terminal modules lets a sysop install the door without downloading a package at runtime.

TAF is distributed under the [MIT license](LICENSE). Keep its copyright and permission notice with these files.

The measurement helper uses relative imports for the two bundled terminal dependencies. No npm installation is required.
