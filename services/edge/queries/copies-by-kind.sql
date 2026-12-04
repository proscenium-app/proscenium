-- SPDX-FileCopyrightText: 2026 Habiby LLC
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Bind ?1=a Monday, inclusive; ?2=the Monday after it, exclusive: one ISO week, UTC.
-- The week's active copies by version, track, system and channel: how many
-- copies of each kind of computer still ran a version from before a fix
-- (docs/engineering/services-and-feedback.md#CHECKS-D102). A copy sends one
-- `copy_active` of the period `week` the first time it runs in an ISO week
-- (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-86), under the version
-- it ran then, so the week's rows sum to its distinct copies; a window longer
-- than one week would count a copy once for each week. Copies, never people;
-- releases and published betas only, and only copies with usage reports on.
SELECT version, track, platform, channel, SUM(count) AS copies
FROM usage_counts
WHERE event = 'copy_active' AND json_extract(props, '$.period') = 'week'
  AND day >= ?1 AND day < ?2
GROUP BY version, track, platform, channel
ORDER BY version DESC, track, platform, channel;
