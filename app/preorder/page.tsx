"use client";
import { useEffect,useRef,useState,type FormEvent } from "react";
import { useLanguage } from "@/components/LanguageContext";
import { money,totals,type Campaign,type Product,type Zone } from "@/lib/preorder";

const copy={
 tr:{back:"Normal menü",loading:"Menü yükleniyor…",closed:"Ön sipariş şu anda açık değil.",intro:"Sofranız için mezelerinizi seçin. Tek bir paket oluşturun; siparişiniz bizim onayımızla kesinleşir.",until:"Son sipariş",deliveryDate:"Teslim tarihi",meze:"Mezeler",zeytinyagli:"Zeytinyağlılar",portion:"Porsiyon",allergens:"Alerjenler",cart:"Siparişiniz",subtotal:"Ürün tutarı",discount:"Kampanya indirimi",fee:"Teslimat ücreti",total:"Ödenecek tutar",minimum:"Minimum sipariş",more:"Bir üst indirim için gereken tutar",pickup:"Gel-al",delivery:"Paket servis",zone:"Teslimat bölgesi",select:"Seçin",slot:"Teslimat saat aralığı",name:"Ad soyad",phone:"Telefon",email:"E-posta (isteğe bağlı)",address:"Teslimat adresi",note:"Sipariş notu (isteğe bağlı)",pay:"Ödeme teslimatta alınır. Diğer indirimlerle birleştirilemez.",submit:"Ön siparişi gönder",sending:"Gönderiliyor…",success:"Ön siparişiniz alındı!",pending:"Onay için sizinle iletişime geçeceğiz. Bu aşamada ödeme alınmadı.",reference:"Sipariş numarası",retry:"Sipariş gönderilemedi. Lütfen bilgileri kontrol edip tekrar deneyin.",changed:"Kampanya, fiyat veya ürün değişti. Menü yenilendi; tutarı kontrol edin.",limit:"Çok fazla sipariş denemesi. Lütfen daha sonra tekrar deneyin.",required:"Minimum ürün tutarı",unavailable:"Kampanya kapandı",empty:"Henüz ürün seçmediniz."},
 en:{back:"Regular menu",loading:"Loading menu…",closed:"Pre-orders are currently closed.",intro:"Choose mezes for your festive table. Build your own package; your order is subject to our confirmation.",until:"Order by",deliveryDate:"Collection / delivery date",meze:"Mezes",zeytinyagli:"Olive oil dishes",portion:"Portion",allergens:"Allergens",cart:"Your order",subtotal:"Product subtotal",discount:"Campaign discount",fee:"Delivery fee",total:"Total payable",minimum:"Minimum order",more:"Add this amount for the next discount",pickup:"Pickup",delivery:"Delivery",zone:"Delivery area",select:"Select",slot:"Time slot",name:"Full name",phone:"Phone",email:"Email (optional)",address:"Delivery address",note:"Order note (optional)",pay:"Pay on collection or delivery. Cannot be combined with other discounts.",submit:"Submit pre-order",sending:"Submitting…",success:"Pre-order received!",pending:"We will contact you to confirm. No payment has been taken.",reference:"Order reference",retry:"Could not submit. Check your details and try again.",changed:"Prices, products or campaign changed. Please review the refreshed menu.",limit:"Too many order attempts. Please try again later.",required:"Minimum product subtotal",unavailable:"Campaign closed",empty:"No products selected yet."},
 ru:{back:"Обычное меню",loading:"Загрузка меню…",closed:"Предзаказы сейчас закрыты.",intro:"Выберите закуски для праздничного стола. Мы свяжемся с вами для подтверждения заказа.",until:"Приём заказов до",deliveryDate:"Дата получения",meze:"Мезе",zeytinyagli:"Блюда с оливковым маслом",portion:"Порция",allergens:"Аллергены",cart:"Ваш заказ",subtotal:"Стоимость блюд",discount:"Скидка",fee:"Доставка",total:"К оплате",minimum:"Минимальный заказ",more:"До следующей скидки",pickup:"Самовывоз",delivery:"Доставка",zone:"Район доставки",select:"Выберите",slot:"Время получения",name:"Имя и фамилия",phone:"Телефон",email:"Email (необязательно)",address:"Адрес доставки",note:"Комментарий (необязательно)",pay:"Оплата при получении. Не суммируется с другими скидками.",submit:"Отправить предзаказ",sending:"Отправка…",success:"Предзаказ получен!",pending:"Мы свяжемся с вами для подтверждения. Оплата не списана.",reference:"Номер заказа",retry:"Не удалось отправить. Проверьте данные и повторите попытку.",changed:"Цены, блюда или условия изменились. Проверьте обновлённое меню.",limit:"Слишком много попыток. Повторите позже.",required:"Минимальная стоимость блюд",unavailable:"Приём заказов закрыт",empty:"Вы ещё не выбрали блюда."}
};
const field="w-full rounded-xl border border-[#6e1f12]/20 bg-white px-3 py-3 text-sm";
const allergenMap:Record<string,[string,string,string]>={dairy:["Süt ürünleri","Dairy","Молочные продукты"],eggs:["Yumurta","Egg","Яйца"],peanuts:["Yer fıstığı","Peanuts","Арахис"],milk:["Süt","Milk","Молоко"],gluten:["Gluten","Gluten","Глютен"],egg:["Yumurta","Egg","Яйца"],nuts:["Sert kabuklu yemişler","Tree nuts","Орехи"],peanut:["Yer fıstığı","Peanuts","Арахис"],sesame:["Susam","Sesame","Кунжут"],celery:["Kereviz","Celery","Сельдерей"],soy:["Soya","Soy","Соя"],mustard:["Hardal","Mustard","Горчица"],fish:["Balık","Fish","Рыба"],shellfish:["Kabuklu deniz ürünleri","Shellfish","Моллюски и ракообразные"]};
export default function PreorderPage() {
  const {language,setLanguage}=useLanguage(), t=copy[language];
  const [data,setData]=useState<{open:boolean;campaign?:Campaign;products?:Product[];zones?:Zone[]}|null>(null);
  const [quantities,setQuantities]=useState<Record<number,number>>({});
  const [orderType,setOrderType]=useState<"pickup"|"delivery">("pickup");
  const [zoneId,setZoneId]=useState(0),[slot,setSlot]=useState("");
  const [name,setName]=useState(""),[phone,setPhone]=useState(""),[email,setEmail]=useState(""),[address,setAddress]=useState(""),[note,setNote]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[success,setSuccess]=useState<{reference:string;total:number}|null>(null);
  const attempt=useRef<{fingerprint:string;key:string}|null>(null), submitting=useRef(false);
  async function load() {
    try {
      const result=await fetch("/api/preorders",{cache:"no-store"}).then(r=>r.json());
      setData(result);
    } catch {setData({open:false});}
  }
  useEffect(()=>{void Promise.resolve().then(load);},[]);
  const c=data?.campaign, products=data?.products||[], zones=data?.zones||[];
  const selected=products.filter(p=>(quantities[p.id]||0)>0).map(p=>({...p,quantity:quantities[p.id]}));
  const zone=orderType==="delivery"?zones.find(z=>z.id===zoneId):null;
  const quote=c?totals(c,selected,Number(zone?.delivery_fee||0)):null;
  const minimum=Math.max(Number(c?.minimum||0),Number(zone?.minimum_order||0));
  const canSubmit=Boolean(c&&quote&&quote.subtotal>=minimum&&c.slots.includes(slot)&&(orderType==="pickup"||zone));
  const local=(p:Product,base:"name"|"description"|"portion")=>{
    if(base==="name")return p[("name_"+language) as "name_tr"|"name_en"|"name_ru"]||p.name_tr||p.name||"";
    if(base==="description")return p[("description_"+language) as "description_tr"|"description_en"|"description_ru"]||p.description_tr||"";
    return language==="tr"?p.portion||"":p[("portion_"+language) as "portion_en"|"portion_ru"]||p.portion||"";
  };
  async function submit(event:FormEvent) {
    event.preventDefault();
    if(!canSubmit||!c||!quote||submitting.current)return;
    submitting.current=true;setBusy(true);setError("");
    try {
      const payload={name,phone,email,address,note,locale:language,orderType,deliveryZoneId:zoneId,slot,revision:c.updated_at,expectedTotal:quote.total,items:selected.map(p=>({menuItemId:p.id,quantity:p.quantity,unitPrice:Math.round(p.price*100)/100}))};
      const fingerprint=JSON.stringify(payload);
      if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,key:crypto.randomUUID()};
      const res=await fetch("/api/preorders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,key:attempt.current.key})});
      const result=await res.json();
      if(res.ok){setSuccess(result);return;}
      if(result.error==="MENU_CHANGED"||result.error==="INVALID_ITEMS"||result.error==="INVALID_SLOT"||result.error==="INVALID_ZONE"){setError("changed");await load();}
      else setError(result.error==="CAMPAIGN_CLOSED"?"unavailable":result.error==="TOO_MANY_ORDERS"?"limit":"retry");
    }catch{setError("retry");}finally{submitting.current=false;setBusy(false);}
  }
  const errorText=error==="changed"?t.changed:error==="unavailable"?t.unavailable:error==="limit"?t.limit:t.retry;
  const date=new Intl.DateTimeFormat(language,{dateStyle:"long",timeZone:"Europe/Istanbul"});
  const deadline=new Intl.DateTimeFormat(language,{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Istanbul"});
  return <main className="min-h-screen bg-[#f4efe5] text-[#292821]">
    <header className="border-b border-[#6e1f12]/15 bg-[#f4efe5] px-4 py-4"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3"><a href="/menu"><img src="/logo-horizontal.png" alt="Leman's Deli" className="w-44 sm:w-56"/></a><div className="flex items-center gap-3"><a href="/menu" className="text-sm font-bold text-[#6e1f12]">{t.back}</a>{(["tr","en","ru"] as const).map(l=><button key={l} aria-pressed={l===language} onClick={()=>setLanguage(l)} className={"rounded-full px-3 py-2 text-xs font-bold "+(l===language?"bg-[#641e2c] text-white":"bg-white")}>{l.toUpperCase()}</button>)}</div></div></header>
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6">
      {success?<section className="mx-auto max-w-lg rounded-3xl bg-white p-8 text-center shadow-sm"><h1 className="text-2xl font-bold text-[#641e2c]">{t.success}</h1><p className="mt-3">{t.pending}</p><p className="mt-5 text-sm">{t.reference}</p><p className="text-xl font-bold">{success.reference}</p><p className="mt-4 font-bold">{t.total}: {money(success.total)}</p><a href="/menu" className="mt-6 inline-block rounded-xl bg-[#641e2c] px-6 py-3 !text-white">{t.back}</a></section>
      :!data?<p className="py-20 text-center">{t.loading}</p>:!data.open||!c||!quote?<section className="rounded-2xl bg-white p-8 text-center"><h1 className="text-xl font-bold">{t.closed}</h1><a className="mt-4 inline-block underline" href="/menu">{t.back}</a></section>:<>
        <section className="rounded-3xl bg-[#641e2c] px-6 py-8 !text-[#fff3df] sm:px-10">
          <p className="text-sm font-semibold">{t.deliveryDate}: {date.format(new Date(c.delivery_date+"T12:00:00+03:00"))}</p>
          <h1 style={{fontFamily:'"American Typewriter","Courier New",monospace'}} className="mt-2 text-3xl font-bold sm:text-5xl">{c[("title_"+language) as "title_tr"|"title_en"|"title_ru"]}</h1>
          <p className="mt-3 max-w-xl text-sm">{t.intro}</p>
          <div className="mt-5 flex flex-wrap gap-3"><div className="rounded-xl bg-white/10 p-3"><strong className="text-2xl">−{c.first_discount}%</strong><p className="text-sm">{money(c.minimum)}+</p></div><div className="rounded-xl bg-white/10 p-3"><strong className="text-2xl">−{c.second_discount}%</strong><p className="text-sm">{money(c.second_threshold)}+</p></div></div>
          <p className="mt-4 text-sm">{t.until}: {deadline.format(new Date(c.ends_at))}</p>
        </section>
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section>
          {(["meze","zeytinyagli"] as const).map(cat=>products.some(p=>p.category===cat)&&<div key={cat} className="mb-6"><h2 className="mb-3 text-xl font-bold text-[#641e2c]">{t[cat]}</h2><div className="grid gap-3 sm:grid-cols-2">
            {products.filter(p=>p.category===cat).map(p=><article key={p.id} className="overflow-hidden rounded-2xl border border-[#6e1f12]/10 bg-white shadow-sm">
              {p.image_url&&<img src={p.image_url} alt={local(p,"name")} loading="lazy" className="aspect-[5/3] w-full object-cover"/>}
              <div className="p-4"><h3 className="font-bold">{local(p,"name")}</h3><p className="mt-1 text-xs opacity-70">{local(p,"portion")||t.portion} · {money(p.price)}</p>{local(p,"description")&&<p className="mt-2 text-sm opacity-75">{local(p,"description")}</p>}
              {p.allergens?.length?<p className="mt-2 text-xs text-[#6e1f12]">{t.allergens}: {p.allergens.map(a=>allergenMap[a.trim().toLowerCase()]?.[language==="tr"?0:language==="en"?1:2]||a).join(", ")}</p>:null}
              <div className="mt-3 flex items-center justify-between gap-2"><span className="font-bold text-[#641e2c]">{money(p.price*(quantities[p.id]||1))}</span><div className="flex items-center rounded-full border border-[#641e2c]/20"><button aria-label={local(p,"name")+" −"} disabled={!quantities[p.id]||busy} onClick={()=>setQuantities(q=>({...q,[p.id]:Math.max(0,(q[p.id]||0)-1)}))} className="px-4 py-2 font-bold disabled:opacity-30">−</button><span className="min-w-6 text-center tabular-nums">{quantities[p.id]||0}</span><button aria-label={local(p,"name")+" +"} disabled={(quantities[p.id]||0)>=50||busy} onClick={()=>setQuantities(q=>({...q,[p.id]:Math.min(50,(q[p.id]||0)+1)}))} className="px-4 py-2 font-bold text-[#641e2c] disabled:opacity-30">+</button></div></div></div></article>)}
          </div></div>)}
          </section>
          <form onSubmit={submit} id="preorder-cart" className="rounded-2xl border border-[#641e2c]/15 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-bold text-[#641e2c]">{t.cart}</h2>
            {selected.length?selected.map(p=><div key={p.id} className="flex justify-between gap-2 border-b border-black/5 py-2 text-sm"><span>{p.quantity} × {local(p,"name")}</span><strong>{money(p.price*p.quantity)}</strong></div>):<p className="py-3 text-sm opacity-60">{t.empty}</p>}
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between"><span>{t.subtotal}</span><strong>{money(quote.subtotal)}</strong></div>
              <div className="flex justify-between text-green-800"><span>{t.discount} ({quote.percent}%)</span><strong>−{money(quote.discount)}</strong></div>
              <div className="flex justify-between"><span>{t.fee}</span><strong>{money(quote.fee)}</strong></div>
              <div className="flex justify-between border-t border-black/10 pt-2 text-lg font-bold"><span>{t.total}</span><span>{money(quote.total)}</span></div>
              {quote.subtotal<minimum?<p className="rounded-xl bg-amber-50 p-3 text-[#754712]">{t.required}: {money(minimum)}</p>:quote.subtotal<c.second_threshold?<p className="rounded-xl bg-green-50 p-3 text-green-800">{t.more}: {money(c.second_threshold-quote.subtotal)}</p>:null}
            </div>
            <fieldset disabled={busy} className="mt-5 space-y-3">
              <div className="grid grid-cols-2 gap-2">{(["pickup","delivery"] as const).map(v=><button type="button" key={v} onClick={()=>setOrderType(v)} aria-pressed={orderType===v} className={"rounded-xl border px-2 py-3 text-sm font-bold "+(orderType===v?"bg-[#641e2c] text-white":"bg-white")}>{t[v]}</button>)}</div>
              {orderType==="delivery"&&<><label className="block text-sm font-bold">{t.zone}<select required className={field} value={zoneId||""} onChange={e=>setZoneId(Number(e.target.value))}><option value="">{t.select}</option>{zones.map(z=><option key={z.id} value={z.id}>{z.name} · {money(z.delivery_fee)}</option>)}</select></label><label className="block text-sm font-bold">{t.address}<textarea className={field} value={address} required minLength={8} maxLength={500} onChange={e=>setAddress(e.target.value)}/></label></>}
              <label className="block text-sm font-bold">{t.slot}<select required className={field} value={slot} onChange={e=>setSlot(e.target.value)}><option value="">{t.select}</option>{c.slots.map(s=><option key={s}>{s}</option>)}</select></label>
              <label className="block text-sm font-bold">{t.name}<input className={field} required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={e=>setName(e.target.value)}/></label>
              <label className="block text-sm font-bold">{t.phone}<input className={field} type="tel" required minLength={7} maxLength={40} autoComplete="tel" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
              <label className="block text-sm font-bold">{t.email}<input className={field} type="email" maxLength={254} autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
              <label className="block text-sm font-bold">{t.note}<textarea className={field} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
              <p className="text-xs opacity-70">{t.pay}</p>
              {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorText}</p>}
              <button type="submit" disabled={!canSubmit||busy} className="w-full rounded-xl bg-[#641e2c] py-4 font-bold text-white disabled:opacity-40">{busy?t.sending:t.submit}</button>
            </fieldset>
          </form>
        </div>
        {selected.length>0&&<a href="#preorder-cart" className="fixed bottom-3 left-3 right-3 z-20 flex items-center justify-between rounded-xl bg-[#641e2c] px-4 py-3 text-sm font-bold !text-white shadow-lg lg:hidden">{t.cart} ({selected.reduce((n,p)=>n+p.quantity,0)}) <span>{money(quote.total)} →</span></a>}
      </>}
    </div>
  </main>;
}
