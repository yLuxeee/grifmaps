use filmshell::{Chunk,Film,Event,Tick};
use serde::Serialize;
use serde_json::json;
use std::cell::RefCell;
thread_local! { static BUF: RefCell<Vec<u8>> = RefCell::new(Vec::new()); }

// One worker and module per import. Frames are length-prefixed with LE u32s.
#[no_mangle]
pub fn allocate(n:usize)->*mut u8 {
    BUF.with_borrow_mut(|b| {b.resize(n,0); b.as_mut_ptr()})
}
#[no_mangle]
pub fn output()->*const u8 { BUF.with_borrow(|b|b.as_ptr()) }
#[derive(Serialize)]
struct Point { tick:Tick,raw:[f64;2],yaw:Option<f64>,speed:Option<f64> }

fn convert(mut bytes:&[u8])->Option<Vec<u8>> {
    let mut chunks=Vec::new();
    while !bytes.is_empty() {
        let (head,rest)=bytes.split_at_checked(12)?;
        let mut words=head.chunks_exact(4).map(|w|u32::from_le_bytes(w.try_into().unwrap()));
        let (index,kind,size)=(words.next()?,words.next()?,words.next()?);
        let (data,tail)=rest.split_at_checked(size as usize)?;
        chunks.push(Chunk::from_manifest(index,kind,data).ok()?);
        bytes=tail;
    }
    let f=Film::from_chunks(chunks).ok()?;
    let mut states=serde_json::Map::new();
    for p in f.players(){
        if let Some(s)=f.player_state(p.id){
            states.insert(p.id.0.to_string(),json!({"held":s.held,"weapons":s.weapons}));
        }
    }
    let events:Vec<_>=f.events().iter().filter(|e|matches!(e.event,Event::Pickup(_)|Event::Kill(_)|Event::Action(_))).collect();
    let mut out=serde_json::to_vec(&json!({"header":f.header(),"players":f.players(),"events":events,"player_states":states,"scoreboard":f.scoreboard()})).ok()?;
    out.pop();
    out.extend_from_slice(br#","lives":["#);
    for (i,l) in f.lives().iter().enumerate(){
        if i!=0 {out.push(b',')}
        let samples:Vec<_>=l.samples.iter().map(|s|Point{tick:s.tick,raw:s.raw,yaw:s.yaw,speed:s.speed}).collect();
        serde_json::to_writer(&mut out,&(Life{player:l.player,death:l.death,samples})).ok()?;
    }
    out.extend_from_slice(b"]}");
    Some(out)
}
#[derive(Serialize)]
struct Life { player:Option<filmshell::PlayerId>,death:Option<Tick>,samples:Vec<Point> }
#[no_mangle]
pub fn decode()->usize {
    BUF.with_borrow_mut(|b|{
        *b=convert(b).unwrap_or_default();
        b.len()
    })
}
