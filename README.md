# Subtitle Sync for IINA

Automatically re-time external subtitles against a video's embedded subtitle tracks or its audio using [FFsubsync](https://github.com/smacke/ffsubsync). All processing is local: nothing is uploaded.

## Features

- Selected external subtitle, or choose an SRT, ASS, SSA or VTT file.
- Prioritize full embedded text tracks, skip forced/signs-only tracks. Support PGS and automatic audio fallback.
- Correct global offsets and frame-rate mismatch; optional scene-cut mode handles changes in timing partway through.
- Load the corrected subtitle automatically and reset IINA's manual delay.
- Preserve originals and existing synchronized files. Output beside the video, or in plugin data for a read-only video directory.

## Requirements

macOS, IINA 1.4 or newer (tested on IINA 1.5.2), FFmpeg/FFprobe and FFsubsync 0.5.1 or newer. Install the dependencies once in Terminal (requires [Homebrew](https://brew.sh/)):

```sh
brew install ffmpeg pipx
pipx install ffsubsync==0.5.1
```

The plugin finds executables in the Homebrew directories, the user's pipx directory, or PATH. It requests filesystem access to launch the local programs and access the selected files; it does not use network permissions.

## Usage

1. Install the packaged .iinaplgz file by opening it in IINA, or install by entering `https://github.com/evgeniy-shamaev/iina-subtitle-sync` in IINA Settings → Plugins → Install from GitHub.
2. Open a local video and select an external subtitle.
3. Open the Plugins sidebar and select **Sync**, or use **Plugin → Subtitle Sync → Show Sync Panel**. Click **Sync Subtitles** (or use Command-Shift-S). Without an external subtitle selected, you can choose a file.

Use **Sync with Scene Cuts** if global sync cannot correct a changed edit, or **Sync Using Audio** when the embedded captions are unreliable. Check a scene near the beginning, middle and end: no automatic alignment is guaranteed for substantially different cuts or translations.

### One-click access

In IINA Settings → Interface → Toolbar → Customize…, add the puzzle-piece **Show plugins panel** button to the playback controls. If all five slots are occupied, drag an unused item out first.

## Limitations and privacy

- Local video files only; the plugin does not download subtitles, translate them, or upload any media.
- Alignment is based on subtitle timing patterns or speech activity, not semantic translation. Different edits may require manual correction.
- The original subtitle file is never intentionally overwritten. Review the new `.synced` file and check playback before deleting anything.
- FFmpeg and FFsubsync are installed separately and are distributed under their own licenses.

## Development

```sh
node --test tests/*.test.js
cd ..
/Applications/IINA.app/Contents/MacOS/iina-plugin link iina-subtitle-sync
/Applications/IINA.app/Contents/MacOS/iina-plugin pack iina-subtitle-sync
```

FFsubsync is a separately installed tool. No video, subtitle or Python environment is bundled.

MIT License.

### Integration tests

With FFmpeg on PATH, run `python tests/integration.py` using the Python environment containing FFsubsync. This generates a tiny synthetic test video (no copyrighted material), validates constant offset and frame-rate drift as well as ASS/VTT and scene-cut mode, and checks that original subtitles are not overwritten.
