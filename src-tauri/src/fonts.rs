// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Fonts installed on the computer, for a format to set its script in
//! (docs/app/formatting/formats-and-layout.md#FMT-199,
//! docs/app/formatting/formats-and-layout.md#FMT-200).
//!
//! The computer's own font service lists and reads them: Core Text on a Mac,
//! DirectWrite on a PC. So a font a font manager activates is listed too, and
//! a sandboxed copy reads what the direct download reads. A face is read as
//! its tables (a Mac) or through the font service's own stream of its file (a
//! PC), never by a path, and comes back as one standalone font file, whatever
//! collection it was in.
//!
//! The iPad lists none: it offers the carried faces alone.
//!
//! Neither the list nor a family's name leaves the computer: no report or
//! diagnostics carries them, and no error here names a font.

use serde::Serialize;

/// An OpenType table's tag, as its four bytes.
pub type Tag = [u8; 4];

/// What the app needs to know of one face of a family, from its own tables.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FaceInfo {
    /// OS/2 usWeightClass: 400 regular, 700 bold.
    pub weight: u16,
    /// OS/2 usWidthClass: 5 is normal.
    pub width: u16,
    /// OS/2 fsSelection's italic or oblique bit.
    pub italic: bool,
    /// OS/2 fsType: what its licence lets a document do with it.
    pub fs_type: u16,
    /// Whether it has outlines (TrueType or CFF), not bitmaps alone.
    pub outlines: bool,
    /// Whether it is a variable font, whose styles are one file's instances.
    pub variable: bool,
    /// post isFixedPitch.
    pub monospace: bool,
}

fn be16(bytes: &[u8], at: usize) -> Option<u16> {
    let s = bytes.get(at..at.checked_add(2)?)?;
    Some(u16::from_be_bytes([s[0], s[1]]))
}

fn be32(bytes: &[u8], at: usize) -> Option<u32> {
    let s = bytes.get(at..at.checked_add(4)?)?;
    Some(u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

impl FaceInfo {
    #[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
    /// From a face's OS/2 and post tables, and which other tables it has. A
    /// face without an OS/2 table is taken as regular, normal and free to embed.
    pub fn from_tables(
        os2: Option<&[u8]>,
        post: Option<&[u8]>,
        has: impl Fn(&Tag) -> bool,
    ) -> Self {
        let os2 = os2.unwrap_or(&[]);
        let fs_selection = be16(os2, 62).unwrap_or(0);
        FaceInfo {
            weight: be16(os2, 4).unwrap_or(400),
            width: be16(os2, 6).unwrap_or(5),
            italic: fs_selection & 0x0201 != 0,
            fs_type: be16(os2, 8).unwrap_or(0),
            outlines: has(b"glyf") || has(b"CFF ") || has(b"CFF2"),
            variable: has(b"fvar"),
            monospace: post
                .and_then(|post| be32(post, 12))
                .is_some_and(|fixed| fixed != 0),
        }
    }
}

/// The four styles a script is set in, in the order `pick` answers them.
pub const STYLES: [&str; 4] = ["regular", "bold", "italic", "boldItalic"];

/// The face each style is set in, as an index into `faces`: of the style's
/// slant, the face whose weight is closest to the style's, among the faces of
/// normal width where the family has any. None where the family has no face
/// of that style; the page asks for the nearest style it has instead.
pub fn pick(faces: &[FaceInfo]) -> [Option<usize>; 4] {
    let any_normal = faces.iter().any(|face| face.width == 5);
    let best = |italic: bool, target: u16, lightest: u16, heaviest: u16| {
        faces
            .iter()
            .enumerate()
            .filter(|(_, face)| {
                face.italic == italic
                    && (lightest..=heaviest).contains(&face.weight)
                    && (!any_normal || face.width == 5)
            })
            .min_by_key(|(_, face)| (face.weight.abs_diff(target), face.weight))
            .map(|(index, _)| index)
    };
    [
        best(false, 400, 300, 500),
        best(false, 700, 600, 900),
        best(true, 400, 300, 500),
        best(true, 700, 600, 900),
    ]
}

fn checksum(bytes: &[u8]) -> u32 {
    bytes.chunks(4).fold(0u32, |sum, chunk| {
        let mut word = [0u8; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        sum.wrapping_add(u32::from_be_bytes(word))
    })
}

/// One font file from a face's tables: the table directory, each table on a
/// four-byte boundary, and the checksums the OpenType specification asks for.
pub fn sfnt(mut tables: Vec<(Tag, Vec<u8>)>) -> Vec<u8> {
    tables.sort_by_key(|a| a.0);
    let count = tables.len() as u16;
    let cff = tables
        .iter()
        .any(|(tag, _)| tag == b"CFF " || tag == b"CFF2");
    let mut selector = 0u16;
    while (1u32 << (selector + 1)) <= u32::from(count) {
        selector += 1;
    }
    let search_range = (1u16 << selector).wrapping_mul(16);
    let mut out = Vec::new();
    out.extend_from_slice(if cff { b"OTTO" } else { &[0, 1, 0, 0] });
    out.extend_from_slice(&count.to_be_bytes());
    out.extend_from_slice(&search_range.to_be_bytes());
    out.extend_from_slice(&selector.to_be_bytes());
    out.extend_from_slice(
        &count
            .wrapping_mul(16)
            .wrapping_sub(search_range)
            .to_be_bytes(),
    );
    let header = 12 + 16 * usize::from(count);
    let mut body = Vec::new();
    let mut adjustment_at = None;
    for (tag, mut data) in tables {
        if &tag == b"head" && data.len() >= 12 {
            data[8..12].copy_from_slice(&[0; 4]);
            adjustment_at = Some(header + body.len() + 8);
        }
        out.extend_from_slice(&tag);
        out.extend_from_slice(&checksum(&data).to_be_bytes());
        out.extend_from_slice(&((header + body.len()) as u32).to_be_bytes());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        body.extend_from_slice(&data);
        body.resize(body.len().div_ceil(4) * 4, 0);
    }
    out.extend_from_slice(&body);
    if let Some(at) = adjustment_at {
        let adjustment = 0xB1B0_AFBAu32.wrapping_sub(checksum(&out));
        out[at..at + 4].copy_from_slice(&adjustment.to_be_bytes());
    }
    out
}

#[cfg_attr(not(windows), allow(dead_code))]
/// The face at `index` of a font file, as a file of its own: the file itself
/// when it holds one face, its tables gathered when it is a collection.
pub fn face_in_file(file: &[u8], index: u32) -> Option<Vec<u8>> {
    if file.get(0..4)? != b"ttcf" {
        return (index == 0).then(|| file.to_vec());
    }
    if index >= be32(file, 8)? {
        return None;
    }
    let base = be32(file, 12 + 4 * index as usize)? as usize;
    let count = usize::from(be16(file, base + 4)?);
    let mut tables = Vec::with_capacity(count);
    for i in 0..count {
        let record = base + 12 + 16 * i;
        let tag: Tag = file.get(record..record + 4)?.try_into().ok()?;
        let offset = be32(file, record + 8)? as usize;
        let length = be32(file, record + 12)? as usize;
        tables.push((tag, file.get(offset..offset.checked_add(length)?)?.to_vec()));
    }
    Some(sfnt(tables))
}

/// A family as the designer's Face menu lists it. Each style is its face's
/// embedding flags (OS/2 fsType), or None where the family has no face of it.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFamily {
    pub name: String,
    pub regular: Option<u16>,
    pub bold: Option<u16>,
    pub italic: Option<u16>,
    pub bold_italic: Option<u16>,
    /// The regular face's, or the first face's where it has none.
    pub monospace: bool,
    pub outlines: bool,
    pub variable: bool,
}

/// A family's listing from its faces.
pub fn listing(name: String, faces: &[FaceInfo]) -> InstalledFamily {
    let picked = pick(faces);
    let fs = |slot: Option<usize>| slot.map(|index| faces[index].fs_type);
    let lead = picked[0]
        .or(picked.iter().flatten().next().copied())
        .map(|index| faces[index]);
    InstalledFamily {
        name,
        regular: fs(picked[0]),
        bold: fs(picked[1]),
        italic: fs(picked[2]),
        bold_italic: fs(picked[3]),
        monospace: lead.is_some_and(|face| face.monospace),
        outlines: lead.is_some_and(|face| face.outlines),
        variable: lead.is_some_and(|face| face.variable),
    }
}

/// Hidden system families (".SF NS") and empty names are never offered.
fn offered(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !gone(name)
}

/// A font a check has taken off the computer (selftest_fixture.rs).
fn gone(family: &str) -> bool {
    #[cfg(feature = "selftest")]
    if crate::selftest_fixture::font_gone(family) {
        return true;
    }
    let _ = family;
    false
}

/// Every family installed, in the font service's own order, each with what
/// the designer needs to say whether it can be chosen. Empty on the iPad.
pub fn installed() -> Vec<InstalledFamily> {
    let mut families: Vec<InstalledFamily> = platform::families()
        .into_iter()
        .filter(|name| offered(name))
        .filter_map(|name| {
            let faces = platform::faces(&name);
            (!faces.is_empty()).then(|| {
                let infos: Vec<FaceInfo> = faces.iter().map(|(info, _)| *info).collect();
                listing(name, &infos)
            })
        })
        .collect();
    families.sort_by_key(|family| family.name.to_lowercase());
    families.dedup_by(|a, b| a.name.eq_ignore_ascii_case(&b.name));
    families
}

/// The file of one style of a family, as `pick` chooses it; None where the
/// family is not installed or has no face of that style.
pub fn face_file(family: &str, style: &str) -> Option<Vec<u8>> {
    let slot = STYLES.iter().position(|known| *known == style)?;
    if gone(family) {
        return None;
    }
    let faces = platform::faces(family);
    let infos: Vec<FaceInfo> = faces.iter().map(|(info, _)| *info).collect();
    let index = pick(&infos)[slot]?;
    platform::bytes(&faces[index].1)
}

/// The list, off the main thread: a computer's fonts are read one by one.
#[tauri::command]
pub async fn fonts_installed() -> Result<Vec<InstalledFamily>, String> {
    tauri::async_runtime::spawn_blocking(installed)
        .await
        .map_err(|_| "the fonts on this computer could not be listed".to_string())
}

/// One style of a family's file, as base64; None where it has none. The page
/// measures it and draws it, and a PDF carries it
/// (docs/app/formatting/formats-and-layout.md#FMT-202).
#[tauri::command]
pub async fn font_face_file(family: String, style: String) -> Result<Option<String>, String> {
    use base64::Engine;
    tauri::async_runtime::spawn_blocking(move || {
        face_file(&family, &style)
            .map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes))
    })
    .await
    .map_err(|_| "a font on this computer could not be read".to_string())
}

#[cfg(target_os = "macos")]
mod platform {
    //! Core Text: the families the font manager offers, each face's tables.
    use super::{FaceInfo, Tag};
    use objc2_core_foundation::{CFArray, CFDictionary, CFRetained, CFString};
    use objc2_core_text::{
        kCTFontFamilyNameAttribute, CTFont, CTFontDescriptor,
        CTFontManagerCopyAvailableFontFamilyNames, CTFontTableOptions,
    };

    pub type Face = CFRetained<CTFont>;

    pub fn families() -> Vec<String> {
        // SAFETY: Core Text returns an array of CFStrings.
        let names = unsafe { CTFontManagerCopyAvailableFontFamilyNames() };
        let names: &CFArray<CFString> = unsafe { names.cast_unchecked() };
        names.to_vec().iter().map(|name| name.to_string()).collect()
    }

    fn table(font: &CTFont, tag: &Tag) -> Option<Vec<u8>> {
        // SAFETY: a CTFont's table is copied as CFData, or is absent.
        unsafe { font.table(u32::from_be_bytes(*tag), CTFontTableOptions(0)) }
            .map(|data| data.to_vec())
    }

    pub fn faces(family: &str) -> Vec<(FaceInfo, Face)> {
        let name = CFString::from_str(family);
        // SAFETY: the attribute key is Core Text's own constant.
        let key = unsafe { kCTFontFamilyNameAttribute };
        let attributes = CFDictionary::<CFString, CFString>::from_slices(&[key], &[&name]);
        // SAFETY: a descriptor from attributes of the documented types.
        let descriptor = unsafe { CTFontDescriptor::with_attributes(attributes.as_opaque()) };
        let Some(matches) = (unsafe { descriptor.matching_font_descriptors(None) }) else {
            return Vec::new();
        };
        // SAFETY: matching descriptors are CTFontDescriptors.
        let matches: &CFArray<CTFontDescriptor> = unsafe { matches.cast_unchecked() };
        matches
            .to_vec()
            .iter()
            .map(|descriptor| unsafe {
                CTFont::with_font_descriptor(descriptor, 12.0, std::ptr::null())
            })
            .filter(|font| {
                unsafe { font.family_name() }
                    .to_string()
                    .eq_ignore_ascii_case(family)
            })
            .map(|font| {
                let info = FaceInfo::from_tables(
                    table(&font, b"OS/2").as_deref(),
                    table(&font, b"post").as_deref(),
                    // SAFETY: a presence check of a table by its tag.
                    |tag| unsafe { font.has_table(u32::from_be_bytes(*tag)) },
                );
                (info, font)
            })
            .collect()
    }

    pub fn bytes(font: &Face) -> Option<Vec<u8>> {
        // SAFETY: the array holds each table's tag as its value, not an object.
        let tags = unsafe { font.available_tables(CTFontTableOptions(0)) }?;
        let tables = (0..tags.count())
            .filter_map(|index| {
                let tag = (unsafe { tags.value_at_index(index) } as usize as u32).to_be_bytes();
                table(font, &tag).map(|data| (tag, data))
            })
            .collect();
        Some(super::sfnt(tables))
    }
}

#[cfg(windows)]
mod platform {
    //! DirectWrite: the system font collection's families, each face's file
    //! read through DirectWrite's own stream of it.
    use super::{FaceInfo, Tag};
    use windows::core::{w, BOOL};
    use windows::Win32::Graphics::DirectWrite::{
        DWriteCreateFactory, IDWriteFactory, IDWriteFontCollection, IDWriteFontFace,
        IDWriteLocalizedStrings, DWRITE_FACTORY_TYPE_SHARED, DWRITE_FONT_SIMULATIONS_NONE,
    };

    pub type Face = IDWriteFontFace;

    fn collection() -> Option<IDWriteFontCollection> {
        // SAFETY: DirectWrite's shared factory and its system collection.
        unsafe {
            let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED).ok()?;
            let mut collection = None;
            factory
                .GetSystemFontCollection(&mut collection, false)
                .ok()?;
            collection
        }
    }

    fn english(names: &IDWriteLocalizedStrings) -> Option<String> {
        // SAFETY: a localized string's length, then the string.
        unsafe {
            let mut index = 0u32;
            let mut exists = BOOL(0);
            names
                .FindLocaleName(w!("en-us"), &mut index, &mut exists)
                .ok()?;
            if !exists.as_bool() {
                index = 0;
            }
            let length = names.GetStringLength(index).ok()?;
            let mut buffer = vec![0u16; length as usize + 1];
            names.GetString(index, &mut buffer).ok()?;
            Some(String::from_utf16_lossy(&buffer[..length as usize]))
        }
    }

    pub fn families() -> Vec<String> {
        let Some(collection) = collection() else {
            return Vec::new();
        };
        // SAFETY: each family of the collection, by index.
        unsafe {
            (0..collection.GetFontFamilyCount())
                .filter_map(|index| collection.GetFontFamily(index).ok())
                .filter_map(|family| english(&family.GetFamilyNames().ok()?))
                .collect()
        }
    }

    fn table(face: &IDWriteFontFace, tag: &Tag) -> Option<Vec<u8>> {
        // SAFETY: DirectWrite lends the table until it is released.
        unsafe {
            let mut data = std::ptr::null_mut();
            let mut size = 0u32;
            let mut context = std::ptr::null_mut();
            let mut exists = BOOL(0);
            face.TryGetFontTable(
                u32::from_le_bytes(*tag),
                &mut data,
                &mut size,
                &mut context,
                &mut exists,
            )
            .ok()?;
            if !exists.as_bool() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(data as *const u8, size as usize).to_vec();
            face.ReleaseFontTable(context);
            Some(bytes)
        }
    }

    pub fn faces(family: &str) -> Vec<(FaceInfo, Face)> {
        let Some(collection) = collection() else {
            return Vec::new();
        };
        let wide: Vec<u16> = family.encode_utf16().chain(std::iter::once(0)).collect();
        // SAFETY: the family found by name, and each of its fonts' faces.
        unsafe {
            let mut index = 0u32;
            let mut exists = BOOL(0);
            if collection
                .FindFamilyName(
                    windows::core::PCWSTR(wide.as_ptr()),
                    &mut index,
                    &mut exists,
                )
                .is_err()
                || !exists.as_bool()
            {
                return Vec::new();
            }
            let Ok(found) = collection.GetFontFamily(index) else {
                return Vec::new();
            };
            (0..found.GetFontCount())
                .filter_map(|i| found.GetFont(i).ok())
                // A style DirectWrite would draw by slanting or emboldening another is no face.
                .filter(|font| font.GetSimulations() == DWRITE_FONT_SIMULATIONS_NONE)
                .filter_map(|font| font.CreateFontFace().ok())
                .map(|face| {
                    let info = FaceInfo::from_tables(
                        table(&face, b"OS/2").as_deref(),
                        table(&face, b"post").as_deref(),
                        |tag| table(&face, tag).is_some(),
                    );
                    (info, face)
                })
                .collect()
        }
    }

    pub fn bytes(face: &Face) -> Option<Vec<u8>> {
        // SAFETY: the face's one file, read whole through its loader's stream.
        unsafe {
            let mut count = 1u32;
            let mut files = [None];
            face.GetFiles(&mut count, Some(files.as_mut_ptr())).ok()?;
            let file = files[0].take()?;
            let mut key = std::ptr::null_mut();
            let mut key_size = 0u32;
            file.GetReferenceKey(&mut key, &mut key_size).ok()?;
            let stream = file
                .GetLoader()
                .ok()?
                .CreateStreamFromKey(key, key_size)
                .ok()?;
            let size = stream.GetFileSize().ok()?;
            let mut fragment = std::ptr::null_mut();
            let mut context = std::ptr::null_mut();
            stream
                .ReadFileFragment(&mut fragment, 0, size, &mut context)
                .ok()?;
            let whole = std::slice::from_raw_parts(fragment as *const u8, size as usize).to_vec();
            stream.ReleaseFileFragment(context);
            super::face_in_file(&whole, face.GetIndex())
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod platform {
    //! The iPad, and any other: no fonts but the carried faces.
    use super::FaceInfo;

    pub type Face = ();

    pub fn families() -> Vec<String> {
        Vec::new()
    }

    pub fn faces(_family: &str) -> Vec<(FaceInfo, Face)> {
        Vec::new()
    }

    pub fn bytes(_face: &Face) -> Option<Vec<u8>> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn face(weight: u16, italic: bool) -> FaceInfo {
        FaceInfo {
            weight,
            width: 5,
            italic,
            fs_type: 0,
            outlines: true,
            variable: false,
            monospace: false,
        }
    }

    fn table_of(tables: &[(Tag, Vec<u8>)]) -> impl Fn(&Tag) -> bool + '_ {
        move |tag| tables.iter().any(|(t, _)| t == tag)
    }

    #[test]
    fn the_four_styles_are_the_closest_weights_of_each_slant() {
        let faces = [
            face(300, false),
            face(400, false),
            face(500, false),
            face(600, false),
            face(700, false),
            face(900, false),
            face(400, true),
            face(800, true),
        ];
        assert_eq!(pick(&faces), [Some(1), Some(4), Some(6), Some(7)]);
        // A family of a light and a black face: regular is the light one, and
        // bold the black one; no italic at all.
        assert_eq!(
            pick(&[face(300, false), face(900, false)]),
            [Some(0), Some(1), None, None]
        );
        // No upright face of a reading weight: no regular.
        assert_eq!(pick(&[face(100, false), face(800, false)])[0], None);
    }

    #[test]
    fn a_family_with_normal_widths_never_picks_a_condensed_face() {
        let mut condensed = face(400, false);
        condensed.width = 3;
        assert_eq!(pick(&[condensed, face(450, false)])[0], Some(1));
        // A condensed family alone is its own normal.
        assert_eq!(pick(&[condensed])[0], Some(0));
    }

    #[test]
    fn a_faces_tables_say_its_weight_slant_licence_and_kind() {
        let mut os2 = vec![0u8; 78];
        os2[4..6].copy_from_slice(&700u16.to_be_bytes());
        os2[6..8].copy_from_slice(&5u16.to_be_bytes());
        os2[8..10].copy_from_slice(&0x0002u16.to_be_bytes());
        os2[62..64].copy_from_slice(&0x0001u16.to_be_bytes());
        let mut post = vec![0u8; 32];
        post[12..16].copy_from_slice(&1u32.to_be_bytes());
        let tables: Vec<(Tag, Vec<u8>)> = vec![(*b"CFF ", vec![]), (*b"fvar", vec![])];
        let info = FaceInfo::from_tables(Some(&os2), Some(&post), table_of(&tables));
        assert_eq!(
            info,
            FaceInfo {
                weight: 700,
                width: 5,
                italic: true,
                fs_type: 2,
                outlines: true,
                variable: true,
                monospace: true,
            }
        );
        // No tables at all: bitmaps, regular, free to embed.
        let none = FaceInfo::from_tables(None, None, |_| false);
        assert_eq!(
            (none.weight, none.italic, none.fs_type, none.outlines),
            (400, false, 0, false)
        );
    }

    #[test]
    fn a_listing_carries_each_styles_licence() {
        let mut restricted = face(700, false);
        restricted.fs_type = 2;
        let family = listing("Smoke".into(), &[face(400, false), restricted]);
        assert_eq!(family.regular, Some(0));
        assert_eq!(family.bold, Some(2));
        assert_eq!((family.italic, family.bold_italic), (None, None));
        assert!(family.outlines && !family.variable && !family.monospace);
        let json = serde_json::to_value(&family).unwrap();
        assert_eq!(json["boldItalic"], serde_json::Value::Null);
    }

    fn table_bytes(file: &[u8]) -> Vec<(Tag, Vec<u8>)> {
        let count = usize::from(be16(file, 4).unwrap());
        (0..count)
            .map(|i| {
                let record = 12 + 16 * i;
                let tag: Tag = file[record..record + 4].try_into().unwrap();
                let offset = be32(file, record + 8).unwrap() as usize;
                let length = be32(file, record + 12).unwrap() as usize;
                (tag, file[offset..offset + length].to_vec())
            })
            .collect()
    }

    #[test]
    fn a_face_gathered_from_its_tables_is_a_whole_font_file() {
        let original = std::fs::read(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../src/pdf/fonts/LiberationSerif-Regular.ttf"
        ))
        .unwrap();
        let mut tables = table_bytes(&original);
        let rebuilt = sfnt(tables.clone());
        // The same tables, each with its checksum, and the whole file's
        // checksum the head table's adjustment makes it.
        let mut again = table_bytes(&rebuilt);
        let zero_adjustment = |tables: &mut Vec<(Tag, Vec<u8>)>| {
            for (tag, data) in tables.iter_mut() {
                if tag == b"head" {
                    data[8..12].copy_from_slice(&[0; 4]);
                }
            }
            tables.sort_by_key(|a| a.0);
        };
        zero_adjustment(&mut tables);
        zero_adjustment(&mut again);
        assert_eq!(tables, again);
        assert_eq!(checksum(&rebuilt), 0xB1B0_AFBA);
        assert_eq!(&rebuilt[0..4], &[0, 1, 0, 0]);
        for i in 0..usize::from(be16(&rebuilt, 4).unwrap()) {
            let record = 12 + 16 * i;
            assert_eq!(be32(&rebuilt, record + 8).unwrap() % 4, 0);
        }
        // A file of one face is that file; a collection's face is gathered.
        assert_eq!(face_in_file(&original, 0).unwrap(), original);
        assert_eq!(face_in_file(&original, 1), None);
    }

    #[test]
    fn a_collections_faces_each_come_out_as_their_own_file() {
        let serif = std::fs::read(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../src/pdf/fonts/LiberationSerif-Regular.ttf"
        ))
        .unwrap();
        let sans = std::fs::read(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../src/pdf/fonts/LiberationSans-Regular.ttf"
        ))
        .unwrap();
        // A collection of the two, each face's directory pointing into one file.
        let faces = [table_bytes(&serif), table_bytes(&sans)];
        let mut file = Vec::new();
        file.extend_from_slice(b"ttcf");
        file.extend_from_slice(&0x0001_0000u32.to_be_bytes());
        file.extend_from_slice(&2u32.to_be_bytes());
        let directories_at = 12 + 8;
        let directory_len = |tables: &Vec<(Tag, Vec<u8>)>| 12 + 16 * tables.len();
        let first = directories_at;
        let second = first + directory_len(&faces[0]);
        file.extend_from_slice(&(first as u32).to_be_bytes());
        file.extend_from_slice(&(second as u32).to_be_bytes());
        let mut data_at = second + directory_len(&faces[1]);
        let mut body = Vec::new();
        for tables in &faces {
            file.extend_from_slice(&[0, 1, 0, 0]);
            file.extend_from_slice(&(tables.len() as u16).to_be_bytes());
            file.extend_from_slice(&[0; 6]);
            for (tag, data) in tables {
                file.extend_from_slice(tag);
                file.extend_from_slice(&checksum(data).to_be_bytes());
                file.extend_from_slice(&(data_at as u32).to_be_bytes());
                file.extend_from_slice(&(data.len() as u32).to_be_bytes());
                body.extend_from_slice(data);
                body.resize(body.len().div_ceil(4) * 4, 0);
                data_at = second + directory_len(&faces[1]) + body.len();
            }
        }
        file.extend_from_slice(&body);
        for (index, original) in [&serif, &sans].into_iter().enumerate() {
            let face = face_in_file(&file, index as u32).unwrap();
            let mut got = table_bytes(&face);
            let mut want = table_bytes(original);
            got.sort_by_key(|a| a.0);
            want.sort_by_key(|a| a.0);
            assert_eq!(got.len(), want.len());
            for ((tag, data), (want_tag, want_data)) in got.iter().zip(&want) {
                assert_eq!(tag, want_tag);
                if tag != b"head" {
                    assert_eq!(data, want_data);
                }
            }
        }
        assert_eq!(face_in_file(&file, 2), None);
    }

    #[test]
    fn hidden_families_are_never_offered() {
        assert!(!offered(".SF NS"));
        assert!(!offered(""));
        assert!(offered("Georgia"));
    }

    /// The computer's own fonts, read back: every family lists, and a face of
    /// one that has a regular style reads as a font whose OS/2 table is the
    /// one the listing came from. On a Mac and a PC only.
    #[cfg(any(target_os = "macos", windows))]
    #[test]
    fn this_computers_fonts_list_and_read_back() {
        let families = installed();
        assert!(families.len() > 10, "{} families", families.len());
        let family = families
            .iter()
            .find(|family| family.regular.is_some() && family.outlines && !family.variable)
            .expect("a family with a regular face");
        let file = face_file(&family.name, "regular").expect("its regular face");
        let tables = table_bytes(&file);
        let os2 = tables
            .iter()
            .find(|(tag, _)| tag == b"OS/2")
            .map(|(_, data)| data.as_slice());
        let has = |tag: &Tag| tables.iter().any(|(t, _)| t == tag);
        let info = FaceInfo::from_tables(os2, None, has);
        assert_eq!(Some(info.fs_type), family.regular);
        assert!(info.outlines);
        assert_eq!(face_file(&family.name, "nonsense"), None);
        assert_eq!(face_file("No Such Family Anywhere", "regular"), None);
    }
}
