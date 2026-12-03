-- SPDX-FileCopyrightText: 2026 Habiby LLC
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Every answer the Worker gives a crash report, counted by its UTC day, the
-- HTTP status answered and a reason from a closed set
-- (docs/engineering/services-and-feedback.md#SERV-292). A refused report left
-- no trace before; now it is a row. Nothing of the copy is held: no version,
-- system or address.
CREATE TABLE crash_answers (
  day TEXT NOT NULL, answer INTEGER NOT NULL, reason TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (day, answer, reason)
) WITHOUT ROWID;
