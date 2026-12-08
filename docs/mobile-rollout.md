# Same-domain mobile release and rollback

This is a release procedure, not evidence that a deployment has happened.
The mobile UI remains in `FindAny/ghfind-mobile`; Web source stays unchanged.
The hub composes four exact releases and deploys a separate `ghfind-mobile`
Worker. `ghfind-router` owns `ghfind.com`; API routes and OAuth callbacks retain
their existing owners and data. No new domain or database is required.

## Prerequisites and release scope

- The operator needs Write on `FindAny/ghfind`. The release App must have read
  access to `ghfind-mobile`, and the mobile repo must receive the same release
  App ID/private-key configuration as the other private component callers.
- Continue using the existing protected `Production` credentials and account
  `8f19bebe359e4ec1a24c68c5f49c1584`. Do not put personal Cloudflare credentials
  into any repository or bypass the verified release pipeline.
- Set `Production` variable `PUBLIC_TURNSTILE_SITE_KEY` to the existing site key
  if it is not available as a plain-text binding on `ghfind-web`. This is a
  public key; **never** copy `TURNSTILE_SECRET_KEY` or OAuth secrets to mobile.
  SSR session reads forward the visitor cookie to the existing API binding.
- `GHFIND_MOBILE_MODE` in `Production` accepts `off` or `opt-in`, default `off`.
  Set `opt-in` for the first controlled rollout. Phone detection exists in the
  router but is intentionally not an option in the release tooling yet.
- Before tagging, compare each chosen component SHA to the currently deployed
  manifest and list all changes. In particular, a newer server release may
  include unrelated business changes or migrations. Do not select it just to
  obtain the router patch. Coordinate those changes separately or prepare a
  reviewed release from the production baseline. This patch adds **no** schema
  migrations, but the existing combined pipeline still applies approved
  migrations from the selected server release.

The baseline observed on 2026-12-08 was hub `v1.0.7`
(`9d7a6b506a7ea0747fd670f6253de7f852cf1fc0`), server `v1.0.25`
(`cacedbfc0b8082b2a98f206ae8983cc178231c5e`) and frontend `v1.0.22`
(`2d6a7007ff7b4bd0355e8bdd40015b491f6423c0`). This is source-manifest evidence,
not a live Cloudflare version inventory. Refresh it before executing a release.
The local server branch already contained HeartCert changes beyond that baseline.

## Bootstrap order

1. Give the release App access to mobile. Review the hub, server and mobile
   patches together; retain the current frontend release pin.
2. Make the new mobile source available on its `main`. Its new reusable CI
   caller requires the updated hub `component-ci.yml`; until then it cannot
   pass and must not be tagged as verified.
3. Make the server assembly exclusions available in a verified release before
   publishing the four-component hub release. Those exclusions keep the mobile
   copy out of the root pnpm importers, root lint and root Vitest collection.
   **A server tag dispatches composition automatically.** Resolve the server
   scope concern above before this step; do not use a tag as a CI experiment.
4. Merge the hub change, configure mobile `COMPOSE_PUBLIC_REF=main` temporarily,
   run mobile CI, then publish its first verified release. Hub main CI may use
   mobile main during this bootstrap; production requires all manifest pins.
5. Wait for hub CI to succeed, then publish its verified release. This triggers
   four-component composition. Remove the temporary `COMPOSE_PUBLIC_REF` once
   the new hub release is available. If manually composing, pin **all four**
   versions; do a `dry_run=true` first. Tags are permanent.

```sh
gh workflow run compose-release.yml -R FindAny/ghfind --ref main \
  -f ghfind=vHUB -f ghfind_server=vSERVER -f ghfind_frontend=vWEB \
  -f ghfind_mobile=vMOBILE -f dry_run=true
```

Replace placeholders with the reviewed `vX.Y.Z` releases; repeat without
`dry_run` only after the diff and pins are correct. No private source or bundle
is committed to the public deploy branch or uploaded to a public artifact.

## What deployment does

1. Assemble exact pins; run existing required CI plus mobile's production
   typecheck, lint, tests, build and asset-boundary checks.
2. Read Cloudflare's active router/mobile deployment IDs and traffic percentages
   **before any mutation**. Save only those IDs to the 30-day
   `mobile-rollback-<run-id>` artifact; no credentials or bindings are uploaded.
3. Resolve the public Turnstile key and build mobile. Existing shared backend
   deployment order remains; deploy mobile before adding its service binding.
4. Publish the router with mobile pages disabled and run existing Web/API smoke.
5. Set the selected mode and smoke-test `https://ghfind.com`: default Web,
   explicit desktop/mobile selection, no-store HTML, a real mobile JS asset,
   and anonymous `/api/me`. A Web fallback cannot count as mobile success.
6. If activation or mobile smoke fails, redeploy the same router with mode
   `off` and verify the disabled state. The run remains failed for inspection.

New mobile JS/CSS uses `/_mobile/`. Shared root public assets must remain
byte-identical to Web; mobile-specific images/fonts go in `public/_mobile/`.
Variant HTML is private/no-store; verify no zone cache rule overrides this.
Disabling page selection retains the mobile asset and public result-JSON routes.

## Acceptance on the actual domain

- Open `https://ghfind.com/?frontend=mobile`: 303 removes the selector and sets
  a 30-day Secure/HttpOnly/SameSite=Lax preference. Default visitors stay on Web.
- Verify 390px light/dark layouts, bottom navigation, score flow, animated
  result modal, share-image download and an existing report; test an unsupported
  mobile page's Web fallback.
- Sign in using a real authorized account and confirm Web/mobile share the
  same session. Switch with the mobile menu's desktop link or
  `?frontend=web`; use `?frontend=auto` to clear the preference.
- Confirm API/OAuth routes stay on their original Worker and no requests load
  desktop `/_astro/` chunks inside a mobile HTML response. Inspect errors and
  request cost before expanding traffic. Automated smoke is anonymous and
  read-only; it does not prove OAuth, paid scans or image downloads work.

## Rollback

**First choice: disable mobile pages, retain resources.**

1. Set `Production` variable `GHFIND_MOBILE_MODE=off` so a subsequent combined
   release cannot re-enable it. If access to settings is delayed, run the
   emergency disable workflow first, then change the variable before releasing.
2. Run:

   ```sh
   gh workflow run disable-mobile-production.yml -R FindAny/ghfind --ref main
   ```

   It uses the tested, pinned deploy branch and the same production concurrency
   lock. It republishes **only the router**, preserving mobile resources.
   It does not redeploy the original Web/API, mutate data or undo user writes.
3. Check `/en` with `ghfind_frontend=mobile`: `X-Ghfind-Origin` must be `web`.
   Check a JS URL captured before rollback still returns 200 from `mobile`.
   Existing tabs are not forcibly refreshed; they may finish already-started
   API actions against the shared backend.

**If the router code itself is broken:** use the recorded pre-release Worker
version in Cloudflare's Deployments UI to restore `ghfind-router`. For a
single-version snapshot (100% traffic), an authorized operator can use:

```sh
pnpm --filter @ghfind/router exec wrangler rollback VERSION_UUID \
  --env production --message "rollback mobile rollout"
```

For a split deployment restore the recorded allocation, not an arbitrary UUID.
An old router may not know `/_mobile/`; prefer mode-off recovery when possible.
Do not delete the new mobile Worker or its assets during rollback. On the first
mobile release there is no older mobile version to restore. Do not reverse D1
migrations or shared business writes as part of a frontend rollback.

For full combined-release recovery, use [runbook.md](./runbook.md). A rollback
to a pre-mobile public release composes only the components in that release's
contract; never invent a mobile SHA for an old manifest.
