# Application feedback analytics

Admin Console → Analytics → Student Discovery shows current self-reported application outcomes by opportunity and open availability reports. The snapshot is separate from the time-window discovery telemetry. Applied share is applied divided by all explicit current outcomes, not external clicks or employer-confirmed submissions. Saved-only records are excluded.

Only authorized analytics requests read projected fields from a consistent read-only transaction. Canonical records are joined to ownership-checked sidecars; deletion tombstones and malformed/legacy records are excluded. Both nonzero outcome cells must have at least five accounts, and reason cohorts require five distinct accounts. No raw student identities, notes or individual outcomes are returned. This is a small-cohort privacy control, not a formal differential privacy guarantee.

Confirmed open Broken link and Expired opportunity reports are deduplicated by account per listing and reason. Independent reports increase moderation priority; no report automatically changes publication state. Moderators still verify the exact official vacancy and explicitly resolve each report.

Launch-scale scans are bounded to 1,000 tracker records, 1,000 detail records, and 250 open report records (one extra row detects overflow). Tracker rates are withheld if incomplete. Partial report counts are lower bounds. The included catalogue may be bounded as well. At higher volume, plan materialized privacy-safe aggregates rather than unbounded queries. No migration or hosted worker is required.
