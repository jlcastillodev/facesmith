# Generation setup (not deployed)

The Worker fails closed until Turnstile and its secret are configured. Create a free Turnstile widget for the actual site hostname and localhost for development. Set its public site key as the GitHub Actions variable `PUBLIC_TURNSTILE_SITE_KEY`, and set `PUBLIC_FACESMITH_API_URL` to the Worker URL. Store the widget's secret as the Worker secret `TURNSTILE_SECRET`; never put it in the frontend or Git. Use separate test keys locally and do not use test keys in production. Update `ALLOWED_ORIGINS` in Wrangler if the actual site origin differs.

The Worker uses the Workers AI binding and a SQLite-backed Durable Object. It reserves a maximum of 100 generations per UTC day and five per visitor per UTC day. Failed model requests still consume a reservation; other applications can also consume the shared Workers AI allowance. The daily visitor hash uses the Turnstile secret and is deleted on the first request of the next UTC day. IP addresses are used for Turnstile validation and are not stored by the application.

Keep the account on Workers Free and review its billing and current platform limits before any future deployment. The quota is an application safeguard, not a billing guarantee if the account is upgraded or other services are enabled. The old `AI_API_TOKEN`, `AI_ACCOUNT_ID`, and `ORIGIN_ALLOW` instructions elsewhere in this repository describe the previous implementation and should not be used. Removing a stored secret does not revoke the underlying token.

Each request generates one JPEG. The list of prohibited references is a limited safeguard and does not guarantee legal clearance or detect all protected characters or likenesses. Review provider terms and generated images before use.
