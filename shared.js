const CFG = window.WARUNG_CONFIG;
const { Client, Databases, ID, Query } = Appwrite;
const client = new Client().setEndpoint(CFG.APPWRITE_ENDPOINT).setProject(CFG.APPWRITE_PROJECT);
const dbApp = new Databases(client);
const DB_ID = CFG.DB_ID;
const COL = CFG.COL;
function colId(k){ return COL[k]||k; }
let KODE = localStorage.getItem('kode_warung') || CFG.KODE_DEFAULT;
let db = {dapurs:[], menus:[], mejas:[], stafs:[], orders:[]};
let unsubscribe = null;
function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function escAttr(s){ return String(s||'').replace(/'/g,"\\'").replace(/"/g,'&quot;'); }
function toAngka(v){ if(v===null||v===undefined||v==='') return 0; let n=parseInt(String(v).replace(/[^0-9-]/g,'')); return isNaN(n)?0:n; }
function tanggalJakarta(d){ try{ return new Date(d).toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'}); }catch(e){ return new Date(d).toISOString().slice(0,10); } }
function tanggalJakartaHariIni(off){ let d=new Date(); d.setDate(d.getDate()+(off||0)); return d.toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'}); }
async function getAll(col){ let semua=[],offset=0; while(true){ try{ const r=await dbApp.listDocuments(DB_ID,colId(col),[Query.equal('kedai',KODE),Query.limit(100),Query.offset(offset),Query.orderDesc('$createdAt')]); let docs=r.documents||[]; semua=semua.concat(docs); if(docs.length<100) break; offset+=100; if(offset>10000) break; }catch(e){ break; } } return semua; }
async function addDoc(col,data){ return await dbApp.createDocument(DB_ID,colId(col),ID.unique(),{...data,kedai:KODE}); }
async function delDoc(col,id){ return await dbApp.deleteDocument(DB_ID,colId(col),id); }
async function updDoc(col,id,data){ return await dbApp.updateDocument(DB_ID,colId(col),id,data); }
async function loadAll(onLoad){
  try{
    let d=await getAll('dapurs'), m=await getAll('menus'), mj=await getAll('mejas'), s=await getAll('stafs'), o=await getAll('orders');
    db.dapurs=d.map(x=>({id:x.$id,nama:x.nama}));
    db.menus=m.map(x=>({id:x.$id,n:x.nama,h:toAngka(x.harga),modal:toAngka(x.modal),d:x.dapur}));
    db.mejas=mj.map(x=>({id:x.$id,nama:x.nama}));
    db.stafs=s.map(x=>({id:x.$id,n:x.nama,p:x.peran}));
    db.orders=o.map(x=>({id:x.$id,meja:x.meja,menu:x.menu,qty:toAngka(x.qty)||1,status:x.status,created:x.$createdAt,harga:toAngka(x.harga),total:toAngka(x.total),pelayan:x.pelayan||'',kasir:x.kasir||'',bayar:x.bayar||''}));
    let el=document.getElementById('statusKonek'); if(el) el.innerHTML='Status: <span class="dot on"></span> Tersambung • '+KODE+' • Menu: '+db.menus.length+' • Order: '+db.orders.length;
    let el2=document.getElementById('lastUpdate'); if(el2) el2.innerText='Terakhir update: '+new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB';
    if(onLoad) onLoad();
  }catch(e){ let el=document.getElementById('statusKonek'); if(el) el.innerHTML='Status: <span class="dot off"></span> Gagal: '+e.message; }
}
function startPush(onPush){
  if(unsubscribe) unsubscribe();
  unsubscribe=client.subscribe([`databases.${DB_ID}.collections.${COL.dapurs}.documents`,`databases.${DB_ID}.collections.${COL.menus}.documents`,`databases.${DB_ID}.collections.${COL.mejas}.documents`,`databases.${DB_ID}.collections.${COL.stafs}.documents`,`databases.${DB_ID}.collections.${COL.orders}.documents`], async(res)=>{
    const p=res.payload; if(p&&p.kedai&&p.kedai!==KODE) return;
    await loadAll(onPush);
  });
}
async function batalOrder(id,after){ if(!confirm('Batalkan order ini? Tidak masuk omset.')) return; await updDoc('orders',id,{status:'batal'}); await loadAll(after); }
