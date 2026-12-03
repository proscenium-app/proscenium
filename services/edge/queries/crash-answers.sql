-- SPDX-FileCopyrightText: 2026 Habiby LLC
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Bind ?1=start UTC day inclusive, ?2=end UTC day exclusive.
-- Every answer the Worker gave a crash report, by day, the status answered and
-- the reason (docs/engineering/services-and-feedback.md#SERV-292): a refused
-- report is seen, and the `forwarded` ones compare with what Sentry received.
-- Counts of answers, never of copies: the table holds no version, system or
-- address.
SELECT day, answer, reason, count
FROM crash_answers
WHERE day >= ?1 AND day < ?2
ORDER BY day, answer, reason;
