# Private forecast history

The main data refresh and FPL dashboard do not need a history service. Capture is off unless a private archive has been provisioned, and the Actions workflow is also off unless an operator enables it. Existing forecasts cannot establish what was known at an earlier deadline. Do not backfill them.

## Operator prerequisites

- Run Node 24 with synchronized time, using a dedicated, limited account and persistent private storage. Set `FK_HISTORY_DIR` to an existing absolute directory outside the checkout, public/web roots and the system temporary directory. On Unix the directory must be owned by that account with no group or public access, such as mode 0700. On Windows the ACL must allow only the runner account and the platform's administrative/system principals. The commands check permissions and fail closed without changing them.
- If using GitHub Actions, dedicate a self-hosted runner with the `fk-history` label, expose the archive path through its service environment, and protect the runner against jobs from untrusted branches and forks. The workflow only dispatches on the protected default branch with `FK_HISTORY_ENABLED=1`. The capture runs on a manual dispatch or at minute 17 UTC each hour. The checkout has read-only permissions and does not persist credentials. Nothing is uploaded or committed.
- A trusted system scheduler can invoke the same capture command in the checkout. Before relying on the service, verify timing, permissions, restart behavior and persistent disk separately. Schedules can run late or miss a deadline. Do not widen the cutoff to compensate.

## Private commands

```sh
npm run history:capture
npm run history:score
```

Capture admits fresh observed forecasts only during the 48 hours before the current verified deadline. It retains written versions, retries idempotently and declines anything at or after cutoff. The workflow schedules capture only; scoring can be run separately after checked outcomes are available. Scoring reads the dated immutable records, recomputes after official corrections and writes only a validated derived `summary.json`. Never serve or upload the archive itself, scratch files, capture records or evaluation inputs. Records from seasons older than the current and preceding season are counted for review, not deleted automatically.

On the same host, the app can read its private aggregate using the configured history directory. If verified by the operator on a separate host, set server-only `FK_ACCURACY_SUMMARY_URL` to a fixed HTTPS aggregate endpoint. The reader will not follow redirects and accepts only the bounded, validated schema. Do not expose the raw archive or place keys in that URL. The browser receives only render fields, not archive files or provenance digests. Missing or unreadable aggregates leave Accuracy waiting. No deployment, live runner registration or schedule activation is part of this local candidate.

A manager's tracked transfer ideas stay in IndexedDB on that device. They are not archived by this runner, not a transfer execution and not a site-wide accuracy measure. Local fixtures validate behavior; they do not establish real-world forecast accuracy.
