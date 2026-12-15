import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {validateMatch,plan} from "../lib/halo/film.mjs";
const read=file=>JSON.parse(readFileSync(file));
const stats=read(process.argv[2]),other=read(process.argv[3]);
const id=stats.MatchId;
assert.equal(validateMatch(stats,id).asset,stats.MatchInfo.MapVariant.AssetId);
assert.throws(()=>validateMatch(other,other.MatchId),/Unsupported mode/);
assert.throws(()=>validateMatch(stats,other.MatchId),/metadata/);
assert.throws(()=>plan(null,id),/expired/);
const film={BlobStoragePathPrefix:"https://blobs-infiniteugc.svc.halowaypoint.com/ugcstorage/film/"+id+"/"+id,
  CustomData:{MatchId:id,FilmMajorVersion:41,HasGameEnded:true,Chunks:[0,1,2].map(i=>({Index:i,ChunkType:i+1,ChunkSize:20,FileRelativePath:"/filmChunk"+i}))}};
assert.equal(plan(film,id).total,60);
assert.throws(()=>plan({...film,BlobStoragePathPrefix:"https://example.com/"},id),/storage/);
film.CustomData.Chunks[1].ChunkSize=5000000;
assert.throws(()=>plan(film,id),/too large/);
console.log("Verified mode rejection",other.MatchId,"and film validation.");
