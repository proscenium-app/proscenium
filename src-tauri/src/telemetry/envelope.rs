// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
//! Sentry SDK protocol types, with no SDK client or automatic integrations.
use super::{
    crash::CrashRecord,
    events::CrashKind,
    report::{Cause, ErrorRecord},
};
use sentry_types::protocol::v7::{
    Breadcrumb, Envelope, Event, Exception, Frame, Level, Stacktrace,
};

/// The largest envelope the app sends, as the Worker takes it.
const MAX_BYTES: usize = 64 * 1024;

fn midnight(at: &str) -> Option<chrono::DateTime<chrono::Utc>> {
    let at = chrono::DateTime::parse_from_rfc3339(at)
        .ok()?
        .with_timezone(&chrono::Utc);
    Some(at.date_naive().and_hms_opt(0, 0, 0)?.and_utc())
}

fn bytes_of(event: Event<'static>) -> Option<Vec<u8>> {
    let mut envelope = Envelope::new();
    envelope.add_item(event);
    let mut bytes = Vec::new();
    envelope.to_writer(&mut bytes).ok()?;
    (bytes.len() <= MAX_BYTES).then_some(bytes)
}

pub fn encode(record: &CrashRecord) -> Option<Vec<u8>> {
    if !record.valid() {
        return None;
    }
    let midnight = midnight(&record.at)?;
    let native = record.kind == CrashKind::RustPanic;
    let frames: Vec<_> = record
        .frames
        .iter()
        .map(|frame| Frame {
            module: Some(if native { "native" } else { "webview" }.into()),
            function: frame.function.clone(),
            lineno: frame.lineno,
            colno: frame.colno,
            package: frame.chunk.map(|c| c.to_string()),
            ..Default::default()
        })
        .collect();
    let event = Event {
        event_id: record.id.parse().ok()?,
        level: Level::Fatal,
        release: Some(record.version.clone().into()),
        platform: if native { "native" } else { "javascript" }.into(),
        timestamp: midnight.into(),
        tags: [
            ("app_platform".into(), super::platform().into()),
            ("arch".into(), record.arch.clone()),
            ("os".into(), record.os.clone()),
        ]
        .into(),
        exception: vec![Exception {
            ty: record.name.clone(),
            stacktrace: Stacktrace::from_frames_reversed(frames),
            ..Default::default()
        }]
        .into(),
        ..Default::default()
    };
    bytes_of(event)
}

/// A handled error (report.rs) as one SDK event at level `error`, Sentry's
/// default, which the SDK leaves unsaid
/// (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8). Its causes are
/// chained as Sentry chains exceptions, the native failure first and the
/// page's report of it last; the last carries the report's closed summary as
/// its value, which is what Sentry titles the issue with. Issues are grouped
/// by Sentry's own stack grouping and the code, so one code from one place is
/// one issue. The trail is the event's breadcrumbs, each at the report's own
/// day, with how many seconds before the report it was.
pub fn encode_error(record: &ErrorRecord) -> Option<Vec<u8>> {
    if !record.valid() {
        return None;
    }
    let midnight = midnight(&record.at)?;
    let cause = |cause: &Cause, module: &str| -> Option<Exception> {
        (!cause.frames.is_empty()).then(|| Exception {
            ty: cause.kind.clone(),
            stacktrace: Stacktrace::from_frames_reversed(
                cause
                    .frames
                    .iter()
                    .map(|frame| Frame {
                        module: Some(module.into()),
                        function: frame.function.clone(),
                        lineno: frame.lineno,
                        colno: frame.colno,
                        // A page frame's bundle file, by number: Sentry's
                        // field for what holds a frame's code.
                        package: frame.chunk.map(|c| c.to_string()),
                        ..Default::default()
                    })
                    .collect(),
            ),
            ..Default::default()
        })
    };
    let mut values: Vec<Exception> = [
        record.native.as_ref().and_then(|c| cause(c, "native")),
        record.page.as_ref().and_then(|c| cause(c, "webview")),
    ]
    .into_iter()
    .flatten()
    .collect();
    values.last_mut()?.value = Some(record.summary());
    let code = record.code.clone().unwrap_or_else(|| "none".into());
    let mut tags: std::collections::BTreeMap<String, String> = [
        ("app_platform", super::platform().to_string()),
        ("arch", record.arch.clone()),
        ("os", record.os.clone()),
        ("channel", record.channel.clone()),
        ("code", code.clone()),
        ("how", record.how.clone()),
        ("surface", record.surface.clone()),
        ("play", record.play.clone()),
        ("provider", record.provider.clone()),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v))
    .collect();
    for (key, value) in [
        ("command", record.command.clone()),
        ("step", record.step.clone()),
        ("io_kind", record.io_kind.clone()),
        ("os_error", record.os_error.map(|n| n.to_string())),
    ] {
        if let Some(value) = value {
            tags.insert(key.into(), value);
        }
    }
    let breadcrumbs: Vec<Breadcrumb> = record
        .trail
        .iter()
        .map(|crumb| Breadcrumb {
            timestamp: midnight.into(),
            category: Some(crumb.category.clone()),
            message: Some(crumb.message.clone()),
            data: [("before".to_string(), crumb.before.into())]
                .into_iter()
                .chain((crumb.times > 1).then(|| ("times".to_string(), crumb.times.into())))
                .collect(),
            ..Default::default()
        })
        .collect();
    let event = Event {
        event_id: record.id.parse().ok()?,
        level: Level::Error,
        release: Some(record.version.clone().into()),
        // The last cause sent is the page's when it has frames, and the
        // platform is the last cause's (services/edge/src/crashes.ts).
        platform: if record.page.as_ref().is_some_and(|c| !c.frames.is_empty()) {
            "javascript"
        } else {
            "native"
        }
        .into(),
        timestamp: midnight.into(),
        tags,
        fingerprint: vec!["{{ default }}".into(), code.into()].into(),
        exception: values.into(),
        breadcrumbs: breadcrumbs.into(),
        ..Default::default()
    };
    bytes_of(event)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_sdk_envelope_has_only_the_published_keys() {
        let mut record = super::super::crash::make_record(
            CrashKind::JsError,
            "TypeError",
            vec![super::super::crash::Frame {
                function: None,
                lineno: Some(1),
                colno: Some(234),
                chunk: None,
            }],
            "1.0.0",
            crate::telemetry::example::SENT,
            "aarch64",
            chrono::DateTime::parse_from_rfc3339("2026-09-18T12:34:56Z")
                .unwrap()
                .with_timezone(&chrono::Utc),
        );
        record.id = "f17cbfa4-3761-44e4-b4cf-ff6c2537960f".into();
        let raw = encode(&record).unwrap();
        let text = String::from_utf8(raw).unwrap();
        let lines: Vec<_> = text.lines().collect();
        assert_eq!(lines.len(), 3);
        let event: serde_json::Value = serde_json::from_str(lines[2]).unwrap();
        let keys: Vec<_> = event
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(
            keys,
            [
                "event_id",
                "exception",
                "level",
                "platform",
                "release",
                "tags",
                "timestamp"
            ]
        );
        assert_eq!(event["timestamp"].as_f64().unwrap() % 86400.0, 0.0);
        assert_eq!(
            event["exception"]["values"][0],
            serde_json::json!({"type":"TypeError", "stacktrace":{"frames":[{"module":"webview","lineno":1,"colno":234}]}})
        );
        let item: serde_json::Value = serde_json::from_str(lines[1]).unwrap();
        assert_eq!(
            item,
            serde_json::json!({"type":"event","length":lines[2].len()})
        );
        // Each system's real envelope, which the Worker's tests read.
        let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(if cfg!(windows) {
            "../services/edge/test/fixtures/crash.windows.envelope"
        } else {
            "../services/edge/test/fixtures/crash.envelope"
        });
        assert_eq!(
            std::fs::read_to_string(fixture).unwrap(),
            text,
            "the Worker tests consume the real SDK envelope"
        );
    }
    /// A handled error's envelope (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-D8):
    /// level `error`, the native cause chained before the page's report of
    /// it, the closed tags, the code in the fingerprint, and the trail as
    /// breadcrumbs at the report's day. The bytes are the Worker tests'
    /// fixture (`PROSCENIUM_WRITE_FIXTURES=1` writes it after a deliberate change).
    #[test]
    fn a_handled_error_envelope_has_only_the_published_keys() {
        use super::super::report::{Cause, Crumb, ErrorRecord};
        let record = ErrorRecord {
            id: "2c0a3f5e-8b1d-4e6f-9a7c-3d5e7f9b1c2d".into(),
            version: "1.1.3".into(),
            os: crate::telemetry::example::SENT.into(),
            arch: "x86_64".into(),
            channel: if cfg!(windows) {
                "download"
            } else {
                "developer-id"
            }
            .into(),
            at: "2026-12-03T15:04:05Z".into(),
            code: Some("E-PLAY-OPEN".into()),
            how: "shown".into(),
            native: Some(Cause {
                kind: "ResourceBusy".into(),
                frames: vec![
                    super::super::crash::Frame {
                        function: Some("proscenium_lib::vault::atomic_file::read_patiently".into()),
                        lineno: None,
                        colno: None,
                        chunk: None,
                    },
                    super::super::crash::Frame {
                        function: Some("proscenium_lib::vault_open::{{closure}}".into()),
                        lineno: None,
                        colno: None,
                        chunk: None,
                    },
                ],
            }),
            page: Some(Cause {
                kind: "CommandRefused".into(),
                frames: vec![super::super::crash::Frame {
                    function: None,
                    lineno: Some(1),
                    colno: Some(48213),
                    chunk: None,
                }],
            }),
            io_kind: Some("ResourceBusy".into()),
            os_error: Some(32),
            command: Some("vault_open".into()),
            step: Some("read".into()),
            surface: "plays".into(),
            play: "none".into(),
            provider: "onedrive".into(),
            trail: vec![
                Crumb {
                    category: "app".into(),
                    message: "launched".into(),
                    before: 12,
                    times: 1,
                },
                Crumb {
                    category: "command".into(),
                    message: "vault_open".into(),
                    before: 0,
                    times: 2,
                },
            ],
        };
        assert!(record.valid());
        let text = String::from_utf8(encode_error(&record).unwrap()).unwrap();
        let lines: Vec<_> = text.lines().collect();
        assert_eq!(lines.len(), 3);
        let event: serde_json::Value = serde_json::from_str(lines[2]).unwrap();
        let keys: Vec<_> = event
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(
            keys,
            [
                "breadcrumbs",
                "event_id",
                "exception",
                "fingerprint",
                "platform",
                "release",
                "tags",
                "timestamp"
            ]
        );
        // `error` is Sentry's default level, which the SDK leaves unsaid.
        assert!(event.get("level").is_none());
        assert_eq!(event["timestamp"].as_f64().unwrap() % 86400.0, 0.0);
        assert_eq!(
            event["fingerprint"],
            serde_json::json!(["{{ default }}", "E-PLAY-OPEN"])
        );
        let values = event["exception"]["values"].as_array().unwrap();
        assert_eq!(values[0]["type"], "ResourceBusy");
        assert_eq!(values[1]["type"], "CommandRefused");
        assert_eq!(
            values[1]["value"],
            "E-PLAY-OPEN · shown · vault_open · read · os error 32 (ResourceBusy)"
        );
        assert!(values[0].get("value").is_none());
        let crumbs = event["breadcrumbs"]["values"].as_array().unwrap();
        assert_eq!(
            crumbs[1],
            serde_json::json!({"timestamp": event["timestamp"], "category": "command", "message": "vault_open", "data": {"before": 0, "times": 2}})
        );
        for forbidden in [
            "\"user\"",
            "\"message\":\"/",
            "\"request\"",
            "\"contexts\"",
            "\"extra\"",
        ] {
            assert!(!text.contains(forbidden), "{forbidden}");
        }
        let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(if cfg!(windows) {
            "../services/edge/test/fixtures/error.windows.envelope"
        } else {
            "../services/edge/test/fixtures/error.envelope"
        });
        if std::env::var_os("PROSCENIUM_WRITE_FIXTURES").is_some() {
            std::fs::write(&fixture, &text).unwrap();
        }
        assert_eq!(
            std::fs::read_to_string(fixture).unwrap(),
            text,
            "the Worker tests consume the real SDK envelope"
        );
    }
}
