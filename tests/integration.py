"""Synthetic integration checks. Run with a Python environment containing FFsubsync."""
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil
import subprocess
import sys
import pysubs2

TIMES = [(1,2.4),(4,5.5),(6.4,8.8),(10,11.1),(13,14.8),(15.5,16.3),
         (19,21),(23.2,25.1),(27,28.3),(30,32)]
def make(delay=0, scale=1, ru=False):
    return pysubs2.SSAFile.from_string("\n\n".join(
        f"{i}\n{stamp(a*scale+delay)} --> {stamp(b*scale+delay)}\n"
        + (f"Тестовая фраза {i}" if ru else f"Reference line {i}")
        for i,(a,b) in enumerate(TIMES,1)), format_="srt")
def stamp(s):
    ms=round(s*1000)
    return f"{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}"
def run(*args):
    subprocess.run(args,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)

def main():
    ffmpeg=shutil.which("ffmpeg"); assert ffmpeg, "Install FFmpeg"
    ffs=Path(sys.executable).parent/"ffsubsync"
    with TemporaryDirectory(prefix="subtitle-sync-test-") as temp:
        p=Path(temp); ref=make(); ref.save(str(p/"ref.srt"))
        run(ffmpeg,"-v","error","-nostdin","-f","lavfi","-i","color=c=black:s=320x180:r=24:d=36",
            "-i",str(p/"ref.srt"),"-map","0:v","-map","1:s","-metadata:s:s:0",
            "language=eng","-c:v","libx264","-preset","ultrafast","-c:s","srt",str(p/"video.mkv"))
        for name, source, mode in [
            ("shifted.srt",make(2.5,ru=True),[]),
            ("drift.srt",make(1,25/23.976,ru=True),[]),
            ("shifted.ass",make(2.5,ru=True),[]),
            ("shifted.vtt",make(2.5,ru=True),[]),
            ("split.srt",make(2.5,ru=True),["--split-penalty","10"]),
        ]:
            src=p/name; out=p/("synced-"+name); source.save(str(src)); original=src.read_bytes()
            run(str(ffs),str(p/"video.mkv"),"-i",str(src),"-o",str(out),
                "--reference-stream","s:0","--ffmpeg-path",str(Path(ffmpeg).parent),
                "--max-offset-seconds","600","--output-encoding","utf-8",*mode)
            result=pysubs2.load(str(out)); assert len(result)==len(ref)
            error=max(abs(a.start-b.start) for a,b in zip(result,ref)); assert error<200
            assert all("Тестовая" in cue.text for cue in result) and src.read_bytes()==original
            print(f"{name}: {error} ms maximum start-time error")
if __name__=="__main__": main()
