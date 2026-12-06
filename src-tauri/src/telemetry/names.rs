// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! The name table: every function of this build's own executable, where its
//! code lies, its name and its lines, made from the build's own debug tables
//! as it was built and shipped with the executable (scripts/name-table.mjs,
//! docs/engineering/frame-names.md). A release build names a frame of its own
//! code from the table and from nothing else
//! (docs/app/keeping-work/privacy-and-telemetry.md#PRIV-109).
//!
//! The table names the image it was made from by the id the linker gave it: a
//! Windows executable's CodeView GUID and age, a Mac's or an iPad's `LC_UUID`.
//! A table of another build, or none, names nothing. Where code two functions
//! share lies, the table names neither. Of each function it holds its name and
//! its lines alone, never a file's name.
//!
//! Read once, at the first frame named, and never with a panic: the reader runs
//! inside the panic hook, so every read is checked, and a table it cannot read
//! whole is no table.

use std::sync::OnceLock;

/// The table's file: beside the executable, or in a Mac app's Resources.
pub const FILE: &str = "proscenium.names";
const MAGIC: &[u8; 8] = b"PNAMES\x01\n";

/// An image's identity: 16 bytes and, on Windows, the age of its database.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Id {
    pub bytes: [u8; 16],
    pub age: u32,
}

#[derive(Debug)]
struct Function {
    start: u64,
    end: u64,
    /// The name's index + 1; 0 where code two functions share lies.
    name: u32,
    /// Where its lines begin in the table's bytes, and how many.
    lines_at: usize,
    lines: u32,
}

/// One image's functions, as its table holds them.
#[derive(Debug)]
pub struct Table {
    bytes: Vec<u8>,
    names: Vec<(usize, usize)>,
    functions: Vec<Function>,
}

/// What the table says of a place in the image: the function there, unless
/// two share its code, and its line there, where it has one.
#[derive(Debug, PartialEq, Eq)]
pub struct Named<'a> {
    pub function: Option<&'a str>,
    pub line: Option<u32>,
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
    end: usize,
}

impl Reader<'_> {
    fn byte(&mut self) -> Option<u8> {
        if self.at >= self.end {
            return None;
        }
        let b = *self.bytes.get(self.at)?;
        self.at += 1;
        Some(b)
    }
    /// An unsigned LEB128 number.
    fn uv(&mut self) -> Option<u64> {
        let mut n = 0u64;
        for shift in (0..64).step_by(7) {
            let b = self.byte()?;
            n |= u64::from(b & 0x7f).checked_shl(shift)?;
            if b & 0x80 == 0 {
                return Some(n);
            }
        }
        None
    }
    /// A signed number, zigzagged into an unsigned one.
    fn sv(&mut self) -> Option<i64> {
        let z = self.uv()?;
        let half = i64::try_from(z >> 1).ok()?;
        Some(if z & 1 == 1 { -half - 1 } else { half })
    }
    fn count(&mut self) -> Option<usize> {
        usize::try_from(self.uv()?).ok()
    }
    fn u32_le(&mut self) -> Option<u32> {
        let b = self.take(4)?;
        Some(u32::from_le_bytes(
            self.bytes.get(b..b + 4)?.try_into().ok()?,
        ))
    }
    /// Steps over `n` bytes, and says where they began.
    fn take(&mut self, n: usize) -> Option<usize> {
        let start = self.at;
        let end = start.checked_add(n)?;
        if end > self.end {
            return None;
        }
        self.at = end;
        Some(start)
    }
}

/// The image of `id` in a table's bytes, or None: none of its images is this
/// build's, or the bytes are not a table it can read whole.
pub fn decode(bytes: Vec<u8>, id: Id) -> Option<Table> {
    if bytes.get(..8)? != MAGIC {
        return None;
    }
    let mut r = Reader {
        bytes: &bytes,
        at: 8,
        end: bytes.len(),
    };
    let images = r.u32_le()?;
    for _ in 0..images {
        let own = r.take(16)?;
        let age = r.u32_le()?;
        let length = usize::try_from(r.u32_le()?).ok()?;
        let body = r.take(length)?;
        if bytes.get(own..own + 16)? == id.bytes && age == id.age {
            let end = body + length;
            return body_of(bytes, body, end);
        }
    }
    None
}

fn body_of(bytes: Vec<u8>, at: usize, end: usize) -> Option<Table> {
    let mut r = Reader {
        bytes: &bytes,
        at,
        end,
    };
    let count = r.count()?;
    let mut names = Vec::with_capacity(count.min(end - at));
    for _ in 0..count {
        let length = r.count()?;
        let at = r.take(length)?;
        std::str::from_utf8(bytes.get(at..at + length)?).ok()?;
        names.push((at, length));
    }
    let count = r.count()?;
    let mut functions: Vec<Function> = Vec::with_capacity(count.min(end - at));
    let mut start = 0u64;
    for _ in 0..count {
        let delta = r.uv()?;
        // Each function begins after the one before it.
        if !functions.is_empty() && delta == 0 {
            return None;
        }
        start = start.checked_add(delta)?;
        let end = start.checked_add(r.uv()?)?;
        let name = u32::try_from(r.uv()?).ok()?;
        if usize::try_from(name).ok()? > names.len() {
            return None;
        }
        let lines = u32::try_from(r.uv()?).ok()?;
        let lines_at = r.at;
        for _ in 0..lines {
            r.uv()?;
            r.sv()?;
        }
        functions.push(Function {
            start,
            end,
            name,
            lines_at,
            lines,
        });
    }
    if r.at != end {
        return None;
    }
    Some(Table {
        bytes,
        names,
        functions,
    })
}

impl Table {
    /// The function at `offset` from where the image is loaded, and its line
    /// there; None where no function of the table lies.
    pub fn at(&self, offset: u64) -> Option<Named<'_>> {
        let i = self.functions.partition_point(|f| f.start <= offset);
        let f = self.functions.get(i.checked_sub(1)?)?;
        if offset >= f.end {
            return None;
        }
        let function = match usize::try_from(f.name).ok()? {
            0 => None,
            n => {
                let (at, length) = *self.names.get(n - 1)?;
                std::str::from_utf8(self.bytes.get(at..at + length)?).ok()
            }
        };
        let within = offset - f.start;
        let mut r = Reader {
            bytes: &self.bytes,
            at: f.lines_at,
            end: self.bytes.len(),
        };
        let (mut off, mut line, mut found) = (0u64, 0i64, None);
        for _ in 0..f.lines {
            off = off.checked_add(r.uv()?)?;
            line = line.checked_add(r.sv()?)?;
            if off > within {
                break;
            }
            found = u32::try_from(line).ok().filter(|l| *l > 0);
        }
        Some(Named {
            function,
            line: found,
        })
    }
}

/// This build's own table, read once; None where it carries none of its own.
pub fn table() -> Option<&'static Table> {
    static TABLE: OnceLock<Option<Table>> = OnceLock::new();
    TABLE
        .get_or_init(|| {
            let image = own::image()?;
            decode(std::fs::read(own::table_path()?).ok()?, image.id)
        })
        .as_ref()
}

/// Where this build's own image is loaded, how far it reaches, and its id.
pub struct Image {
    pub base: usize,
    pub span: usize,
    pub id: Id,
}

/// The offset in this build's own image of a frame's instruction, or None for
/// a frame of another image. The address a frame holds is the one after its
/// call, so it is taken one byte back, as every symbolizer takes it, and a
/// call at a function's very end is not named after the function after it.
pub fn offset(ip: usize, module_base: Option<usize>) -> Option<u64> {
    let image = own::image()?;
    within(image, ip, module_base)
}

fn within(image: &Image, ip: usize, module_base: Option<usize>) -> Option<u64> {
    if module_base.is_some_and(|base| base != image.base) {
        return None;
    }
    let offset = ip.checked_sub(image.base)?.checked_sub(1)?;
    if offset >= image.span {
        return None;
    }
    u64::try_from(offset).ok()
}

#[cfg(windows)]
mod own {
    use super::{Id, Image, FILE};
    use std::path::PathBuf;
    use std::sync::OnceLock;

    pub fn table_path() -> Option<PathBuf> {
        Some(std::env::current_exe().ok()?.with_file_name(FILE))
    }

    /// The executable as Windows loaded it: its base, its size, and its
    /// CodeView record's GUID and age.
    pub fn image() -> Option<&'static Image> {
        static IMAGE: OnceLock<Option<Image>> = OnceLock::new();
        IMAGE.get_or_init(read).as_ref()
    }

    fn read() -> Option<Image> {
        use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
        // SAFETY: a null name asks for this process's own executable, which
        // stays loaded for as long as the process runs.
        let base = unsafe { GetModuleHandleW(std::ptr::null()) } as usize;
        if base == 0 {
            return None;
        }
        // The headers lie in the image's first page, which is always mapped.
        let headers = Mapped { base, size: 0x1000 };
        if headers.u16(0)? != 0x5a4d {
            return None;
        }
        let pe = usize::try_from(headers.u32(0x3c)?).ok()?;
        if headers.u32(pe)? != 0x0000_4550 {
            return None;
        }
        let optional = pe + 24;
        let plus = headers.u16(optional)? == 0x20b;
        let span = usize::try_from(headers.u32(optional + 56)?).ok()?;
        // The data directories' count and the directories, whose seventh is
        // the debug directory's.
        let (count_at, directories) = if plus {
            (optional + 108, optional + 112)
        } else {
            (optional + 92, optional + 96)
        };
        if headers.u32(count_at)? <= 6 {
            return None;
        }
        let debug = usize::try_from(headers.u32(directories + 6 * 8)?).ok()?;
        let size = usize::try_from(headers.u32(directories + 6 * 8 + 4)?).ok()?;
        let image = Mapped { base, size: span };
        let mut entry = debug;
        while entry.checked_add(28)? <= debug.checked_add(size)? {
            // A CodeView entry, whose record is loaded where it says.
            let record = usize::try_from(image.u32(entry + 20)?).ok()?;
            let codeview = image.u32(entry + 12)? == 2;
            if codeview && image.bytes(record, 4).is_some_and(|b| b == b"RSDS") {
                let mut bytes = [0u8; 16];
                bytes.copy_from_slice(image.bytes(record + 4, 16)?);
                let age = image.u32(record + 20)?;
                return Some(Image {
                    base,
                    span,
                    id: Id { bytes, age },
                });
            }
            entry += 28;
        }
        None
    }

    /// The loaded image's bytes, read only within the size it was mapped at.
    struct Mapped {
        base: usize,
        size: usize,
    }

    impl Mapped {
        fn bytes(&self, at: usize, len: usize) -> Option<&'static [u8]> {
            if at.checked_add(len)? > self.size {
                return None;
            }
            // SAFETY: Windows maps the whole image, `size` bytes from `base`,
            // and keeps it mapped while the process runs; this reads inside it.
            Some(unsafe { std::slice::from_raw_parts((self.base + at) as *const u8, len) })
        }
        fn u16(&self, at: usize) -> Option<u16> {
            Some(u16::from_le_bytes(self.bytes(at, 2)?.try_into().ok()?))
        }
        fn u32(&self, at: usize) -> Option<u32> {
            Some(u32::from_le_bytes(self.bytes(at, 4)?.try_into().ok()?))
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod own {
    use super::{Id, Image, FILE};
    use std::path::PathBuf;
    use std::sync::OnceLock;

    /// In a Mac's app, Contents/Resources; in an iPad's, beside the executable.
    pub fn table_path() -> Option<PathBuf> {
        let exe = std::env::current_exe().ok()?;
        if cfg!(target_os = "macos") {
            Some(exe.parent()?.parent()?.join("Resources").join(FILE))
        } else {
            Some(exe.with_file_name(FILE))
        }
    }

    /// The image this code is part of, where dyld loaded it: its Mach-O
    /// header, its `__TEXT` segment's size, and its `LC_UUID`.
    pub fn image() -> Option<&'static Image> {
        static IMAGE: OnceLock<Option<Image>> = OnceLock::new();
        IMAGE.get_or_init(read).as_ref()
    }

    const MH_MAGIC_64: u32 = 0xfeed_facf;
    const LC_SEGMENT_64: u32 = 0x19;
    const LC_UUID: u32 = 0x1b;
    const HEADER: usize = 32;

    fn read() -> Option<Image> {
        let mut info = std::mem::MaybeUninit::<libc::Dl_info>::zeroed();
        // SAFETY: dladdr fills `info` for an address in a loaded image, here
        // this very function's, and touches nothing else.
        let found = unsafe { libc::dladdr(read as *const libc::c_void, info.as_mut_ptr()) };
        if found == 0 {
            return None;
        }
        // SAFETY: dladdr returned non-zero, so it filled `info`.
        let base = unsafe { info.assume_init() }.dli_fbase as usize;
        if base == 0 {
            return None;
        }
        let header = Mapped { base, size: HEADER };
        if header.u32(0)? != MH_MAGIC_64 {
            return None;
        }
        let count = header.u32(16)?;
        let size = usize::try_from(header.u32(20)?).ok()?;
        let commands = Mapped {
            base,
            size: HEADER.checked_add(size)?,
        };
        let (mut at, mut span, mut uuid) = (HEADER, None, None);
        for _ in 0..count {
            let command = commands.u32(at)?;
            let length = usize::try_from(commands.u32(at + 4)?).ok()?;
            if length < 8 {
                return None;
            }
            if command == LC_UUID {
                let mut bytes = [0u8; 16];
                bytes.copy_from_slice(commands.bytes(at + 8, 16)?);
                uuid = Some(bytes);
            } else if command == LC_SEGMENT_64
                && commands.bytes(at + 8, 16)? == b"__TEXT\0\0\0\0\0\0\0\0\0\0"
            {
                span = usize::try_from(commands.u64(at + 32)?).ok();
            }
            at = at.checked_add(length)?;
        }
        Some(Image {
            base,
            span: span?,
            id: Id {
                bytes: uuid?,
                age: 0,
            },
        })
    }

    /// The loaded image's header and load commands, read only within the size
    /// the header gives them.
    struct Mapped {
        base: usize,
        size: usize,
    }

    impl Mapped {
        fn bytes(&self, at: usize, len: usize) -> Option<&'static [u8]> {
            if at.checked_add(len)? > self.size {
                return None;
            }
            // SAFETY: dyld maps an image's header and load commands, `size`
            // bytes from `base`, and keeps them while the image is loaded; this
            // image is the app's own and is never unloaded.
            Some(unsafe { std::slice::from_raw_parts((self.base + at) as *const u8, len) })
        }
        fn u32(&self, at: usize) -> Option<u32> {
            Some(u32::from_le_bytes(self.bytes(at, 4)?.try_into().ok()?))
        }
        fn u64(&self, at: usize) -> Option<u64> {
            Some(u64::from_le_bytes(self.bytes(at, 8)?.try_into().ok()?))
        }
    }
}

#[cfg(not(any(windows, target_os = "macos", target_os = "ios")))]
mod own {
    pub fn table_path() -> Option<std::path::PathBuf> {
        None
    }
    pub fn image() -> Option<&'static super::Image> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: Id = Id {
        bytes: [7; 16],
        age: 3,
    };

    fn uv(mut n: u64, out: &mut Vec<u8>) {
        loop {
            let byte = (n & 0x7f) as u8;
            n >>= 7;
            if n == 0 {
                out.push(byte);
                return;
            }
            out.push(byte | 0x80);
        }
    }

    fn sv(n: i64, out: &mut Vec<u8>) {
        uv(
            if n < 0 {
                (-2 * n - 1) as u64
            } else {
                (2 * n) as u64
            },
            out,
        );
    }

    /// A table of one image, as scripts/name-table.mjs writes one: a function
    /// at 0x1000 of 0x40 bytes with its lines, one at 0x1040 two share, and
    /// one at 0x2000 with no lines.
    fn table_bytes(id: Id) -> Vec<u8> {
        let mut body = Vec::new();
        uv(2, &mut body);
        for name in ["proscenium_lib::telemetry::crash::name_check", "app::other"] {
            uv(name.len() as u64, &mut body);
            body.extend_from_slice(name.as_bytes());
        }
        uv(3, &mut body);
        // name_check: lines 240 at 0, 244 at 0x10, 243 at 0x20.
        uv(0x1000, &mut body);
        uv(0x40, &mut body);
        uv(1, &mut body);
        uv(3, &mut body);
        for (off, line) in [(0, 240), (0x10, 4), (0x10, -1)] {
            uv(off, &mut body);
            sv(line, &mut body);
        }
        // Code two functions share: no name, no lines.
        uv(0x40, &mut body);
        uv(0x20, &mut body);
        uv(0, &mut body);
        uv(0, &mut body);
        // app::other, no lines.
        uv(0x2000 - 0x1040, &mut body);
        uv(0x10, &mut body);
        uv(2, &mut body);
        uv(0, &mut body);
        let mut bytes = MAGIC.to_vec();
        bytes.extend_from_slice(&2u32.to_le_bytes());
        // Another build's image first, empty.
        bytes.extend_from_slice(&[9; 16]);
        bytes.extend_from_slice(&0u32.to_le_bytes());
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&[0, 0]);
        bytes.extend_from_slice(&id.bytes);
        bytes.extend_from_slice(&id.age.to_le_bytes());
        bytes.extend_from_slice(&(body.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&body);
        bytes
    }

    /// The same table as scripts/name-table.mjs writes it, from the
    /// functions its own test gives (scripts/name-table.test.ts `WRITTEN`).
    const WRITTEN: &str = "504e414d4553010a02000000090909090909090909090909090909090000000002000000000007070707070707070707070707070707030000004f000000022c70726f7363656e69756d5f6c69623a3a74656c656d657472793a3a63726173683a3a6e616d655f636865636b0a6170703a3a6f7468657203802040010300e0031008100140200000c01f100200";

    #[test]
    fn the_table_read_is_the_table_the_build_writes() {
        let bytes: Vec<u8> = (0..WRITTEN.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&WRITTEN[i..i + 2], 16).unwrap())
            .collect();
        assert_eq!(table_bytes(ID), bytes);
    }

    #[test]
    fn a_table_names_a_function_and_its_line_where_its_code_lies() {
        let table = decode(table_bytes(ID), ID).expect("this build's image");
        let own = Some("proscenium_lib::telemetry::crash::name_check");
        assert_eq!(
            table.at(0x1000).unwrap(),
            Named {
                function: own,
                line: Some(240)
            }
        );
        assert_eq!(table.at(0x100f).unwrap().line, Some(240));
        assert_eq!(table.at(0x1010).unwrap().line, Some(244));
        assert_eq!(
            table.at(0x103f).unwrap(),
            Named {
                function: own,
                line: Some(243)
            }
        );
        // Code two functions share names neither.
        assert_eq!(
            table.at(0x1040).unwrap(),
            Named {
                function: None,
                line: None
            }
        );
        // Between functions, before the first, and after the last: nothing.
        assert!(table.at(0x1060).is_none());
        assert!(table.at(0xfff).is_none());
        assert!(table.at(0x2010).is_none());
        assert_eq!(
            table.at(0x2000).unwrap(),
            Named {
                function: Some("app::other"),
                line: None
            }
        );
    }

    #[test]
    fn another_builds_table_names_nothing() {
        assert!(decode(
            table_bytes(ID),
            Id {
                bytes: [7; 16],
                age: 4
            }
        )
        .is_none());
        assert!(decode(
            table_bytes(ID),
            Id {
                bytes: [8; 16],
                age: 3
            }
        )
        .is_none());
    }

    #[test]
    fn a_table_cut_short_or_spoiled_anywhere_is_no_table_and_no_panic() {
        let whole = table_bytes(ID);
        for len in 0..whole.len() {
            assert!(decode(whole[..len].to_vec(), ID).is_none(), "cut at {len}");
        }
        for at in 0..whole.len() {
            for value in [0x00, 0x7f, 0x80, 0xff] {
                let mut spoiled = whole.clone();
                spoiled[at] = value;
                if let Some(table) = decode(spoiled, ID) {
                    for offset in (0..0x2100).step_by(7) {
                        let _ = table.at(offset);
                    }
                }
            }
        }
        let mut longer = whole.clone();
        longer.push(0);
        assert!(
            decode(longer, ID).is_some(),
            "bytes after the images are never read"
        );
    }

    #[test]
    fn only_a_frame_inside_the_image_has_an_offset_in_it() {
        let image = Image {
            base: 0x10_0000,
            span: 0x8000,
            id: ID,
        };
        assert_eq!(within(&image, 0x10_1001, None), Some(0x1000));
        assert_eq!(within(&image, 0x10_1001, Some(0x10_0000)), Some(0x1000));
        assert_eq!(within(&image, 0x10_1001, Some(0x20_0000)), None);
        assert_eq!(within(&image, 0x10_0000, None), None);
        assert_eq!(within(&image, 0xf_0000, None), None);
        assert_eq!(within(&image, 0x10_8001, None), None);
    }

    /// The app reads its own image as it is loaded: where it lies and its id.
    #[cfg(any(windows, target_os = "macos", target_os = "ios"))]
    #[test]
    fn the_app_finds_its_own_image() {
        let image = own::image().expect("the image this code is part of");
        assert_ne!(image.id.bytes, [0; 16]);
        let here = the_app_finds_its_own_image as *const () as usize;
        assert!(within(image, here + 1, None).is_some());
    }
}
