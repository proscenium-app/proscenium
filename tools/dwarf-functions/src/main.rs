// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Reads a dSYM, or a Mach-O file that carries DWARF, and prints as JSON what
//! the app's function table needs: for each Mach-O slice, every function's
//! address range (as an offset from the image's load address), its name, and
//! the source line of the physical function at each part of its code.
//!
//! Usage: `dwarf-functions <X.dSYM | Mach-O file>`
//!
//! The JSON goes to stdout and a one-line summary per slice to stderr. Any
//! error ends the run with a one-line message and a non-zero exit, so a build
//! never ships a table made from half a file.

use std::borrow::Cow;
use std::env;
use std::fmt::Write as _;
use std::fs;
use std::io::{self, BufWriter, Write};
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use gimli::{EndianSlice, RunTimeEndian};
use object::read::macho::{FatArch, MachOFatFile32, MachOFatFile64};
use object::{
    Architecture, FileKind, Object, ObjectSection, ObjectSegment, ObjectSymbol, SectionIndex,
    SymbolSection,
};

type Reader<'a> = EndianSlice<'a, RunTimeEndian>;
type Context<'a> = addr2line::Context<Reader<'a>>;

/// One Mach-O slice's table.
#[derive(Debug)]
struct Image {
    arch: &'static str,
    uuid: String,
    functions: Vec<Function>,
    mismatched_rows: usize,
}

/// One function as the JSON carries it.
#[derive(Debug, PartialEq)]
struct Function {
    /// Offset of the function's first byte from the `__TEXT` segment's vmaddr.
    start: u64,
    size: u64,
    /// None where the compiler or linker folded several functions into one
    /// copy: a frame there may belong to any of them.
    name: Option<String>,
    /// `(offset from start, line)`, sorted by offset, equal neighbours merged.
    lines: Vec<(u64, u32)>,
}

/// A function's address range in the slice's own address space, before its
/// lines are read.
#[derive(Debug, PartialEq)]
struct Span {
    address: u64,
    end: u64,
    name: Option<String>,
}

/// Where a slice's code is.
struct Layout {
    text_vmaddr: u64,
    text_index: SectionIndex,
    text_range: Range<u64>,
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if args.len() != 1 {
        eprintln!("usage: dwarf-functions <X.dSYM | Mach-O file with DWARF>");
        return ExitCode::from(2);
    }
    match run(Path::new(&args[0])) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("dwarf-functions: {}", message.replace(['\n', '\r'], " "));
            ExitCode::FAILURE
        }
    }
}

fn run(path: &Path) -> Result<(), String> {
    let images = read_images(path)?;
    for image in &images {
        eprintln!("{}", summary(image));
    }
    let stdout = io::stdout();
    let mut out = BufWriter::new(stdout.lock());
    write_json(&mut out, &images)
        .and_then(|()| out.flush())
        .map_err(|e| format!("writing the JSON: {e}"))
}

fn summary(image: &Image) -> String {
    let shared = image.functions.iter().filter(|f| f.name.is_none()).count();
    let rows: usize = image.functions.iter().map(|f| f.lines.len()).sum();
    format!(
        "{} {}: {} functions, {} shared, {} line rows, {} rows dropped for a mismatch",
        image.arch,
        image.uuid,
        image.functions.len(),
        shared,
        rows,
        image.mismatched_rows
    )
}

/// Reads every slice of the file at `path`, or of the DWARF file inside the
/// dSYM bundle at `path`.
fn read_images(path: &Path) -> Result<Vec<Image>, String> {
    let file = dwarf_file(path)?;
    let data = fs::read(&file).map_err(|e| format!("{}: {e}", file.display()))?;
    macho_slices(&data)?.into_iter().map(read_slice).collect()
}

/// A dSYM bundle keeps its one DWARF file in `Contents/Resources/DWARF`; any
/// other path is taken to be the Mach-O file itself.
fn dwarf_file(path: &Path) -> Result<PathBuf, String> {
    if !path.is_dir() {
        return Ok(path.to_path_buf());
    }
    let dir = path.join("Contents").join("Resources").join("DWARF");
    let entries = fs::read_dir(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("{}: {e}", dir.display()))?;
        let hidden = entry.file_name().to_string_lossy().starts_with('.');
        let is_file = entry
            .file_type()
            .map_err(|e| format!("{}: {e}", entry.path().display()))?
            .is_file();
        if is_file && !hidden {
            files.push(entry.path());
        }
    }
    match files.len() {
        1 => Ok(files.remove(0)),
        0 => Err(format!("no DWARF file in {}", dir.display())),
        n => Err(format!("{n} files in {}, expected one", dir.display())),
    }
}

/// A universal file holds one Mach-O per architecture; a thin one is its own
/// only slice.
fn macho_slices(data: &[u8]) -> Result<Vec<&[u8]>, String> {
    let kind = FileKind::parse(data).map_err(|e| format!("not an object file: {e}"))?;
    match kind {
        FileKind::MachO32 | FileKind::MachO64 => Ok(vec![data]),
        FileKind::MachOFat32 => {
            let fat = MachOFatFile32::parse(data).map_err(|e| format!("universal file: {e}"))?;
            fat_slices(fat.arches(), data)
        }
        FileKind::MachOFat64 => {
            let fat = MachOFatFile64::parse(data).map_err(|e| format!("universal file: {e}"))?;
            fat_slices(fat.arches(), data)
        }
        other => Err(format!("not a Mach-O file or dSYM ({other:?})")),
    }
}

fn fat_slices<'a, A: FatArch>(arches: &[A], data: &'a [u8]) -> Result<Vec<&'a [u8]>, String> {
    arches
        .iter()
        .map(|arch| arch.data(data).map_err(|e| format!("universal file: {e}")))
        .collect()
}

fn read_slice(data: &[u8]) -> Result<Image, String> {
    let file = object::File::parse(data).map_err(|e| format!("reading a Mach-O slice: {e}"))?;
    let arch = match file.architecture() {
        Architecture::Aarch64 => "arm64",
        Architecture::X86_64 => "x86_64",
        other => return Err(format!("unsupported architecture {other:?}")),
    };
    let uuid = match file.mach_uuid().map_err(|e| format!("{arch}: {e}"))? {
        Some(bytes) => bytes.iter().fold(String::new(), |mut hex, byte| {
            let _ = write!(hex, "{byte:02x}");
            hex
        }),
        None => return Err(format!("the {arch} slice has no LC_UUID")),
    };
    // Without a line table every function would ship with no lines, which
    // says the build lost its debug info rather than that the code has none.
    let has_lines = file
        .section_by_name(".debug_line")
        .is_some_and(|section| section.size() > 0);
    if !has_lines {
        return Err(format!("the {arch} slice ({uuid}) has no DWARF line table"));
    }
    let layout = layout(&file).map_err(|e| format!("{arch}: {e}"))?;
    let spans = function_spans(text_symbols(&file, &layout), layout.text_range.end);
    let ctx = dwarf_context(&file).map_err(|e| format!("{arch}: {e}"))?;

    let mut functions = Vec::with_capacity(spans.len());
    let mut mismatched_rows = 0;
    for span in spans {
        let lines = match &span.name {
            Some(name) => physical_lines(&ctx, &span, name, &mut mismatched_rows)
                .map_err(|e| format!("{arch}: {e}"))?,
            None => Vec::new(),
        };
        let start = span
            .address
            .checked_sub(layout.text_vmaddr)
            .ok_or_else(|| format!("{arch}: a function lies below __TEXT"))?;
        functions.push(Function {
            start,
            size: span.end - span.address,
            name: span.name,
            lines,
        });
    }
    Ok(Image {
        arch,
        uuid,
        functions,
        mismatched_rows,
    })
}

fn layout(file: &object::File) -> Result<Layout, String> {
    let text_vmaddr = file
        .segments()
        .find(|segment| matches!(segment.name(), Ok(Some("__TEXT"))))
        .map(|segment| segment.address())
        .ok_or("no __TEXT segment")?;
    let text = file
        .sections()
        .find(|section| {
            matches!(section.segment_name(), Ok(Some("__TEXT")))
                && matches!(section.name(), Ok("__text"))
        })
        .ok_or("no __TEXT,__text section")?;
    let start = text.address();
    Ok(Layout {
        text_vmaddr,
        text_index: text.index(),
        text_range: start..start.saturating_add(text.size()),
    })
}

/// Defined symbols inside `__TEXT,__text`, as `(address, name)`. The symbol
/// table names functions even when the DWARF holds only bare names, and a
/// dSYM keeps a copy of it after the shipped binary is stripped.
fn text_symbols(file: &object::File, layout: &Layout) -> Vec<(u64, String)> {
    file.symbols()
        .filter(|symbol| {
            symbol.is_definition()
                && symbol.section() == SymbolSection::Section(layout.text_index)
                && layout.text_range.contains(&symbol.address())
        })
        .filter_map(|symbol| {
            let raw = String::from_utf8_lossy(symbol.name_bytes().ok()?);
            if is_private_label(&raw) {
                None
            } else {
                Some((symbol.address(), symbol_name(&raw)))
            }
        })
        .collect()
}

/// Mach-O marks assembler-temporary labels with `L` (`Lloh0`, `LBB0_1`) and
/// linker-private ones with `l` (`ltmp0`, `l_anon...`). Every name a source
/// language gives a function carries a leading underscore or a bracket
/// instead, so these mark places inside or between functions, never a
/// function: `ltmp0` sits on the first byte of `__text` and would otherwise
/// look like a second name for the first real function there.
fn is_private_label(raw: &str) -> bool {
    raw.is_empty() || raw.starts_with('L') || raw.starts_with('l')
}

/// Groups symbols by address into spans. Each span ends where the next one
/// starts, and the last at the end of `__text`. Several different names at one
/// address mean folded code, which gets no name.
fn function_spans(mut symbols: Vec<(u64, String)>, text_end: u64) -> Vec<Span> {
    symbols.sort();
    symbols.dedup();
    let groups: Vec<&[(u64, String)]> = symbols.chunk_by(|a, b| a.0 == b.0).collect();
    groups
        .iter()
        .enumerate()
        .map(|(i, group)| Span {
            address: group[0].0,
            end: groups.get(i + 1).map_or(text_end, |next| next[0].0),
            // After the dedup above, a group of two or more has distinct names.
            name: (group.len() == 1).then(|| group[0].1.clone()),
        })
        .collect()
}

/// The name a symbol table entry stands for: one leading underscore (the
/// Mach-O prefix) dropped, then demangled.
fn symbol_name(raw: &str) -> String {
    demangle(raw.strip_prefix('_').unwrap_or(raw))
}

/// Demangles a Rust name in the alternate form, which leaves out the
/// `::h<hash>` that differs between builds and means nothing to a reader.
/// Any other name comes back as it is.
fn demangle(name: &str) -> String {
    let demangled = format!("{:#}", rustc_demangle::demangle(strip_llvm_suffix(name)));
    strip_clone_suffix(&demangled).to_string()
}

/// LLVM names a copy of a function it made for one use after the function,
/// with a suffix (`parse_path.specialized.1`, `.cold.1`, `.constprop.0`). The
/// copy is that function's code, which its DWARF names without the suffix.
/// A Rust path holds no `.` of its own, so only these are taken off.
fn strip_clone_suffix(name: &str) -> &str {
    const KINDS: [&str; 6] = [
        "specialized",
        "cold",
        "constprop",
        "isra",
        "part",
        "lto_priv",
    ];
    let mut name = name;
    loop {
        let Some(at) = name.rfind('.') else {
            return name;
        };
        let (head, tail) = (&name[..at], &name[at + 1..]);
        let stripped = if !tail.is_empty() && tail.bytes().all(|b| b.is_ascii_digit()) {
            // `.specialized.1`: a kind, then its number.
            head.rfind('.')
                .filter(|dot| KINDS.contains(&&head[dot + 1..]))
                .map(|dot| &head[..dot])
        } else if KINDS.contains(&tail) {
            Some(head)
        } else {
            None
        };
        match stripped {
            Some(rest) if !rest.is_empty() => name = rest,
            _ => return name,
        }
    }
}

/// ThinLTO renames promoted local functions `<name>.llvm.<digits>`; the
/// suffix is not part of the function's name.
fn strip_llvm_suffix(name: &str) -> &str {
    match name.rfind(".llvm.") {
        Some(at) => {
            let digits = &name[at + ".llvm.".len()..];
            if !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) {
                &name[..at]
            } else {
                name
            }
        }
        None => name,
    }
}

fn dwarf_context<'a>(file: &object::File<'a>) -> Result<Context<'a>, String> {
    let endian = if file.is_little_endian() {
        RunTimeEndian::Little
    } else {
        RunTimeEndian::Big
    };
    let load = |id: gimli::SectionId| -> Result<Reader<'a>, String> {
        let bytes: &'a [u8] = match file.section_by_name(id.name()) {
            None => &[],
            // A dSYM's sections are never compressed, and the crate is built
            // without decompression: a compressed one is refused here.
            Some(section) => match section.uncompressed_data() {
                Ok(Cow::Borrowed(bytes)) => bytes,
                Ok(Cow::Owned(_)) => return Err(format!("{} is compressed", id.name())),
                Err(e) => return Err(format!("reading {}: {e}", id.name())),
            },
        };
        Ok(EndianSlice::new(bytes, endian))
    };
    let dwarf = gimli::Dwarf::load(load)?;
    addr2line::Context::from_dwarf(dwarf).map_err(|e| format!("reading DWARF: {e}"))
}

/// What one line-table row contributes to a function's lines.
#[derive(Debug, PartialEq)]
enum Row {
    Line(u32),
    /// The DWARF names a different function here than the symbol table does.
    Mismatch,
    /// No line can be told for this row.
    Unknown,
}

/// The physical function's own line at each line-table row inside the span.
fn physical_lines(
    ctx: &Context,
    span: &Span,
    name: &str,
    mismatched: &mut usize,
) -> Result<Vec<(u64, u32)>, String> {
    let mut rows = Vec::new();
    let ranges = ctx
        .find_location_range(span.address, span.end)
        .map_err(|e| format!("reading the line table: {e}"))?;
    for (address, length, location) in ranges {
        // The first row may begin before the span and run into it; it then
        // counts from the span's first byte.
        if length == 0 || address.saturating_add(length) <= span.address || address >= span.end {
            continue;
        }
        let probe = address.max(span.address);
        match physical_line(ctx, probe, location.line, name)? {
            Row::Line(line) => rows.push((probe - span.address, line)),
            Row::Mismatch => *mismatched += 1,
            Row::Unknown => {}
        }
    }
    Ok(merge_rows(rows))
}

/// The line of the outermost frame at `probe`. For code inlined from
/// elsewhere that is the call site in the physical function, which is the
/// line a reader of that function's frame needs; the innermost frame's line
/// would belong to the inlined function's own source instead.
fn physical_line(
    ctx: &Context,
    probe: u64,
    row_line: Option<u32>,
    name: &str,
) -> Result<Row, String> {
    let dwarf_error = |e: gimli::Error| format!("reading frames at {probe:#x}: {e}");
    let mut frames = ctx
        .find_frames(probe)
        .skip_all_loads()
        .map_err(dwarf_error)?;
    let mut count = 0;
    let mut outermost = None;
    while let Some(frame) = frames.next().map_err(dwarf_error)? {
        count += 1;
        outermost = Some(frame);
    }
    // No frames at all: nothing says whether the row's line is this
    // function's own or an inlined one's.
    let Some(frame) = outermost else {
        return Ok(Row::Unknown);
    };
    let line = match &frame.function {
        Some(function) => {
            let raw = function.raw_name().map_err(dwarf_error)?;
            if !same_function(&raw, name) {
                return Ok(Row::Mismatch);
            }
            frame.location.as_ref().and_then(|location| location.line)
        }
        // A lone frame with no function is the line table's row and nothing
        // more: no DWARF function covers the address, so the row's own line
        // is the best there is.
        None if count == 1 => row_line,
        None => frame.location.as_ref().and_then(|location| location.line),
    };
    Ok(match line {
        Some(line) if line != 0 => Row::Line(line),
        _ => Row::Unknown,
    })
}

/// Sorts rows by offset, keeps the first of any rows at one offset, and
/// merges neighbours on the same line, since a reader looks up the last
/// entry at or before an offset.
fn merge_rows(mut rows: Vec<(u64, u32)>) -> Vec<(u64, u32)> {
    rows.sort_by_key(|row| row.0);
    rows.dedup_by_key(|row| row.0);
    rows.dedup_by_key(|row| row.1);
    rows
}

/// Whether the DWARF's name for the physical function is the symbol's
/// function. A linkage name demangles to the symbol's own name. Debug info
/// kept to line tables records only a bare name (`outer`, `next<usize>`,
/// `{closure#0}`), which can be held only against the last segment of the
/// symbol's path, generic arguments left out.
fn same_function(dwarf_raw: &str, symbol_name: &str) -> bool {
    let dwarf_name = demangle(dwarf_raw);
    // Code the compiler makes itself, such as the machine outliner's
    // `OUTLINED_FUNCTION_<n>`, carries the Mach-O underscore in its DWARF name
    // too.
    if dwarf_name == symbol_name || self::symbol_name(dwarf_raw) == symbol_name {
        return true;
    }
    // A full Rust name that differs is a different function.
    if rustc_demangle::try_demangle(strip_llvm_suffix(dwarf_raw)).is_ok() {
        return false;
    }
    let (dwarf_leaf, symbol_leaf) = (leaf(&dwarf_name), leaf(symbol_name));
    dwarf_leaf == symbol_leaf
        || (symbol_leaf == "{closure}" && CLOSURE_KINDS.contains(&dwarf_leaf.as_str()))
}

/// The bodies the compiler makes a closure of. The legacy mangling writes
/// every one `{{closure}}`, where the DWARF says which it is: an async fn's
/// body is `{async_fn#0}` there, an async block `{async_block#0}`. Most of
/// the app's commands are async, and their lines were all dropped until a
/// symbol's `{{closure}}` was held to take any of these (52,459 rows of one
/// test build, 51,479 of them async).
const CLOSURE_KINDS: [&str; 9] = [
    "{closure}",
    "{async_block}",
    "{async_fn}",
    "{async_closure}",
    "{coroutine}",
    "{gen_block}",
    "{gen_fn}",
    "{async_gen_block}",
    "{async_gen_fn}",
];

/// The last segment of a path without its generic arguments. A segment in
/// braces is reduced to its kind, since the legacy mangling writes a closure
/// `{{closure}}` where the DWARF and the newer mangling write `{closure#0}`.
/// A shim is named for the function it wraps, which is the name its DWARF
/// carries.
fn leaf(name: &str) -> String {
    let path = strip_generic_args(strip_clone_suffix(name));
    let mut segment = last_segment(path);
    // The newer mangling gives a shim a segment of its own after the
    // function's (`call_once::{shim:vtable#0}`).
    if segment.starts_with("{shim") {
        let head = &path[..path.len() - segment.len()];
        let head = head.strip_suffix("::").unwrap_or(head);
        if !head.is_empty() {
            segment = last_segment(strip_generic_args(head));
        }
    }
    // The legacy mangling appends it to the function's segment
    // (`call_once{{vtable.shim}}`).
    if !segment.starts_with('{') {
        if let Some(at) = segment.find("{{") {
            segment = &segment[..at];
        }
    }
    match segment.strip_prefix('{') {
        Some(inner) => {
            let kind: String = inner
                .trim_start_matches('{')
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                .collect();
            format!("{{{kind}}}")
        }
        None => segment.to_string(),
    }
}

/// Drops a trailing `<...>`, with the `::` of a turbofish before it.
fn strip_generic_args(name: &str) -> &str {
    if !name.ends_with('>') {
        return name;
    }
    let bytes = name.as_bytes();
    let mut depth = 0usize;
    for i in (0..bytes.len()).rev() {
        match bytes[i] {
            b'>' if i == 0 || bytes[i - 1] != b'-' => depth += 1,
            b'<' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    let head = &name[..i];
                    let head = head.strip_suffix("::").unwrap_or(head);
                    return if head.is_empty() { name } else { head };
                }
            }
            _ => {}
        }
    }
    name
}

/// The part after the last `::` outside angle brackets.
fn last_segment(path: &str) -> &str {
    let bytes = path.as_bytes();
    let mut depth = 0usize;
    let mut start = 0;
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'<' => depth += 1,
            b'>' if i == 0 || bytes[i - 1] != b'-' => depth = depth.saturating_sub(1),
            b':' if depth == 0 && bytes.get(i + 1) == Some(&b':') => {
                start = i + 2;
                i += 1;
            }
            _ => {}
        }
        i += 1;
    }
    &path[start..]
}

/// Writes the images as one JSON document, a function to a line.
fn write_json<W: Write>(out: &mut W, images: &[Image]) -> io::Result<()> {
    out.write_all(b"{\"images\":[")?;
    for (i, image) in images.iter().enumerate() {
        if i > 0 {
            out.write_all(b",")?;
        }
        write!(
            out,
            "\n{{\"arch\":{},\"uuid\":{},\"functions\":[",
            json_string(image.arch),
            json_string(&image.uuid)
        )?;
        for (j, function) in image.functions.iter().enumerate() {
            if j > 0 {
                out.write_all(b",")?;
            }
            write!(
                out,
                "\n{{\"start\":{},\"size\":{},\"name\":",
                function.start, function.size
            )?;
            match &function.name {
                Some(name) => out.write_all(json_string(name).as_bytes())?,
                None => out.write_all(b"null")?,
            }
            out.write_all(b",\"lines\":[")?;
            for (k, (offset, line)) in function.lines.iter().enumerate() {
                if k > 0 {
                    out.write_all(b",")?;
                }
                write!(out, "[{offset},{line}]")?;
            }
            out.write_all(b"]}")?;
        }
        out.write_all(b"]}")?;
    }
    out.write_all(b"]}\n")
}

/// A JSON string literal. Quotes, backslashes and control characters are
/// escaped; U+2028 and U+2029 are too, so the output is also safe to embed in
/// JavaScript source. Everything else is written as UTF-8.
fn json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 || c as u32 == 0x2028 || c as u32 == 0x2029 => {
                out.push('\\');
                out.push('u');
                let _ = write!(out, "{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clone_suffixes_are_taken_off_and_nothing_else() {
        assert_eq!(
            strip_clone_suffix("a::parse_path.specialized.1"),
            "a::parse_path"
        );
        assert_eq!(strip_clone_suffix("a::f.cold.1"), "a::f");
        assert_eq!(strip_clone_suffix("a::f.constprop.0.isra.0"), "a::f");
        assert_eq!(strip_clone_suffix("a::f.cold"), "a::f");
        assert_eq!(strip_clone_suffix("a::f.other.1"), "a::f.other.1");
        assert_eq!(strip_clone_suffix("a::f.1"), "a::f.1");
        assert_eq!(strip_clone_suffix(".cold.1"), ".cold.1");
        assert_eq!(strip_clone_suffix("a::f"), "a::f");
        assert_eq!(
            symbol_name("__ZN7fixture5outer17h9b1e74d629619b30E.specialized.1"),
            "fixture::outer"
        );
    }

    #[test]
    fn symbol_names_drop_the_prefix_and_the_hash() {
        assert_eq!(
            symbol_name("__ZN7fixture5outer17h9b1e74d629619b30E"),
            "fixture::outer"
        );
        assert_eq!(
            symbol_name("__ZN7fixture5outer17h9b1e74d629619b30E.llvm.1234567890"),
            "fixture::outer"
        );
        assert_eq!(
            symbol_name("__RNvXsd_NtNtCs6sq8b9ugfBC_4core5alloc6layoutNtB5_11LayoutErrorNtNtB9_3fmt5Debug3fmt"),
            "<core::alloc::layout::LayoutError as core::fmt::Debug>::fmt"
        );
        assert_eq!(
            symbol_name(
                "__ZN3std2rt10lang_start28_$u7b$$u7b$closure$u7d$$u7d$17h340e6de15a4e27c4E"
            ),
            "std::rt::lang_start::{{closure}}"
        );
        // Names from other languages keep everything but the Mach-O prefix.
        assert_eq!(symbol_name("_main"), "main");
        assert_eq!(symbol_name("__foo"), "_foo");
        assert_eq!(symbol_name("-[Foo bar:]"), "-[Foo bar:]");
        assert_eq!(symbol_name("_$s4main3fooyyF"), "$s4main3fooyyF");
    }

    #[test]
    fn only_a_digits_llvm_suffix_is_stripped() {
        assert_eq!(strip_llvm_suffix("_foo.llvm.42"), "_foo");
        assert_eq!(strip_llvm_suffix("_foo.llvm."), "_foo.llvm.");
        assert_eq!(strip_llvm_suffix("_foo.llvm.4x2"), "_foo.llvm.4x2");
        assert_eq!(strip_llvm_suffix("_foo.cold.1"), "_foo.cold.1");
    }

    #[test]
    fn private_labels_are_not_functions() {
        for label in ["ltmp0", "ltmp12", "l_anon.abc.3", "Lloh0", "LBB0_1", ""] {
            assert!(is_private_label(label), "{label}");
        }
        for name in [
            "_main",
            "__ZN7fixture5outer17hE",
            "-[Foo bar]",
            "+[Foo new]",
        ] {
            assert!(!is_private_label(name), "{name}");
        }
    }

    #[test]
    fn spans_end_at_the_next_address_and_fold_shared_code() {
        let symbols = vec![
            (0x300, "c".to_string()),
            (0x100, "a".to_string()),
            (0x200, "twin_b".to_string()),
            (0x200, "twin_a".to_string()),
            (0x100, "a".to_string()),
        ];
        assert_eq!(
            function_spans(symbols, 0x380),
            vec![
                Span {
                    address: 0x100,
                    end: 0x200,
                    name: Some("a".to_string())
                },
                Span {
                    address: 0x200,
                    end: 0x300,
                    name: None
                },
                Span {
                    address: 0x300,
                    end: 0x380,
                    name: Some("c".to_string())
                },
            ]
        );
        assert!(function_spans(Vec::new(), 0x380).is_empty());
    }

    #[test]
    fn rows_are_sorted_and_merged() {
        let rows = vec![(8, 12), (0, 10), (4, 10), (4, 11), (12, 12), (16, 10)];
        assert_eq!(merge_rows(rows), vec![(0, 10), (8, 12), (16, 10)]);
    }

    #[test]
    fn dwarf_names_are_held_against_the_symbol() {
        // A linkage name demangles to the symbol's own name.
        assert!(same_function(
            "_ZN7fixture5outer17h9b1e74d629619b30E",
            "fixture::outer"
        ));
        assert!(!same_function(
            "_ZN7fixture5other17h9b1e74d629619b30E",
            "fixture::outer"
        ));
        // A bare name is held against the last segment.
        assert!(same_function("outer", "fixture::outer"));
        assert!(!same_function("inner", "fixture::outer"));
        assert!(same_function(
            "next<usize>",
            "<core::ops::range::Range<usize> as core::iter::traits::iterator::Iterator>::next"
        ));
        assert!(same_function("min<usize>", "core::cmp::min::<usize>"));
        assert!(same_function(
            "drop_in_place<alloc::vec::Vec<u8, alloc::alloc::Global>>",
            "core::ptr::drop_in_place<alloc::vec::Vec<u8>>"
        ));
        assert!(same_function("{closure#0}", "fixture::main::{{closure}}"));
        assert!(same_function("{closure#1}", "fixture::main::{closure#0}"));
        assert!(!same_function("{closure#0}", "fixture::main"));
        // An async body is a closure to the legacy mangling, never a function.
        assert!(same_function("{async_fn#0}", "app::open::{{closure}}"));
        assert!(same_function(
            "{async_block#0}<tauri_runtime_wry::Wry<tauri::EventLoopMessage>, app::run::{closure#3}::{async_block_env#0}>",
            "tauri::ipc::InvokeResolver<R>::respond_async_serialized_inner::{{closure}}"
        ));
        assert!(!same_function("{async_fn#0}", "app::open"));
        assert!(!same_function("open", "app::open::{{closure}}"));
        // A copy LLVM made of a function is that function.
        assert!(same_function(
            "parse_path",
            "url::parser::Parser::parse_path.specialized.1"
        ));
        assert!(!same_function(
            "parse_host",
            "url::parser::Parser::parse_path.specialized.1"
        ));
        assert!(same_function(
            "call<fn() -> u8>",
            "<fn() -> u8 as fixture::Call>::call"
        ));
        // A shim's code is the function it wraps, in both manglings.
        assert!(same_function(
            "call_once<std::rt::lang_start::{closure_env#0}<()>, ()>",
            "core::ops::function::FnOnce::call_once{{vtable.shim}}"
        ));
        assert!(same_function(
            "call_once<fixture::F>",
            "<fixture::F as core::ops::function::FnOnce<()>>::call_once::{shim:vtable#0}"
        ));
        // Code the compiler makes keeps the Mach-O underscore in its DWARF.
        assert!(same_function("_OUTLINED_FUNCTION_7", "OUTLINED_FUNCTION_7"));
        assert!(!same_function(
            "_OUTLINED_FUNCTION_7",
            "OUTLINED_FUNCTION_8"
        ));
        // Names from other languages compare whole.
        assert!(same_function("main", "main"));
        assert!(same_function("-[Foo bar:]", "-[Foo bar:]"));
    }

    #[test]
    fn json_strings_are_escaped() {
        assert_eq!(json_string("plain"), "\"plain\"");
        assert_eq!(json_string("a\"b\\c"), "\"a\\\"b\\\\c\"");
        assert_eq!(json_string("a\nb\rc\td"), "\"a\\nb\\rc\\td\"");
        let control = format!("a{}b{}c", char::from(1u8), char::from(0x1fu8));
        let backslash = '\\';
        assert_eq!(
            json_string(&control),
            format!("\"a{backslash}u0001b{backslash}u001fc\"")
        );
        let separators: String = [0x2028u32, 0x2029]
            .iter()
            .map(|&code| char::from_u32(code).unwrap())
            .collect();
        assert_eq!(
            json_string(&separators),
            format!("\"{backslash}u2028{backslash}u2029\"")
        );
        assert_eq!(json_string("<T as Trait>::f é"), "\"<T as Trait>::f é\"");
    }

    #[test]
    fn json_document_shape() {
        let images = vec![Image {
            arch: "arm64",
            uuid: "00112233445566778899aabbccddeeff".to_string(),
            functions: vec![
                Function {
                    start: 16,
                    size: 8,
                    name: Some("a::b".to_string()),
                    lines: vec![(0, 3), (4, 5)],
                },
                Function {
                    start: 24,
                    size: 4,
                    name: None,
                    lines: Vec::new(),
                },
            ],
            mismatched_rows: 0,
        }];
        let mut out = Vec::new();
        write_json(&mut out, &images).unwrap();
        assert_eq!(
            String::from_utf8(out).unwrap(),
            "{\"images\":[\n{\"arch\":\"arm64\",\"uuid\":\"00112233445566778899aabbccddeeff\",\"functions\":[\
             \n{\"start\":16,\"size\":8,\"name\":\"a::b\",\"lines\":[[0,3],[4,5]]},\
             \n{\"start\":24,\"size\":4,\"name\":null,\"lines\":[]}]}]}\n"
        );
        let mut empty = Vec::new();
        write_json(&mut empty, &[]).unwrap();
        assert_eq!(empty, b"{\"images\":[]}\n");
    }
}

/// Builds a small program with rustc and reads its dSYM, so the tests see
/// what the compiler and dsymutil really write rather than a hand-made file.
#[cfg(all(test, target_os = "macos"))]
mod fixture_tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::process::Command;

    const FIXTURE: &str = r#"// A small program whose debug info the tests read.

#[inline(always)]
fn helper(x: u64) -> u64 {
    x.wrapping_mul(0x9E37_79B9_7F4A_7C15).rotate_left(17) ^ (x >> 7) // HELPER_BODY
}

#[inline(never)]
fn outer(x: u64) -> u64 {
    let a = x.wrapping_add(3);
    let b = helper(a); // CALL_SITE
    b ^ a.rotate_right(5)
}

// Identical bodies, exported so the compiler may keep one copy under both
// names, which is the shared code the table must leave unnamed.
#[inline(never)]
#[no_mangle]
pub extern "C" fn twin_a(x: u64) -> u64 {
    let mut h = x;
    for i in 0..(x % 11) {
        h = h.rotate_left(5) ^ i.wrapping_mul(31);
    }
    h
}

#[inline(never)]
#[no_mangle]
pub extern "C" fn twin_b(x: u64) -> u64 {
    let mut h = x;
    for i in 0..(x % 11) {
        h = h.rotate_left(5) ^ i.wrapping_mul(31);
    }
    h
}

fn main() {
    let x = std::hint::black_box(5u64);
    let r = std::hint::black_box(outer(x))
        ^ twin_a(std::hint::black_box(x))
        ^ twin_b(std::hint::black_box(x + 1));
    println!("{}", std::hint::black_box(r));
}
"#;

    fn marker_line(marker: &str) -> u32 {
        let found: Vec<usize> = FIXTURE
            .lines()
            .enumerate()
            .filter(|(_, line)| line.contains(marker))
            .map(|(i, _)| i + 1)
            .collect();
        assert_eq!(found.len(), 1, "marker {marker} must appear once");
        found[0] as u32
    }

    fn scratch_dir(label: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!(
            "dwarf-functions-test-{}-{label}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn rustc() -> Command {
        Command::new(env::var_os("RUSTC").unwrap_or_else(|| "rustc".into()))
    }

    /// Whether the standard library for `target` is installed.
    fn has_target(target: &str) -> bool {
        let output = rustc().args(["--print", "sysroot"]).output().unwrap();
        let sysroot = String::from_utf8(output.stdout).unwrap();
        Path::new(sysroot.trim())
            .join("lib/rustlib")
            .join(target)
            .join("lib")
            .is_dir()
    }

    /// Compiles the fixture into `dir` and returns its dSYM bundle.
    fn build_fixture(dir: &Path, target: Option<&str>) -> PathBuf {
        let source = dir.join("fixture.rs");
        fs::write(&source, FIXTURE).unwrap();
        let mut command = rustc();
        command.args([
            "--edition",
            "2021",
            "-C",
            "opt-level=2",
            "-C",
            "debuginfo=line-tables-only",
            "-C",
            "split-debuginfo=packed",
        ]);
        if let Some(target) = target {
            command.args(["--target", target]);
        }
        let status = command
            .arg("-o")
            .arg(dir.join("fixture"))
            .arg(&source)
            .status()
            .expect("rustc runs");
        assert!(status.success(), "rustc built the fixture");
        let dsym = dir.join("fixture.dSYM");
        assert!(
            dsym.is_dir(),
            "rustc ran dsymutil and wrote {}",
            dsym.display()
        );
        dsym
    }

    /// The invariants every table holds, whatever the code.
    fn assert_well_formed(image: &Image) {
        assert_eq!(image.uuid.len(), 32);
        assert!(image
            .uuid
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
        assert!(!image.functions.is_empty());
        for pair in image.functions.windows(2) {
            assert!(pair[0].start + pair[0].size <= pair[1].start, "{pair:?}");
        }
        for function in &image.functions {
            assert!(function.size > 0, "{function:?}");
            if function.name.is_none() {
                assert!(function.lines.is_empty(), "{function:?}");
            }
            for pair in function.lines.windows(2) {
                assert!(pair[0].0 < pair[1].0, "{function:?}");
                assert_ne!(pair[0].1, pair[1].1, "{function:?}");
            }
            for &(offset, line) in &function.lines {
                assert!(offset < function.size, "{function:?}");
                assert!(line > 0, "{function:?}");
            }
        }
    }

    /// The inlined helper's code is reported at its call site in `outer`,
    /// never at the helper's own line.
    fn assert_outer_lines(image: &Image) {
        let call_site = marker_line("// CALL_SITE");
        let helper_body = marker_line("// HELPER_BODY");
        let outer = image
            .functions
            .iter()
            .find(|f| f.name.as_deref() == Some("fixture::outer"))
            .unwrap_or_else(|| panic!("{} has fixture::outer", image.arch));
        let lines: Vec<u32> = outer.lines.iter().map(|&(_, line)| line).collect();
        assert!(
            lines.contains(&call_site),
            "{}: outer's lines {lines:?} include the call site {call_site}",
            image.arch
        );
        assert!(
            !lines.contains(&helper_body),
            "{}: outer's lines {lines:?} never name the helper's line {helper_body}",
            image.arch
        );
    }

    /// Every address the symbol table gives two different names is shipped
    /// unnamed and without lines. Returns how many such addresses there were.
    fn assert_shared_code_unnamed(dsym: &Path, image: &Image) -> usize {
        let data = fs::read(dwarf_file(dsym).unwrap()).unwrap();
        let file = object::File::parse(&*data).unwrap();
        let layout = layout(&file).unwrap();
        let mut names: BTreeMap<u64, Vec<String>> = BTreeMap::new();
        for (address, name) in text_symbols(&file, &layout) {
            let at = names.entry(address).or_default();
            if !at.contains(&name) {
                at.push(name);
            }
        }
        let mut shared = 0;
        for (address, at) in names.iter().filter(|(_, at)| at.len() > 1) {
            shared += 1;
            let start = address - layout.text_vmaddr;
            let function = image
                .functions
                .iter()
                .find(|f| f.start == start)
                .unwrap_or_else(|| panic!("a function at {start:#x}"));
            assert_eq!(function.name, None, "{at:?} share {start:#x}");
            assert!(function.lines.is_empty());
        }
        shared
    }

    #[test]
    fn reads_the_fixture_dsym() {
        let dir = scratch_dir("thin");
        let dsym = build_fixture(&dir, None);
        let images = read_images(&dsym).unwrap();
        assert_eq!(images.len(), 1);
        let image = &images[0];
        let host = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x86_64"
        };
        assert_eq!(image.arch, host);
        assert_well_formed(image);
        assert_outer_lines(image);
        let shared = assert_shared_code_unnamed(&dsym, image);
        let twins: Vec<&Function> = image
            .functions
            .iter()
            .filter(|f| matches!(f.name.as_deref(), Some("twin_a" | "twin_b")))
            .collect();
        eprintln!(
            "fixture: {} ({} addresses with several names, {} twins named apart)",
            summary(image),
            shared,
            twins.len()
        );

        // The same path to the DWARF file inside the bundle reads the same.
        let inner = read_images(&dwarf_file(&dsym).unwrap()).unwrap();
        assert_eq!(inner[0].functions, image.functions);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_binary_without_dwarf_is_refused() {
        let dir = scratch_dir("no-dwarf");
        build_fixture(&dir, None);
        // With packed split debug info the executable keeps only a debug map;
        // its DWARF is in the dSYM.
        let error = read_images(&dir.join("fixture")).unwrap_err();
        assert!(error.contains("no DWARF line table"), "{error}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_both_slices_of_a_universal_dsym() {
        let targets = ["aarch64-apple-darwin", "x86_64-apple-darwin"];
        if let Some(missing) = targets.iter().find(|target| !has_target(target)) {
            eprintln!("skipped: the {missing} standard library is not installed");
            return;
        }
        let dir = scratch_dir("universal");
        let mut slices = Vec::new();
        for target in targets {
            let target_dir = dir.join(target);
            fs::create_dir_all(&target_dir).unwrap();
            let dsym = build_fixture(&target_dir, Some(target));
            slices.push(dwarf_file(&dsym).unwrap());
        }
        let bundle = dir.join("fixture.dSYM");
        let dwarf_dir = bundle.join("Contents/Resources/DWARF");
        fs::create_dir_all(&dwarf_dir).unwrap();
        let status = Command::new("lipo")
            .arg("-create")
            .args(&slices)
            .arg("-output")
            .arg(dwarf_dir.join("fixture"))
            .status()
            .expect("lipo runs");
        assert!(status.success(), "lipo joined the slices");

        let images = read_images(&bundle).unwrap();
        let mut arches: Vec<&str> = images.iter().map(|image| image.arch).collect();
        arches.sort();
        assert_eq!(arches, ["arm64", "x86_64"]);
        assert_ne!(images[0].uuid, images[1].uuid);
        for slice in &slices {
            // Each slice reads inside the universal file as it does alone.
            let alone = read_images(slice).unwrap();
            assert_eq!(alone.len(), 1);
            let image = images
                .iter()
                .find(|image| image.arch == alone[0].arch)
                .unwrap();
            assert_eq!(image.uuid, alone[0].uuid);
            assert_eq!(image.functions, alone[0].functions);
            assert_well_formed(image);
            assert_outer_lines(image);
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
