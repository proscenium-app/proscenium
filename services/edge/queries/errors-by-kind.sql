-- SPDX-FileCopyrightText: 2026 Habiby LLC
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Bind ?1=start UTC day inclusive, ?2=end UTC day exclusive.
-- Each day's errors shown to writers, by version, track, code and the kind of
-- computer whose batch counted them (system, channel, chip, the system's
-- version): which build and system an error came from, so it is looked for
-- where it happens (docs/engineering/services-and-feedback.md#CHECKS-D102).
-- Counts, never people or copies, and nothing of what the error was about.
SELECT day, version, track, platform, channel, arch, os,
  json_extract(props, '$.code') AS code, SUM(count) AS shown
FROM usage_counts
WHERE event = 'error_shown' AND day >= ?1 AND day < ?2
GROUP BY day, version, track, platform, channel, arch, os, code
ORDER BY day, version DESC, code, platform, channel, os, arch;
