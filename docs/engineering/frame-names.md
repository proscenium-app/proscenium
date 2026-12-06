# Frame names

[Engineering](README.md) › Frame names

How a build names the native frames of its own stack in an error report or a
crash: the name table every release build carries, how each platform's build
makes it, and how the app reads it. Which frames a report carries, and when a
build names none, is the [privacy contract's](../app/keeping-work/privacy-and-telemetry.md#PRIV-109).

[What it holds](#NAMES-D1) · [Each platform's build](#NAMES-D2) · [The reader](#NAMES-D3) · [Measured](#NAMES-D4)

## Requirements

<a id="NAMES-1"></a>

**NAMES-1** Every release build carries a name table made from its own debug
tables as it was built: the Mac's download and Mac App Store builds in
`Contents/Resources/proscenium.names`, the iPad's beside its executable, and a
Windows build beside `proscenium.exe` from its installer and in the Store's
package. Every test build the real-app checks drive carries one made the same
way, so they hold what a writer's copy names.

<a id="NAMES-2"></a>

**NAMES-2** A table names the image it was made from by the id the linker gave
it: a Windows executable's CodeView GUID and age, each Mach-O slice's
`LC_UUID`. The build refuses itself unless its table holds every image of the
executable it ships, and names there the app's own private check
(`telemetry::crash::name_check`) with a line, which only the app's own debug
tables give.

<a id="NAMES-3"></a>

**NAMES-3** Of each function the table holds where its code begins, how long
it is, its name as the build writes it, and the line of its own code at each
place in it: where another function was inlined, the line of the call. It
holds no file's name, no variable, no type and no inlined function's own
frame.

<a id="NAMES-4"></a>

**NAMES-4** Code two or more functions share is named after none of them:
records of different functions at one address, which a linker's folding of
identical code leaves, and one record with the public or exported names of
several, which a compiler's merge leaves. A frame there carries no name and no
line.

<a id="NAMES-5"></a>

**NAMES-5** Nothing of the build machine ships: a Windows executable names its
program database by file name alone, and a Mac's executable keeps no debug
map, which names each object file by its path. The program database and the
dSYMs the tables are made from ship nowhere.

<a id="NAMES-6"></a>

**NAMES-6** The app reads its table once, at the first frame it names, and
never panics doing it, since it reads inside the panic hook. A table it cannot
read whole, or one holding no image of the running executable, names nothing.

## Design

<a id="NAMES-D1"></a>

### What the table holds

One file, `proscenium.names`, read and written by
[scripts/name-table.mjs](../../scripts/name-table.mjs) and read by the app in
`src-tauri/src/telemetry/names.rs`. Every number is unsigned LEB128 unless
said:

```
"PNAMES" 0x01 "\n"                     the format and its version
u32 LE images
each image: id (16 bytes), age (u32 LE), body length (u32 LE), body:
  names, then each name: its length, its UTF-8 bytes
  functions, then each, by its start:
    start less the previous one's, size, name's index + 1 (0: no name),
    lines, then each: offset less the previous one's, line less the
    previous one's (signed, zigzag)
```

A function's start is its offset from where the image is loaded: a Windows
image's relative virtual address, a Mach-O slice's address less its `__TEXT`
segment's. Functions that begin at one place are one, named only when every
name there is the same; each ends where the next begins at the latest; lines
past a function's end are dropped, and a line the same as the one before it is
the one before it. A Mac's universal build holds two images, one per slice; the
running slice finds its own by its `LC_UUID`. Both the script's tests and the
app's hold the same bytes for the same functions.

<a id="NAMES-D2"></a>

### Each platform's build

| Build | Line tables | The table is made from | When | Where it ships |
|---|---|---|---|---|
| Windows | `CARGO_PROFILE_RELEASE_DEBUG=line-tables-only`, linked `/OPT:NOICF` | the program database (`scripts/windows/symbols.mjs` `pdbFunctions`): each module's procedure records and their C13 lines, the public names at each start | before the installer is made (`beforeBundleCommand`); after the build, for the test build | beside the executable, from the installer and in the Store's package |
| Mac | the same, with `SPLIT_DEBUGINFO=packed` and `STRIP=debuginfo` | the dSYM Cargo makes beside the executable, one per slice, read by `tools/dwarf-functions` | before the app is bundled and signed (`beforeBundleCommand`) | `Contents/Resources` |
| iPad | `CARGO_PROFILE_RELEASE_DEBUG=line-tables-only` in the static library Xcode links | the archive's dSYM of the app, read by `tools/dwarf-functions` | after the archive, before the export signs it | beside the executable |

Every build checks its table against the executable it ships
([NAMES-2](#NAMES-2)): the Windows release build, `scripts/check-bundle.mjs`
for every Mac app, and its iPad half for the iPad's export. The Mac's check
also refuses an executable that keeps a debug map ([NAMES-5](#NAMES-5)).

`tools/dwarf-functions` reads every function from the slice's symbol table,
where its code is and its name, demangled without its hash, and its lines from
the DWARF: at each row of the line table, the outermost frame of the inlined
chain there, which is the function itself. A row whose function the DWARF
names differently from the symbol there is dropped; a place two symbols of
different names share is named after neither. Two spellings are one name: an
async fn's body or an async block, `{async_fn#0}` and `{async_block#0}` in
the DWARF, is a `{{closure}}` to the symbol's mangling, and a copy LLVM made
of a function for one use (`parse_path.specialized.1`, `.cold.1`) is that
function, named without the suffix. A test build's table keeps 159,138 line
rows and drops 740, each in a `drop_in_place` whose code the DWARF gives to
another function; before the two spellings were one, it dropped 52,459.

<a id="NAMES-D3"></a>

### The reader

The app finds its own image as it is loaded: on Windows from the module
`GetModuleHandleW` gives it, reading the CodeView record its headers point to;
on a Mac and an iPad from the Mach-O header `dladdr` finds for its own code,
reading `LC_UUID` and the `__TEXT` segment's size. Every read stays within the
size the image states. It reads its table from beside the executable, or a
Mac app's Resources, and keeps the image whose id is its own.

A frame's place in the image is its instruction's address less where the image
is loaded, one byte back: a frame below the innermost holds the address after
its call, which at a function's very end is the next function's first byte. A
frame outside the image, or outside a function the table holds, is named after
nothing.

A release build names its frames from its table alone. A build for development
or tests carries none, and names its frames from the debug tables it was built
with, through the resolver. Either way the build first names a private
function of its own, `name_check`, from its own frame, and names no frame of
any stack unless that frame comes back named after it: from a table, with its
line; through the resolver on Windows, with its line too, which a database of
public names alone never gives a function of the app's.

<a id="NAMES-D4"></a>

### Measured

On the x64 Windows build of 1.1.2: a program database of 62.1 MB beside a
25.8 MB executable, with 22,758 function records at 17,388 addresses. Its table
holds 17,388 functions, 1,046 of them unnamed as shared code, and 138,268 line
rows: 2.95 MB, 0.33 MB with xz and 0.41 MB with deflate, the compressions of
the installer and of the Store's package. The database itself added about 9 MB to
the installer and 17 MB to the Store's package. The table is made in under a
second.

On a Mac's Apple silicon test build of 1.1.3: 25,406 functions, 291 of them
unnamed as shared code, and 173,786 line rows, in a table of 1.27 MB, made
from its dSYM in about four seconds. A universal build carries two such
images. The iPad's build of the same commit: 19,209 functions, 438 of them shared,
and 117,468 line rows.
