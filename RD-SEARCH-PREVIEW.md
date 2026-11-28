# RD Search Preview

Independent preview under `/rd-search/manifest.json`. Original routes remain unchanged. Public demo and Internet Archive keyword search use open-license metadata supplied by uploaders. Test with Big Buck Bunny. No RD needed for direct HTTP demo.

Optional private RD: configure `RD_API_KEY` and `ADDON_ACCESS_TOKEN` (random URL-safe 32–128 characters) in Vercel environment variables. Never commit or share secrets. Redeploy and install `/rd-search/private/<token>/manifest.json` privately. A playback request may add a torrent to your RD account; pending downloads require retry. The largest supported video is selected. No live RD test yet.

Optional Jackett: set `JACKETT_URL`, `JACKETT_API_KEY`, `RD_SEARCH_INDEXER` (one explicitly configured public indexer ID for content you are authorized to access). No Jackett server is included. Only public magnet results with hex infohashes are returned. Use a reachable HTTPS Jackett server. No cache badge or guarantee of instant play. Node 22+ recommended.
