# TAF terminal modules

These eleven files come from the [Textmode Application Framework 1.6 development branch](https://github.com/lowtolerance/TAF/tree/958577ca3b911411df097be8f82315b2847000cf/src/term) at commit `958577ca3b911411df097be8f82315b2847000cf`.

The door uses TAF for ANSI rendering, CP437 encoding, keyboard input, terminal reply framing and character widths. Bundling just the terminal modules lets a sysop install the door without downloading a package at runtime.

TAF is distributed under the [MIT license](LICENSE). Keep its copyright and permission notice with these files.

The measurement helper uses relative imports for the two bundled terminal dependencies. No npm installation is required.
