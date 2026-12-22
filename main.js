"use strict";

const TEXT_CODECS = new Set(["subrip","srt","ass","ssa","mov_text","webvtt","text","microdvd","sami"]);
const EXTENSIONS = ["srt","ass","ssa","vtt"];

function localPath(value) {
  if (typeof value !== "string") return null;
  if (value.startsWith("file://")) {
    try { value = decodeURIComponent(value.replace(/^file:\/\/(?:localhost)?/, "")); }
    catch (_) { return null; }
  }
  return value.startsWith("/") ? value : null;
}
function extension(path) { return path.split(".").pop().toLowerCase(); }
function stem(path) {
  const dot = path.lastIndexOf(".");
  return dot > path.lastIndexOf("/") ? path.slice(0,dot) : path;
}
function normalizeLang(value) {
  const l = String(value || "").toLowerCase();
  if (["ru","rus","russian"].includes(l)) return "ru";
  if (["en","eng","english"].includes(l)) return "en";
  return l;
}
function pickReferences(streams, lang) {
  let subIndex = 0, audioIndex = 0;
  const references = [], audio = [];
  for (const stream of streams) {
    const tags = stream.tags || {}, d = stream.disposition || {};
    const language = normalizeLang(tags.language);
    if (stream.codec_type === "audio") {
      audio.push({ordinal: audioIndex++, index: stream.index, language});
      continue;
    }
    if (stream.codec_type !== "subtitle") continue;
    const ordinal = subIndex++;
    const title = String(tags.title || "");
    if (d.forced || /forced|signs.only|signs & songs|songs.only|foreign.parts|форсированн|надписи/i.test(title)) continue;
    const type = TEXT_CODECS.has(stream.codec_name) ? "text" : stream.codec_name === "hdmv_pgs_subtitle" ? "pgs" : null;
    if (!type) continue;
    const score = (type === "text" ? 100 : 0) + (lang && language === lang ? 60 : 0) +
      (language === "en" ? 20 : 0) + (d.default ? 5 : 0) -
      (d.hearing_impaired || /\bSDH\b|\bCC\b|hearing impaired|слабослыш/i.test(title) ? 8 : 0);
    references.push({type, ordinal, index: stream.index, language, title, score});
  }
  references.sort((a,b) => b.score - a.score || a.ordinal - b.ordinal);
  return {references, audio};
}
function selectedExternal(tracks) {
  const t = tracks.find(t => t.type === "sub" && t.selected && t.external);
  const path = localPath(t && t["external-filename"]);
  return path && EXTENSIONS.includes(extension(path)) ? {path, lang: normalizeLang(t.lang)} : null;
}
function selectAudio(tracks, audio) {
  const a = tracks.find(t => t.type === "audio" && t.selected && !t.external);
  const match = audio.find(x => a && x.index === a["ff-index"]);
  return match ? match.ordinal : audio.length ? audio[0].ordinal : null;
}
function syncArgs(video, source, out, ffmpegDir, reference, audio, advanced) {
  const args = [video, "-i", source, "-o", out, "--ffmpeg-path", ffmpegDir,
    "--max-offset-seconds", "600", "--output-encoding", "utf-8"];
  if (reference && reference.type === "text") args.push("--reference-stream", "s:" + reference.ordinal);
  else if (reference && reference.type === "pgs") args.push("--pgs-ref-stream", "s:" + reference.ordinal);
  else {
    args.push("--vad", "webrtc");
    if (audio != null) args.push("--reference-stream", "a:" + audio);
  }
  if (advanced) args.push("--split-penalty", "10");
  return args;
}
function uniqueOutput(base, ext, exists) {
  let path = base + ".synced." + ext, n = 2;
  while (exists(path)) path = base + ".synced-" + n++ + "." + ext;
  return path;
}

if (typeof iina === "undefined") {
  module.exports = {localPath, extension, stem, normalizeLang, pickReferences, selectedExternal, selectAudio, syncArgs, uniqueOutput};
} else {
  const {core, mpv, utils, file, menu, sidebar, event, console: logger} = iina;
  let busy = false, status = "Ready to synchronize";
  function publishStatus() {
    try { sidebar.postMessage("status", {busy, text: status}); } catch (_) {}
  }
  function executable(name, extra) {
    const paths = (extra || []).concat(["/opt/homebrew/bin/"+name, "/usr/local/bin/"+name,
      "~/.local/bin/"+name, "~/.pyenv/shims/"+name, name]);
    for (const candidate of paths) {
      const path = candidate.startsWith("~") ? utils.resolvePath(candidate) : candidate;
      if (utils.fileInPath(path)) return path;
    }
    return null;
  }
  function info(message) { status = message; publishStatus(); try { file.write("@data/last-status.txt", message); } catch (_) {} core.osd(message); }
  function finishError(message, details) {
    info("Subtitle Sync: " + message);
    try { file.write("@data/last-status.txt", message + "\n" + (details || "").slice(-3000)); } catch (_) {}
    logger.log("Subtitle Sync: " + message + (details ? "\n" + details.slice(-3000) : ""));
  }
  async function run(advanced, forceAudio, choose) {
    if (busy) { info("Subtitle Sync is already running"); return; }
    busy = true;
    status = "Preparing synchronization…"; publishStatus();
    try {
      const video = localPath(mpv.getString("path"));
      if (!video || !file.exists(video)) { info("Open a local video first"); return; }
      const tracks = mpv.getNative("track-list") || [];
      let selected = !choose && selectedExternal(tracks);
      if (!selected) {
        const chosen = utils.chooseFile("Choose external subtitles to synchronize", {allowedFileTypes: EXTENSIONS});
        const path = localPath(Array.isArray(chosen) ? chosen[0] : chosen);
        if (!path) { info("No local subtitle chosen"); return; }
        selected = {path, lang: ""};
      }
      const source = selected.path, ext = extension(source);
      if (!file.exists(source) || !EXTENSIONS.includes(ext)) {
        info("Choose a local SRT, ASS, SSA or VTT file"); return;
      }
      const ffs = executable("ffsubsync", ["~/.local/share/iina-subtitle-sync/venv/bin/ffsubsync"]);
      const ffmpeg = executable("ffmpeg"), ffprobe = executable("ffprobe");
      if (!ffs || !ffmpeg || !ffprobe) {
        info("Missing executable: " + [!!ffs, !!ffmpeg, !!ffprobe].join(","));
        utils.ask("Subtitle Sync needs FFmpeg and FFsubsync 0.5.1 or newer.\n\nInstall with:\nbrew install ffmpeg pipx\npipx install ffsubsync");
        return;
      }
      const ffmpegDir = ffmpeg.startsWith("/") ? ffmpeg.slice(0, ffmpeg.lastIndexOf("/")) : "";
      info("Subtitle Sync: checking tracks…");
      const probe = await utils.exec(ffprobe, ["-v","error","-show_streams","-of","json",video]);
      if (probe.status !== 0) { finishError("Cannot inspect video", probe.stderr); return; }
      const streams = JSON.parse(probe.stdout).streams || [];
      info("Subtitle Sync: found " + streams.length + " streams");
      const {references, audio} = pickReferences(streams, selected.lang);
      const audioOrdinal = selectAudio(tracks,audio);
      const candidates = forceAudio ? [] : references.slice(0,1);
      if (audioOrdinal !== null) candidates.push(null);
      if (!candidates.length) { info("No usable embedded subtitle or audio track"); return; }
      const dataBase = utils.resolvePath("@data/" + stem(video).split("/").pop().slice(0,120));
      const parent = video.slice(0,video.lastIndexOf("/")) || "/";
      const canWrite = (await utils.exec("/bin/test", ["-w",parent])).status === 0;
      const outputBase = canWrite ? stem(video) : dataBase;
      let lastError = "";
      for (const ref of candidates) {
        const output = uniqueOutput(outputBase, ext, p => file.exists(p));
        info(ref ? "Subtitle Sync: aligning to embedded " + (ref.language || "subtitle") + "…" : "Subtitle Sync: aligning to audio…");
        const result = await utils.exec(ffs, syncArgs(video,source,output,ffmpegDir,ref,audioOrdinal,advanced));
        if (result.status !== 0 || !file.exists(output)) {
          lastError = result.stderr || result.stdout || "No output was produced"; continue;
        }
        const content = file.read(output);
        if (typeof content !== "string" || !content.trim() || (ext === "srt" && !content.includes("-->"))) {
          lastError = "Output subtitle is empty or invalid"; continue;
        }
        if (localPath(mpv.getString("path")) !== video) { info("Subtitle synced and saved; video changed"); return; }
        mpv.command("sub-add", [output,"select"]);
        mpv.command("set", ["sub-delay", "0"]);
        info("Subtitle Sync: done ✓");
        logger.log("Subtitle Sync completed using " + (ref ? ref.type + " track " + ref.ordinal : "audio") + "\n" + (result.stderr || "").slice(-2000));
        return;
      }
      finishError("Could not align subtitles",lastError);
    } catch (e) {
      finishError("Sync failed",String(e));
    } finally { busy = false; publishStatus(); }
  }
  if (sidebar) {
    sidebar.onMessage("ready", publishStatus);
    sidebar.onMessage("sync-selected", () => run(false,false,false));
    sidebar.onMessage("sync-file", () => run(false,false,true));
    sidebar.onMessage("sync-cuts", () => run(true,false,false));
    sidebar.onMessage("sync-audio", () => run(false,true,false));
    // IINA creates the sidebar webview only after the player window is loaded.
    // Loading earlier reports an error and leaves a blank tab.
    let sidebarLoaded = false;
    function loadSidebar() {
      if (sidebarLoaded) return;
      sidebar.loadFile("sidebar.html");
      sidebarLoaded = true;
    }
    event.on("iina.window-loaded", loadSidebar);
    menu.addItem(menu.item("Show Sync Panel", () => {
      // Also supports reloading the plugin in an existing, already-loaded player.
      loadSidebar();
      sidebar.show();
    }));
  }
  menu.addItem(menu.item("Sync Subtitles", () => run(false,false,false), {keyBinding:"Meta+Shift+s"}));
  menu.addItem(menu.item("Sync Subtitles (Choose File…)", () => run(false,false,true)));
  menu.addItem(menu.item("Sync with Scene Cuts", () => run(true,false,false)));
  menu.addItem(menu.item("Sync Using Audio", () => run(false,true,false)));
}
