# MFM points (Listen-App)

The online Munitorum Field Manual (https://40k-rules.warhammer-community.com/en) renders its unit costs in the browser,
so the points are read from the rendered page: open the site in a browser, run `ingest.js` in the console of that tab.
It loads every faction page in a hidden frame and posts the page text to the Supabase function `mfm-ingest`
(supabase/functions/mfm-ingest), which parses it and stores it in `public.mfm_factions`. The token is kept in
`lb_settings` (key `mfm_token`, never in the repo) – put it into the script before running it.
