export const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function fail(message,status=422){throw Object.assign(new Error(message),{publicStatus:status})}

export function validateMatch(stats,id){
  if(stats?.MatchId?.toLowerCase()!==id)fail("Match metadata does not match this ID.");
  const m=stats.MatchInfo;
  if(![25,41].includes(m?.GameVariantCategory)||!m.TeamsEnabled)
    fail("Unsupported mode. Choose a team Grifball match.");
  if(m.MapVariant?.AssetId!=="b529f70d-0989-4d74-b688-baf51ca20f60"||!uuid.test(m.MapVariant.VersionId))
    fail("Unsupported map. Only the verified Sigma Stadium map is available.");
  // Category 41 covers custom minigames. A Forge ruleset can have many
  // published copies. Require evidence inside the exact film before display.
  return {asset:m.MapVariant.AssetId,version:m.MapVariant.VersionId,
    checkRules:m.GameVariantCategory===41&&m.UgcGameVariant?.AssetId!=="6549a548-a83f-4b99-ae38-6c7ae04a1723"};
}
export function plan(film,id){
  const data=film?.CustomData;
  if(!data?.Chunks?.length)fail("No Theater film available. It may have expired.",404);
  if(data.MatchId?.toLowerCase()!==id)fail("Theater returned a different match.");
  if(data.FilmMajorVersion!==41)fail("This Theater film version is unsupported.");
  if(!data.HasGameEnded)fail("Match still in progress. Try again after it finishes.");
  if(!/^https:\/\/blobs-infiniteugc\.svc\.halowaypoint\.com(?::443)?\/ugcstorage\/film\/[a-f\d-]+\/[a-f\d-]+\/?$/i.test(film.BlobStoragePathPrefix))
    fail("Unsupported Theater storage location.");
  if(!Array.isArray(data.Chunks)||data.Chunks.length>256)fail("Recording exceeds the chunk limit.");
  let total=0;
  const parts=[...data.Chunks].sort((a,b)=>a.Index-b.Index).map((c,index)=>{
    const kind=c.ChunkType,size=c.ChunkSize;
    if(index!==c.Index||![1,2,3].includes(kind)||!Number.isSafeInteger(size)||size<1||
      !["filmChunk"+index,"/filmChunk"+index].includes(c.FileRelativePath))fail("Incomplete film manifest.");
    if(size>4000000||(total+=size)>46000000)fail("Film too large for browser import.");
    return {index,kind,size};
  });
  if(parts[0]?.kind!==1||!parts.some(p=>p.kind===2))fail("Missing film header or movement chunks.");
  return {prefix:film.BlobStoragePathPrefix.replace(/\/$/,""),parts,total};
}
