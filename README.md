# Town Square (from FiiCode 2022)

A small social network about problems, wishes and ideas in a town.
It is not an official service of any town hall.

**Live:** https://town-square.butacu-catalin.workers.dev

- **2022:** an unfinished entry at the FiiCode web contest, by a team of two, Paul and Catalin.
  The brief is in `readme.pdf`. The 2022 code is in the Git history.
- **2026:** rebuilt as a working application.

Accounts, posts, votes, threaded comments, saved posts, following, statuses set by staff,
reports and an admin page. Not included from the brief: residence checks, photos and video.

## Stack

React and Vite for the pages. One Cloudflare Worker for the API. Cloudflare D1 for the data.

## Run on your machine

    cd fiicode2022
    npm install
    npm run dev
    npm test

## Deploy to the Cloudflare free plan

    cd fiicode2022
    npx wrangler login
    npx wrangler d1 create town-square     # put the printed id in wrangler.jsonc
    npm run deploy

Make yourself admin after you create your account on the site:

    npx wrangler d1 execute town-square --remote --command "UPDATE users SET role='admin' WHERE name='YOUR_NAME'"

## Free plan guard

The site turns read-only at 70,000 rows written in one day, or at 400 MB of data.
When Cloudflare's own daily limit is reached, the API pauses and the pages say so.
The daily limits end at 00:00 UTC. The size limit ends only when data is deleted. On a free account there is no bill: requests fail instead.
If you move the account to a paid plan, this is no longer true.
