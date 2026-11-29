# Private multiplayer for Maps

Multiplayer opens in the board’s collapsible **Multiplayer** section. Enter a display name and select **Create Lobby** or **Join Lobby**. An invitation link opens the same join form with the code filled in. A room holds four people including the host. Everyone can edit until the host switches to host-only editing. The host can remove a participant, which also changes the invitation code. Ending the room or explicitly leaving as host closes it. A host who refreshes or briefly disconnects keeps their seat and permissions.

Personal formations and the last personal board stay in the browser. The shared board starts with the host’s current court, players, routes, and drawing. Loading a personal formation shares the resulting coordinates and court orientation. The formation library and local appearance preferences stay private. Other participants’ cursors can be hidden locally.

## Production setup

1. Provision a **dedicated Maps multiplayer Supabase project**. Do not use the Grifball League database, Watchlist, or another project's project URL or keys.
2. Enable anonymous sign-ins and Realtime. Disable public channel access. Use Supabase's anonymous-auth and Realtime message rate limits appropriate for the expected traffic. If enabling CAPTCHA for anonymous Auth, add its client challenge flow before enabling lobbies.
3. Enable the Cron extension and apply [maps.sql](supabase/maps.sql) once to the dedicated project. If Cron is unavailable, expiration is still enforced on each request. Schedule `select maps_private.cleanup()` separately if historical rows need automatic physical deletion.
4. Set these variables on the existing Vercel **grifmaps** project, first in Preview. Use credentials belonging to the same dedicated multiplayer project.

| Variable | Value |
| --- | --- |
| `MAPS_SUPABASE_URL` | Dedicated Supabase project URL |
| `MAPS_SUPABASE_PUBLISHABLE_KEY` | Client-safe publishable key |
| `MAPS_SUPABASE_SECRET_KEY` | Server-only secret key |

The app rejects the existing League project URL and does not expose the server key. Production deployments without the three variables serve the local board normally and report that private lobbies are unavailable.

## Authority and storage

- Vercel serves the existing board and its multiplayer module. The same-origin lobby API verifies anonymous Auth when someone creates or joins a room. It then uses a random per-tab capability to authenticate individual requests. The server checks membership, host identity, capacity, expiry, and edit permissions. Lobby codes are cryptographically random, are never listed, and are rate-limited by source address on Vercel.
- `maps_private.rooms` holds memberships, the authoritative board, revision, invitation code, and expiry. The database rejects writes against stale revisions. The API retries with the current row and merges independent player fields and strokes. When two people move the same player, the last accepted position wins. Undo and redo use conditional writes and skip fields changed by another participant. Room expiry is 24 hours after the last accepted edit or lobby management activity.
- `maps_private.rate_windows` stores bounded-window counters. Both tables have RLS enabled and no direct browser table grants. The four public-schema RPCs are executable only by the service role. The private Realtime policies grant room and cursor subscriptions to current members. A member can broadcast only on their own cursor channel. Room broadcasts carry revision numbers rather than board data.
- Board changes are batched and transferred as revisioned deltas. Realtime wakes clients for an immediate sync, with adaptive polling as a fallback. Cursor motion normally stays on Realtime; the fallback sends throttled cursor positions. After a network failure the client drops unconfirmed edits and fetches the authoritative state. A closed guest tab releases its seat after two minutes of missed heartbeats when someone next joins. Tabs use independent seats if they join separately.

## Verification

Run `node tests/board.mjs`, `node tests/multiplayer.mjs`, and `npm run build`. The multiplayer test uses PGlite with the actual schema and isolated Chromium browser contexts. It substitutes hosted anonymous Auth and the WebSocket transport, uses the production HTTP authorization and merge logic, and verifies private-channel SQL predicates directly. After configuring Preview, verify real anonymous Auth, private WebSocket delivery and authorization, Realtime cursor delivery, revoked access, and rate limits from multiple independent browsers before enabling production.

Shared undo is scoped to edits made from the current tab since joining. The host’s starting drawing becomes a single raster layer, while new ink uses independent strokes. To keep room data bounded, large starting drawings may be downsampled, individual routes are sampled for transport, and a room can reject new drawing data when its storage limit is reached. Anonymous Auth and Realtime consumption should be monitored during staging.
