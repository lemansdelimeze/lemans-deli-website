"use client";
import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/lib/supabase";
import { money,production,type Campaign,type Product,type Preorder,type PreorderEmailLog } from "@/lib/preorder";
import { currentCustomerEvent,type EmailState } from "@/lib/preorder-email-content";

const field="w-full rounded-xl border border-[#6e1f12]/20 bg-white px-3 py-2 text-sm";
const button="rounded-xl border border-[#6e1f12]/20 bg-white px-4 py-2 text-sm font-bold text-[#641e2c] disabled:opacity-40";
const primary="rounded-xl bg-[#641e2c] px-4 py-2 text-sm font-bold !text-white disabled:opacity-40";
const statusLabels={pending:"Onay bekliyor",confirmed:"Onaylandı",cancelled:"İptal edildi",delivered:"Teslim edildi"};
const statusStyle={pending:"bg-amber-100 text-amber-800",confirmed:"bg-green-100 text-green-800",cancelled:"bg-red-100 text-red-800",delivered:"bg-slate-100 text-slate-700"};
function localTime(value:string) {return new Date(Date.parse(value)+3*3600_000).toISOString().slice(0,16);}
function dateLabel(value:string){return new Date(value+"T12:00:00+03:00").toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"});}
function productionAmount(portion:string,qty:number){
  const m=portion.match(/^\s*(\d+(?:[.,]\d+)?)\s*(gr|g|kg|adet)\s*$/i);
  if(!m)return qty+" porsiyon";
  const n=Number(m[1].replace(",","."))*qty;
  if(m[2].toLowerCase()==="adet")return n.toLocaleString("tr-TR")+" adet";
  const grams=m[2].toLowerCase()==="kg"?n*1000:n;
  return grams>=1000?(grams/1000).toLocaleString("tr-TR")+" kg":grams.toLocaleString("tr-TR")+" g";
}
function emailLabel(log:PreorderEmailLog|undefined) {
  if(!log)return "Gönderim kaydı yok";
  if(log.status==="sent")return "E-posta servisine iletildi";
  if(log.status==="failed")return "Gönderilemedi"+(log.last_error?" ("+log.last_error+")":"");
  return "Gönderiliyor / yeniden deneyin";
}
const emailMessage:Record<EmailState,string>={sent:"E-posta servisine iletildi.",already_sent:"Bu e-posta daha önce servise iletilmiş.",failed:"E-posta gönderilemedi. Tekrar deneyin.",sending:"E-posta işleniyor; biraz sonra yenileyin.",no_email:"Müşteri e-posta adresi yok. Telefonla iletişime geçin.",not_applicable:"Bu sipariş durumunda e-posta gönderilmiyor."};
type Tab="orders"|"settings"|"production";
export default function PosPreorders(){
  const [tab,setTab]=useState<Tab>("orders"),[c,setC]=useState<Campaign|null>(null),[products,setProducts]=useState<Product[]>([]),[orders,setOrders]=useState<Preorder[]>([]);
  const [slots,setSlots]=useState(""),[date,setDate]=useState(""),[status,setStatus]=useState("all"),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[dirty,setDirty]=useState(false);
  const [payment,setPayment]=useState<Record<string,string>>({});
  const [emailLogAvailable,setEmailLogAvailable]=useState(true);
  const request=useCallback(async (body?:unknown)=>{
    const {data:{session}}=await supabase.auth.getSession();
    const r=await fetch("/api/pos/preorders",{method:body?"POST":"GET",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+(session?.access_token||"")},...(body?{body:JSON.stringify(body)}:{})});
    const data=await r.json();
    if(!r.ok)throw new Error(data.error||"İşlem başarısız.");
    return data;
  },[]);
  const load=useCallback(async()=>{
    try{const d=await request();setC(d.campaign);setProducts(d.products);setOrders(d.orders);setEmailLogAvailable(d.emailLogAvailable!==false);setSlots(d.campaign.slots.join("\n"));setDate(previous=>previous||d.campaign.delivery_date);setDirty(false);setError("");}
    catch(e){setError(e instanceof Error?e.message:"Veriler yüklenemedi.");}finally{setLoading(false);}
  },[request]);
  useEffect(()=>{void Promise.resolve().then(load);},[load]);
  function patch<K extends keyof Campaign>(key:K,value:Campaign[K]){setC(old=>old?{...old,[key]:value}:old);setDirty(true);}
  async function save(){
    if(!c||busy)return;
    setBusy(true);setMessage("");setError("");
    try{
      const result=await request({action:"save",campaign:{...c,slots:slots.split("\n").map(s=>s.trim().replace(/\s*[–-]\s*/g,"–")).filter(Boolean)}});
      setC(result.campaign);setSlots(result.campaign.slots.join("\n"));setDate(result.campaign.delivery_date);setDirty(false);setMessage("Kampanya kaydedildi.");
    }catch(e){setError(e instanceof Error?e.message:"Kaydedilemedi.");}finally{setBusy(false);}
  }
  async function transition(o:Preorder,action:"confirm"|"cancel"|"deliver"){
    if(busy)return;
    if(action==="cancel"&&!window.confirm(o.reference+" iptal edilsin mi?"))return;
    if(action==="deliver"&&!window.confirm(o.reference+" teslim edildi ve "+money(o.total)+" tahsil edildi mi? POS satışı kapatılacak."))return;
    setBusy(true);setMessage("");setError("");
    try{
      const result=await request({action,id:o.id,payment:payment[o.id]||"cash"});await load();
      const prefix=action==="deliver"?"Teslimat POS satışına işlendi.":"Sipariş güncellendi.";
      const emailStatus=result.emailStatus as EmailState|undefined;
      if(emailStatus==="failed")setError(prefix+" "+emailMessage.failed);
      else setMessage(prefix+(emailStatus?" "+emailMessage[emailStatus]:""));
    }
    catch(e){setError(e instanceof Error?e.message:"İşlem başarısız.");}finally{setBusy(false);}
  }
  async function notify(o:Preorder,audience:"customer"|"merchant"){
    if(busy||dirty)return;
    setBusy(true);setMessage("");setError("");
    try{
      const result=await request({action:"email",id:o.id,audience});
      await load();
      const state=result.emailStatus as EmailState;
      if(state==="failed")setError(emailMessage.failed);
      else setMessage(emailMessage[state]||"E-posta durumu kontrol edildi.");
    }catch(e){setError(e instanceof Error?e.message:"E-posta gönderilemedi.");}finally{setBusy(false);}
  }
  function toggleProduct(id:number){if(c)patch("product_ids",c.product_ids.includes(id)?c.product_ids.filter(x=>x!==id):[...c.product_ids,id]);}
  const dateOrders=orders.filter(o=>o.delivery_date===date), visible=dateOrders.filter(o=>status==="all"||o.status===status), produced=production(dateOrders);
  const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Istanbul"});
  return <main className="min-h-screen bg-[#f4efe5] px-4 py-6 text-[#292821] print:bg-white print:p-0">
    <div className="mx-auto max-w-6xl">
      {orders.length===1000&&<p className="mb-3 rounded-xl bg-amber-100 p-3 text-sm print:hidden">En son 1.000 sipariş gösteriliyor.</p>}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden"><div><a href="/pos" className="text-sm font-bold text-[#641e2c]">← POS</a><h1 className="mt-2 text-3xl font-bold text-[#641e2c]">Ön Siparişler</h1></div><div className="flex flex-wrap gap-2"><a href="/preorder" target="_blank" rel="noreferrer" className={button}>Müşteri sayfası / manuel sipariş</a><button className={button} onClick={()=>{if(!dirty||window.confirm("Kaydedilmemiş değişiklikler silinecek. Yenilensin mi?"))void load();}}>Yenile</button></div></header>
      <nav className="mb-5 flex flex-wrap gap-2 print:hidden">{([["orders","Siparişler"],["settings","Kampanya ve ürünler"],["production","Mutfak üretim listesi"]] as const).map(([key,label])=><button key={key} onClick={()=>setTab(key)} className={tab===key?primary:button}>{label}</button>)}</nav>
      {error&&<p role="alert" className="mb-4 rounded-xl bg-red-100 p-3 text-red-800 print:hidden">{error}</p>}{message&&<p role="status" className="mb-4 rounded-xl bg-green-100 p-3 text-green-800 print:hidden">{message}</p>}
      {loading?<p>Yükleniyor…</p>:!c?null:tab==="settings"?<section className="rounded-2xl bg-white p-5 shadow-sm">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Kampanya ayarları</h2><label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={c.enabled} onChange={e=>patch("enabled",e.target.checked)}/> Yayında</label></div>
        <p className="mb-4 text-sm text-[#641e2c]">Günlük stok durumu bu kampanyaya uygulanmaz. Etkinleştirmeden önce ürünleri seçip kaydedin.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm font-bold">Başlık (TR)<input className={field} maxLength={100} value={c.title_tr} onChange={e=>patch("title_tr",e.target.value)}/></label>
          <label className="text-sm font-bold">Başlık (EN)<input className={field} maxLength={100} value={c.title_en} onChange={e=>patch("title_en",e.target.value)}/></label>
          <label className="text-sm font-bold">Başlık (RU)<input className={field} maxLength={100} value={c.title_ru} onChange={e=>patch("title_ru",e.target.value)}/></label>
          <label className="text-sm font-bold">Başlangıç (Türkiye saati)<input className={field} type="datetime-local" value={localTime(c.starts_at)} onChange={e=>e.target.value&&patch("starts_at",new Date(e.target.value+":00+03:00").toISOString())}/></label>
          <label className="text-sm font-bold">Son sipariş (Türkiye saati)<input className={field} type="datetime-local" value={localTime(c.ends_at)} onChange={e=>e.target.value&&patch("ends_at",new Date(e.target.value+":00+03:00").toISOString())}/></label>
          <label className="text-sm font-bold">Teslim tarihi<input className={field} type="date" value={c.delivery_date} onChange={e=>patch("delivery_date",e.target.value)}/></label>
          <label className="text-sm font-bold">Minimum sepet (TL)<input className={field} type="number" min="1" step="0.01" value={c.minimum} onChange={e=>patch("minimum",Number(e.target.value))}/></label>
          <label className="text-sm font-bold">İlk indirim (%)<input className={field} type="number" min="0" max="99" value={c.first_discount} onChange={e=>patch("first_discount",Number(e.target.value))}/></label>
          <label className="text-sm font-bold">İkinci eşik (TL)<input className={field} type="number" min="1" step="0.01" value={c.second_threshold} onChange={e=>patch("second_threshold",Number(e.target.value))}/></label>
          <label className="text-sm font-bold">İkinci indirim (%)<input className={field} type="number" min="0" max="99" value={c.second_discount} onChange={e=>patch("second_discount",Number(e.target.value))}/></label>
          <label className="text-sm font-bold sm:col-span-2">Teslimat saatleri (her satıra HH:MM–HH:MM)<textarea rows={4} className={field} value={slots} onChange={e=>{setSlots(e.target.value);setDirty(true);}}/></label>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5"><h3 className="text-lg font-bold">Ürünler ({c.product_ids.length} seçili)</h3><div className="flex gap-2"><button className={button} onClick={()=>patch("product_ids",products.map(p=>p.id))}>Tümünü seç</button><button className={button} onClick={()=>patch("product_ids",[])}>Seçimi kaldır</button></div></div>
        {(["meze","zeytinyagli"] as const).map(category=><div key={category} className="mt-4"><h4 className="mb-2 font-bold text-[#641e2c]">{category==="meze"?"Mezeler":"Zeytinyağlılar"}</h4><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{products.filter(p=>p.category===category).map(p=><label key={p.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-black/10 p-3"><input type="checkbox" checked={c.product_ids.includes(p.id)} onChange={()=>toggleProduct(p.id)} className="mt-1 size-4"/><div><p className="text-sm font-bold">{p.name_tr||p.name}</p><p className="text-xs">{p.portion||"Porsiyon"} · {money(p.price)}</p><p className={"text-xs "+(p.active?"text-green-700":"text-amber-700")}>{p.active?"Günlük menüde açık":"Günlük menüde kapalı"}</p></div></label>)}</div></div>)}
        <div className="sticky bottom-0 mt-5 flex items-center justify-end gap-3 border-t bg-white p-3"><span className="text-xs opacity-70">{dirty?"Kaydedilmemiş değişiklikler":""}</span><button className={primary} disabled={!dirty||busy} onClick={()=>void save()}>{busy?"Kaydediliyor…":"Kaydet"}</button></div>
      </section>:<>
        <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden"><label className="text-sm font-bold">Teslim tarihi<input type="date" className={field} value={date} onChange={e=>setDate(e.target.value)}/></label>
          {tab==="orders"&&<label className="text-sm font-bold">Durum<select className={field} value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Tümü</option>{Object.entries(statusLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
        </div>
        {tab==="production"?<section className="rounded-2xl bg-white p-5 print:p-0">
          <div className="flex items-center justify-between"><div><h2 className="text-2xl font-bold">Mutfak üretim listesi · {dateLabel(date)}</h2><p className="text-sm opacity-70">Yalnızca onaylı, henüz teslim edilmemiş siparişler · {dateOrders.filter(o=>o.status==="confirmed").length} sipariş</p></div><button className={button+" print:hidden"} onClick={()=>window.print()}>Yazdır</button></div>
          <table className="mt-5 w-full border-collapse text-left text-sm"><thead><tr className="border-b"><th className="py-2">Ürün</th><th>Porsiyon</th><th className="text-right">Porsiyon adedi</th><th className="text-right">Toplam miktar</th></tr></thead><tbody>{produced.map((r,i)=><tr key={i} className="border-b border-black/10"><td className="py-3">{r.name}</td><td>{r.portion||"—"}</td><td className="text-right">{r.quantity}</td><td className="text-right font-bold">{productionAmount(r.portion,r.quantity)}</td></tr>)}</tbody></table>
          {!produced.length&&<p className="mt-4 text-sm">Onaylanmış sipariş yok.</p>}
          {dateOrders.some(o=>o.status==="pending")&&<p className="mt-4 text-sm text-amber-800">Onay bekleyen {dateOrders.filter(o=>o.status==="pending").length} sipariş listeye dahil değildir.</p>}
        </section>:<>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Toplam",dateOrders.length],["Onay bekleyen",dateOrders.filter(o=>o.status==="pending").length],["Onaylı",dateOrders.filter(o=>o.status==="confirmed").length],["Öngörülen toplam",money(dateOrders.filter(o=>o.status==="confirmed"||o.status==="delivered").reduce((n,o)=>n+Number(o.total),0))]].map(([name,value])=><div key={name} className="rounded-xl bg-white p-4"><p className="text-xs opacity-70">{name}</p><p className="text-xl font-bold">{value}</p></div>)}</div>
        <div className="grid gap-3 lg:grid-cols-2">{!visible.length&&<p className="rounded-xl bg-white p-4">Bu tarihte seçili durumda sipariş yok.</p>}
        {visible.map(o=><article key={o.id} className="rounded-2xl bg-white p-5 shadow-sm"><div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold">{o.reference} · {o.customer_name}</h2><span className={"rounded-full px-3 py-1 text-xs font-bold "+statusStyle[o.status]}>{statusLabels[o.status]}</span></div>
          <p className="mt-1 text-sm">{dateLabel(o.delivery_date)} · {o.slot} · {o.order_type==="delivery"?"Paket servis":"Gel-al"}</p><p className="text-sm"><a href={"tel:"+o.customer_phone} className="font-bold underline">{o.customer_phone}</a>{o.customer_email?" · "+o.customer_email:""}</p>
          {o.address&&<p className="mt-1 text-sm">{o.delivery_zone_name}: {o.address}</p>}{o.note&&<p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm">{o.note}</p>}
          <div className="my-3 border-y border-black/10 py-2">{o.items.map((item,i)=><div key={i} className="flex justify-between gap-2 text-sm"><span>{item.quantity} × {item.product_name} {item.portion_label&&"("+item.portion_label+")"}</span><span>{money(item.line_total)}</span></div>)}</div>
          <div className="space-y-1 text-sm"><div className="flex justify-between"><span>Ürün tutarı</span><span>{money(o.subtotal)}</span></div><div className="flex justify-between text-green-800"><span>İndirim (%{o.discount_percent})</span><span>−{money(o.discount_amount)}</span></div><div className="flex justify-between"><span>Teslimat</span><span>{money(o.delivery_fee)}</span></div><div className="flex justify-between text-lg font-bold"><span>Tahsilat</span><span>{money(o.total)}</span></div></div>
          <div className="mt-4 rounded-xl border border-[#6e1f12]/10 bg-[#f4efe5]/50 p-3 text-xs">
            <p className="mb-2 font-bold text-[#641e2c]">E-posta bildirimleri</p>
            {!emailLogAvailable&&<p className="text-red-700">E-posta kayıtları yüklenemedi. Kurulumu kontrol edin.</p>}
            {currentCustomerEvent(o.status)&&<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span>Müşteri ({o.status==="pending"?"Alındı":o.status==="confirmed"?"Onay":"İptal"}): {o.customer_email?emailLabel(o.email_log?.find(l=>l.event===currentCustomerEvent(o.status))):"E-posta adresi yok"}</span>
              {o.customer_email&&o.email_log?.find(l=>l.event===currentCustomerEvent(o.status))?.status!=="sent"&&<button className={button} disabled={busy||dirty} onClick={()=>void notify(o,"customer")}>{o.status==="confirmed"?"Onay e-postasını gönder":o.status==="cancelled"?"İptal e-postasını gönder":"Alındı e-postasını gönder"}</button>}
            </div>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>İşletme (yeni sipariş): {emailLabel(o.email_log?.find(l=>l.event==="merchant_received"))}</span>
              {(o.status==="pending"||o.status==="confirmed")&&o.email_log?.find(l=>l.event==="merchant_received")?.status!=="sent"&&<button className={button} disabled={busy||dirty} onClick={()=>void notify(o,"merchant")}>İşletmeye bildir</button>}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {o.status==="pending"&&<button className={primary} disabled={busy||dirty} onClick={()=>void transition(o,"confirm")}>Onayla</button>}
            {(o.status==="pending"||o.status==="confirmed")&&<button className={button} disabled={busy||dirty} onClick={()=>void transition(o,"cancel")}>İptal et</button>}
            {o.status==="confirmed"&&<><select className="rounded-xl border bg-white px-2 py-2 text-sm" value={payment[o.id]||"cash"} onChange={e=>setPayment(p=>({...p,[o.id]:e.target.value}))}><option value="cash">Nakit</option><option value="card">Kart</option><option value="edenred">Edenred</option><option value="setcard">Setcard</option><option value="pluxee">Pluxee</option></select><button className={primary} disabled={busy||dirty||today<o.delivery_date} onClick={()=>void transition(o,"deliver")}>Teslim et ve POS satışını kapat</button></>}
            {o.pos_order_id&&<a href="/pos/orders" className="text-sm font-bold underline">POS adisyon #{o.pos_order_id}</a>}
          </div>{dirty&&<p className="mt-2 text-xs text-amber-800">Sipariş işlemlerinden önce kampanya değişikliklerini kaydedin.</p>}
        </article>)}</div>
        </>}
      </>}
    </div>
  </main>;
}
