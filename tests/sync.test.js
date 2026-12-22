"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const m=require("../main.js");
test("local files only",()=>{assert.equal(m.localPath("file:///tmp/Test%20one.mkv"),"/tmp/Test one.mkv");assert.equal(m.localPath("https://example.com/video"),null);});
test("selected external subtitle",()=>{assert.deepEqual(m.selectedExternal([{type:"sub",selected:true,external:true,lang:"rus","external-filename":"/tmp/abc.ass"}]),{path:"/tmp/abc.ass",lang:"ru"});});
test("skip forced and prefer language",()=>{
 const streams=[{codec_type:"subtitle",codec_name:"subrip",tags:{language:"eng"},disposition:{forced:1}},
 {codec_type:"subtitle",codec_name:"subrip",tags:{language:"eng",title:"SDH"}},
 {codec_type:"subtitle",codec_name:"ass",tags:{language:"rus"}},
 {codec_type:"subtitle",codec_name:"hdmv_pgs_subtitle",tags:{language:"rus"}}];
 const x=m.pickReferences(streams,"ru").references;
 assert.deepEqual(x.map(r=>r.ordinal),[2,1,3]);
});
test("PGS and audio fallback",()=>{
 const r=m.pickReferences([{codec_type:"subtitle",codec_name:"hdmv_pgs_subtitle",index:2},{codec_type:"audio",index:1}], "");
 assert.equal(r.references[0].type,"pgs");
 assert.ok(m.syncArgs("/a.mkv","/b.srt","/c.srt","/opt/homebrew/bin",r.references[0],0,false).includes("--pgs-ref-stream"));
 const fallback=m.syncArgs("/a.mkv","/b.srt","/c.srt","/opt/homebrew/bin",null,0,true);
 assert.ok(fallback.includes("--split-penalty"));assert.ok(fallback.includes("webrtc"));
});
test("do not overwrite files",()=>{assert.equal(m.uniqueOutput("/tmp/movie","srt", p=>p.endsWith(".synced.srt")),"/tmp/movie.synced-2.srt");});
test("audio reference follows selected stream",()=>{assert.equal(m.selectAudio([{type:"audio",selected:true,"ff-index":5}],[{index:3,ordinal:0},{index:5,ordinal:1}]),1);});

test("sidebar bridge binds fixed actions and reports status", async () => {
  const fs=require("node:fs"), vm=require("node:vm");
  const handlers={}, events={}, posts=[], menus=[], loads=[];
  const iina={
    core:{osd:()=>{}},mpv:{getString:()=>null},
    utils:{},file:{write:()=>{},exists:()=>false},
    console:{log:()=>{}},event:{on:(name,fn)=>events[name]=fn},menu:{item:(name, fn)=>({name,fn}),addItem:x=>menus.push(x)},
    sidebar:{onMessage:(name,fn)=>handlers[name]=fn,postMessage:(name,data)=>posts.push([name,data]),
      loadFile:path=>loads.push(path),show:()=>{}}
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../main.js"),"utf8"),{iina});
  assert.deepEqual(loads, []);
  assert.equal(typeof events["iina.window-loaded"],"function");
  events["iina.window-loaded"]();
  assert.deepEqual(loads, ["sidebar.html"]);
  menus.find(x=>x.name==="Show Sync Panel").fn();
  assert.deepEqual(loads, ["sidebar.html"]);
  assert.deepEqual(Object.keys(handlers).sort(),["ready","sync-audio","sync-cuts","sync-file","sync-selected"]);
  handlers.ready();
  assert.equal(posts.at(-1)[1].text,"Ready to synchronize");
  await handlers["sync-selected"]();
  assert.equal(posts.at(-1)[1].busy,false);
  assert.equal(posts.at(-1)[1].text,"Open a local video first");
  assert.ok(menus.some(x=>x.name==="Show Sync Panel"));
});
