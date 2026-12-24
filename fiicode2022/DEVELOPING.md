# For developers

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
