# Connect a custom BBS to Dungeon Caller Crawl

Use Node 24 or later in the **BBS backend**. Keep the connector source tree together. The entry point is `sdk.js`, with TypeScript declarations in `sdk.d.ts`. No npm install is needed. A browser or public terminal must never receive the pairing files, subject key, board credential or session lease.

[Pair a board](docs/SETUP.md) and run `node dcc.mjs doctor PRIVATE-DIR` first. Use the same private directory as your existing door if callers should keep their crawlers. The BBS must authenticate the caller, enforce access and assign a stable numeric ID which is never reused for another person.

## Launch a session

In this integration example the board supplies a terminal adapter with synchronous rendering and normalized input events. `caller.disconnect` is an AbortSignal. Adapt the names to your BBS.

```js
import { connect } from './sdk.js';

export async function playDoor(caller, terminal) {
  const game = connect({
    root: process.env.DCC_PRIVATE_DIR,
    userId: caller.accountNumber,
    alias: caller.publicHandle,
    timeRemaining: caller.secondsRemaining,
    columns: terminal.columns,
    rows: terminal.rows,
    signal: caller.disconnect,
  });
  const key = event => game.input(event);
  const resized = (columns, rows) => {
    if (!game.resize(columns, rows)) game.close();
  };
  try {
    game.on('frame', (image, full) => terminal.drawGrid(image, full));
    terminal.on('key', key);
    terminal.on('resize', resized);
    await game.done;
  } finally {
    game.close();
    terminal.off('key', key);
    terminal.off('resize', resized);
    terminal.restore();
  }
}
```

Catch setup errors and `game.done` rejections at the door boundary. Clear the screen and return to the BBS on failure. Do not print raw errors or record private frames. `connect()` returns the session immediately. Subscribe synchronously to receive the first frame. `close()` is idempotent. Await `done` before starting another session for the caller.

### Launch options

| Option | What to pass |
| --- | --- |
| `root` | Trusted path to your private paired board directory. The board ID comes from this directory. |
| `userId` | Integer 1–9,999,999,999. The connector derives the same opaque identity as a door launch. |
| `timeRemaining` | Integer seconds 1–86,400. The board's configured maximum also applies. |
| `alias` | Optional public game handle. Only shared when `alias` is enabled in board.json and the handle is valid. Other callers receive a stable pseudonym. |
| `columns`, `rows` | Defaults from board.json. Use 80×24 or larger for classic hosts. The SDK accepts 40×14 through 300×120 if the service supports that size. |
| `display` | Optional complete display profile, e.g. `{encoding:'utf8', color:256, maxFPS:10, reducedMotion:true}`. Encoding can also be `cp437`, color can also be 16 or `'truecolor'`, and maxFPS must be 1–60. Omit reducedMotion for normal animation. The default profile comes from board.json. |
| `destination` | Optional `/dcc/spectate`, `/dcc/spectate/42` or `/dcc/ratings`. An older server opens the lobby. |
| `mouse` | Set to true only when your adapter supports normalized pointer events. |
| `signal` | Optional AbortSignal. Abort on disconnect, logout or permission revocation. |

The `capabilities` event fires after a play-authorized v1 hello and before join. Its value is also available in `game.capabilities`. Read `cols` and `rows` as inclusive [minimum, maximum] pairs. `display`, `mouse` and `linking` are booleans. `destination` is the requested shortcut or null. If a compact display cannot meet the advertised limits, switch to a supported viewport in that event handler or close the door. An incompatible join is rejected before gameplay.

### Rendering, input and recovery

Each `frame` event contains a complete detached grid. The second argument is true when the renderer should invalidate its old view. Index `ch`, `fg`, `bg` and `at` by `row * image.cols + col` from zero. An empty glyph continues the preceding wide character. Colors are −1 for default, 0–255 for indexed colors or `0x1000000 + RGB`. Attribute bits are bold, dim, italic, underline, blink and inverse in that order. Honor `cursor.x`, `cursor.y` and `cursor.visible`. Render characters as text and encode for the actual terminal. Avoid unbounded frame queues.

Send `game.input({name:'char', ch:'e'})`, `game.input({name:'enter'})` or another key in the TypeScript declaration. Malformed events throw. Input returns false when the session closes or the pointer event cannot target the displayed image. An overflowing 256-event input queue closes the session. The SDK handles heartbeats, serializes actions and resumes an uncertain delivery with the same identity. A fresh join must always be a new user decision.

Use the currently displayed `pointerRevision` as the click token. Clear pending clicks on resize or token changes. A screen without this token is keyboard only. Send a press and a matching release for a primary click or tap.

```js
function primary(game, image, col, row, action) {
  if (!image.pointerRevision) return false;
  return game.input({
    kind: 'pointer', revision: image.pointerRevision, col, row,
    action, button: 0, deltaRows: 0, shift: false, ctrl: false, alt: false,
  });
}
```

Use zero-based cells, action `'press'` or `'release'`. For a wheel use `action:'wheel'`, `button:null` and `deltaRows:-1` for up or 1 for down.

## Optional cross-board linking

Only offer this flow on trusted boards with linking enabled, after the first frame and an explicit caller confirmation. Linking gives the other BBS the ability to access the home crawler through that account. The user must control both accounts and should initiate both actions personally.

1. On the home board, call `await game.linkStart()`. Show the returned `code` and `expiresIn` privately. Keep the code out of logs, chat, drop files, command lines and recaps.
2. Have the caller leave the home session and authenticate on the other board within 120 seconds. Accept the single-use code through a private input field on a protected connection. Call `await game.linkAccept(code)`. Never accept a code sent by someone else.
3. After success, the visiting session ends. Reopen the door to use the home crawler. The local record remains separate. Only one session can control the crawler at a time.
4. On the home board, `await game.unlink()` revokes **all** linked accounts and ends the session. Show the returned `removed` count privately.

Handle each operation's rejection as well as `game.done`. Only one account operation may be pending. The SDK never retries an account change after uncertain delivery.

## Board bulletins and subscriptions

Boards with the report grant can retrieve released snapshots without opening a player session. These calls use the same private settings directory.

```js
import { getReport, renderReport, subscribe } from './sdk.js';

const root = process.env.DCC_PRIVATE_DIR;
const scores = await getReport(root, 'scores');
process.stdout.write(renderReport('scores', scores, 'ansi'));

const stop = new AbortController();
process.once('SIGINT', () => stop.abort());
for await (const {kind, event, data} of subscribe(root, 'ticker', {signal: stop.signal})) {
  process.stdout.write(renderReport(kind, data, 'utf8'));
}
```

Choose `bulletin`, `scores`, `local`, `news`, `online`, `season`, `deaths`, `ticker` or `boards`. A null result means there is no released snapshot. Never fill the gap with a live player view. Render to `ascii` (default), `ansi`, `utf8`, `json`, `html` or `cp437`. CP437 returns bytes. The other formats return strings.

Each subscription polls every five seconds by default. Set `interval` to 1,000–3,600,000 milliseconds. The iterator yields the initial snapshot and subsequent changes with event labels `initial`, `season` or `activity`. A subscription can skip intermediate states. Abort or break out of the loop to close it. On error, stop publishing until a fresh authorized read succeeds. Share a single subscription per board and topic across eligible viewers.
