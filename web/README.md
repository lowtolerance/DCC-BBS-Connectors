# Add Dungeon Caller Crawl to a web board

The host runs the world. Your board authenticates callers and enforces access, time limits and logout. Use one server session per account. The browser receives frames, never a host credential or lease. This SDK pairs with [DCC RC4](https://github.com/lowtolerance/Dungeon-Caller-Crawl/tree/qualification/rc4-1.6). The host owner can grant delayed news access with `node host.mjs access DIR BOARD-ID events-on` and revoke it with `events-off`.

## Pair once

Ask the host owner to pair your board and enable the events grant. Use the connector's verified invitation flow in a private admin environment. Keep the same client certificate, board ID and credential. Install the client certificate with its private key as a Cloudflare outbound mTLS binding named DCC_TLS. The host must accept this certificate and serve a publicly trusted HTTPS certificate on a direct, DNS-only hostname. Cloudflare-proxied upstreams do not support this binding. Keep the host's client verification enabled.

Set DCC_ORIGIN to the HTTPS origin without a path or trailing slash, DCC_BOARD to your paired board ID, and use Worker secrets for DCC_TOKEN (board credential) and DCC_IDENTITY (a permanent random 32-byte secret encoded as base64url). Back up the identity secret separately. Changing it changes character mappings. For migration from a classic connector, use the same HMAC key bytes and exact account ID representation, or arrange a migration before rollout. Never use a display name as an ID.

[Cloudflare mTLS setup](https://developers.cloudflare.com/workers/runtime-apis/bindings/mtls/)

## Launch

Use web/cloudflare.js as a module in your Worker. Re-export Dungeon from your entry point, bind DUNGEON to that Durable Object class and add a new SQLite class migration for Dungeon. Use a current compatibility date. Bind DCC_NEWS to a D1 database initialized with news.sql if using the feed.

In a same-origin POST route, require your normal login, authorization, CSRF check and request limits. Take the immutable account ID and public handle from the server session. Use 2–16 ASCII letters, digits, underscores or hyphens starting with a letter or digit. The board comes from pairing. Return generic failures and never log payloads.

```js
import {play, refreshEvents} from './web/cloudflare.js'
// Inside the authorized route, after checking the body size:
const result = await play(env, account, await request.json())
return Response.json(result, {headers: {'Cache-Control':'no-store'}})
```

Serve browser.js, protocol.js and ../vendor/taf/term/width.js with their relative paths intact or bundle browser.js. Give the canvas explicit CSS width and height independent of its intrinsic bitmap size. Use an accessible label. Call mount after a user chooses Play.

```js
import {mount} from './web/browser.js'
const game = mount(document.querySelector('canvas'), async message => {
  const r = await fetch('/doors/dcc', {
    method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
    body:JSON.stringify(message)
  })
  if (!r.ok) throw Error('Reconnect to the dungeon')
  return r.json()
}, {onExit:showMenu, onError:showReconnect})
enterButton.onclick = () => game.key({name:'enter'})
exitButton.onclick = () => game.leave()
```

A fresh mount on the same active object requests a full frame. If the object was evicted, allow the old lease to expire and join again. A failed input is never blindly replayed. Use one tab per account. The browser supports virtual keys, touch presses, pointer release, scroll, keyboard, and 40×14 through 300×120 grids. Blinking text remains steady. For other hosts supply a trusted fetch-compatible mTLS binding to board() and hold the returned session function on the server.

## While you were away

Call refreshEvents(env) once per scheduled invocation, e.g. every minute, for the board. One call imports up to 80 events. Do not poll per browser. Read dcc_news with WHERE (at,id) > (?,?) ORDER BY at,id LIMIT 50 and store the last displayed pair per caller after acknowledgement. Start at (0,0) for all available history or the current high-water mark for new callers. Use textContent for handles and board names. Polling can redeliver rows. The primary key deduplicates them.

The feed contains delayed public milestones, including deaths with optional public handle and board. It excludes private player reports, raw game text and live presence. A missing grant returns denied. There are no incoming webhooks. Keep the cache dedicated to one DCC world and reset cursors if replacing that world.

Run node --test test/web.test.mjs from the connector root.
