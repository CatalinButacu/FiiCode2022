# Primăria Demo (FiiCode 2022, Web and Mobile round)

A platform where citizens report problems to their town hall. Report. Vote. Solve.
It is a personal project and not an official service of any town hall.

## [Open the live demo](https://town-square.butacu-catalin.workers.dev)

A guest can try both applications without a password: the citizen app and the
[town hall panel](https://town-square.butacu-catalin.workers.dev/admin.html).

- **2022:** a team of two, Paul and Catalin, built the sign up screen and the menu bar.
- **2026:** those screens were kept, and the rest of the contest brief (`readme.pdf`) was built behind them.

## What the brief asked, and what works

- Citizens: sign up, residence approval, posts with up to 3 photos in a carousel, votes,
  threaded comments, favourites, sorting by votes or date.
- Town hall: a general admin who names one admin for each place, registration requests,
  moderators, all posts, post status, a list of work in progress or done, reports.
- Not included: video, and documents as proof of residence. The citizen declares a street
  and the town admin approves it.

## Stack

React and Vite for the pages. One Cloudflare Worker for the API. Cloudflare D1 for the data.

## Free plan guard

The site turns read-only at 70,000 rows written in one day, or at 400 MB of data.
When Cloudflare's own daily limit is reached, the API pauses and the pages say so.
The daily limits end at 00:00 UTC. The size limit ends only when data is deleted. On a free account there is no bill: requests fail instead.
If you move the account to a paid plan, this is no longer true.
