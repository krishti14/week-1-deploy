# Student Reset Kit

Student Reset Kit helps college students plan exam prep around their classes and shifts. The app creates a prioritized schedule through the OpenAI Responses API and stores the signed-in student's latest plan in Neon Postgres. A Plus upgrade raises the daily planning limit from 3 to 20 through Stripe Checkout.

## Deploy the Week 2 update

The existing Vercel project is `week-1-deploy`. Use its existing Neon database and `DATABASE_URL`. The app uses Express on Vercel and Node.js 22. The `vercel.json` file sets the framework preset.

1. Run `schema.sql` in the SQL Editor for the production branch of the connected Neon database. Alternatively, run `npm ci` then `npm run db:setup` with `DATABASE_URL` in a local `.env.local` file. Keep that file out of Git.
2. To create or reset the grade account, set `DEMO_PASSWORD` in the same local environment to the password from the assignment, then rerun `npm run db:setup`. The script creates `demo@demo.com` in Neon, grants Plus access, and revokes any prior demo sessions. A separate SQL setup file in the handoff package can also do this directly in the Neon SQL Editor without installing Node on the Mac.
3. In Vercel's Production environment variables, set `OPENAI_API_KEY`. The app uses `gpt-4.1-mini` by default and supports an `OPENAI_MODEL` override.
4. In a Stripe sandbox, create a one-time price for Student Reset Kit Plus. Set `STRIPE_SECRET_KEY` and `STRIPE_PRICE_ID` in Vercel. Create a webhook destination for `https://week-1-deploy.vercel.app/api/stripe/webhook` subscribed to `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Set its signing secret as `STRIPE_WEBHOOK_SECRET`. The app grants Plus only after Stripe confirms payment and the webhook signature passes verification.
5. Push the update to `main` to deploy to Vercel, or redeploy if you saved the Production variables after pushing. The standard Vercel production domain is used for Stripe redirects. Set `APP_URL` only if the project uses another canonical origin or when testing a local checkout.

Secrets belong in Vercel or the ignored `.env.local`, never in Git or the Canvas document. Use a separate test account for sandbox checkout. For Week 4, configure a live Stripe price, live webhook and production secrets, then use a fresh account for the live payment.

## Verify before your Canvas upload

- On the live site in a private browser window, sign up, log out, log in again, create an AI plan, revise it, and check that the result survives a refresh.
- Sign in to the grader account through the regular login page. It should immediately show Plus access and allow plan generation. This shared account does not persist plans between visits so each grader starts fresh.
- From an ordinary account, complete a Stripe sandbox checkout and verify that it shows Plus after the payment confirmation.
- Sign up through the live site immediately before capturing the evidence. In the connected production Neon SQL Editor, run `SELECT email, created_at FROM users ORDER BY created_at DESC;` and capture the result grid showing several real app signups and the fresh row. The query leaves password hashes out of the screenshot.
- Paste that screenshot into the one-page Canvas document below the live Vercel and GitHub links.

## Run locally

Copy `.env.example` to `.env.local`, fill in the services you need to test, run `npm ci`, and then run `npm start`. The homepage can load before the database and external services are configured.
