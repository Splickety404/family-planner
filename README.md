# Family planner

A shared household planner that runs as a web app on GitHub Pages, with data in Supabase.

This repository is public. It must never contain passwords, secret keys, bank exports or real family data.

- `npm run dev` runs the app on this computer
- `npm test` checks who can see what in the database
- `npm run build` makes the files GitHub Pages serves
- `design/prototype.html` is the approved clickable design, with made-up data

## Trying changes

`npm run dev`, then open the local address with `?demo` added for made-up data that needs no sign-in. `npm test` checks the repeat rules, offline syncing and database access.

## Updating the budget from this folder

`node tools/budget.mjs` reads the budget and brings in EveryDollar files. It needs the key from `supabase/migrations/0010_budget_door.sql`, kept in `private/budget.key`. It shows what would change, and saves only with `--save`.
