import type { Preorder } from "./preorder";

export type EmailEvent = "customer_received" | "customer_confirmed" | "customer_cancelled" | "merchant_received";
export type EmailOrder = Preorder & { locale: "tr" | "en" | "ru" };
export type EmailState = "sent" | "already_sent" | "failed" | "sending" | "no_email" | "not_applicable";
const escape = (value:unknown) => String(value??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");

export function currentCustomerEvent(status:Preorder["status"]):EmailEvent|null {
  return status==="pending"?"customer_received":status==="confirmed"?"customer_confirmed":status==="cancelled"?"customer_cancelled":null;
}
export function eligible(order:EmailOrder,event:EmailEvent) {
  return event==="merchant_received"?order.status==="pending"||order.status==="confirmed":currentCustomerEvent(order.status)===event;
}

const copy = {
  tr: {
    customer_received:["Ön siparişinizi aldık","Ön siparişiniz bize ulaştı. Henüz kesinleşmedi; onay e-postamızı bekleyin."],
    customer_confirmed:["Ön siparişiniz onaylandı","Siparişiniz kesinleşti. Aşağıdaki teslim tarihi ve saat aralığı için hazırlayacağız."],
    customer_cancelled:["Ön siparişiniz iptal edildi","Siparişiniz iptal edilmiştir ve hazırlanmaya alınmayacaktır."],
    merchant_received:["Yeni ön sipariş kaydı","Yeni ön sipariş POS paneline kaydedildi. Siparişi ve durumunu Ön Siparişler ekranından kontrol edebilirsiniz."],
    hello:"Merhaba",reference:"Sipariş no",date:"Teslim tarihi",slot:"Saat aralığı (Türkiye saati)",method:"Teslim şekli",pickup:"Gel-al",delivery:"Paket servis",zone:"Teslimat bölgesi",address:"Teslimat adresi",customer:"Müşteri",phone:"Telefon",email:"E-posta",note:"Not",subtotal:"Ürün toplamı",discount:"Kampanya indirimi",fee:"Teslimat ücreti",total:"Toplam",pay:"Ödeme teslimatta alınacaktır.",details:"Sipariş içeriği",panel:"POS ön siparişlerini aç"
  },
  en: {
    customer_received:["We received your pre-order","Your pre-order request has reached us. It is not yet confirmed; please wait for our confirmation email."],
    customer_confirmed:["Your pre-order is confirmed","Your pre-order is confirmed. We will prepare it for the date and time slot shown below."],
    customer_cancelled:["Your pre-order was cancelled","Your pre-order has been cancelled and will not be prepared."],
    merchant_received:["New pre-order","A new pre-order is recorded in POS."],
    hello:"Hello",reference:"Order reference",date:"Collection / delivery date",slot:"Time slot (Türkiye time)",method:"Fulfilment",pickup:"Pickup",delivery:"Delivery",zone:"Delivery area",address:"Delivery address",customer:"Customer",phone:"Phone",email:"Email",note:"Note",subtotal:"Product subtotal",discount:"Campaign discount",fee:"Delivery fee",total:"Total",pay:"Payment is due on collection or delivery.",details:"Order details",panel:"Open POS pre-orders"
  },
  ru: {
    customer_received:["Мы получили ваш предзаказ","Ваш предзаказ получен, но ещё не подтверждён. Пожалуйста, дождитесь письма с подтверждением."],
    customer_confirmed:["Ваш предзаказ подтверждён","Ваш предзаказ подтверждён. Мы подготовим его к указанной дате и времени."],
    customer_cancelled:["Ваш предзаказ отменён","Ваш предзаказ отменён и не будет приготовлен."],
    merchant_received:["Новый предзаказ","Новый предзаказ записан в кассовой системе."],
    hello:"Здравствуйте",reference:"Номер заказа",date:"Дата получения",slot:"Время получения (время Турции)",method:"Получение",pickup:"Самовывоз",delivery:"Доставка",zone:"Район доставки",address:"Адрес доставки",customer:"Клиент",phone:"Телефон",email:"Email",note:"Комментарий",subtotal:"Стоимость блюд",discount:"Скидка",fee:"Доставка",total:"Итого",pay:"Оплата при получении.",details:"Состав заказа",panel:"Открыть предзаказы"
  }
} as const;

export function preorderEmail(order:EmailOrder,event:EmailEvent) {
  const merchant=event==="merchant_received";
  const locale=merchant?"tr":order.locale;
  const t=copy[locale]??copy.tr;
  const [title,intro]=t[event];
  const money=(n:number)=>new Intl.NumberFormat(locale,{style:"currency",currency:"TRY"}).format(n);
  const date=new Intl.DateTimeFormat(locale,{dateStyle:"long",timeZone:"Europe/Istanbul"}).format(new Date(order.delivery_date+"T12:00:00+03:00"));
  const details:[string,string][]=[
    [t.reference,order.reference],[t.date,date],[t.slot,order.slot],[t.method,order.order_type==="pickup"?t.pickup:t.delivery],
    ...(order.delivery_zone_name?[[t.zone,order.delivery_zone_name] as [string,string]]:[]),
    ...(order.address?[[t.address,order.address] as [string,string]]:[]),
    ...(merchant?[[t.customer,order.customer_name],[t.phone,order.customer_phone],...(order.customer_email?[[t.email,order.customer_email]]:[])] as [string,string][]:[]),
    ...(order.note?[[t.note,order.note] as [string,string]]:[])
  ];
  const totals:[string,string][]=[[t.subtotal,money(order.subtotal)],[t.discount+" (%"+order.discount_percent+")","−"+money(order.discount_amount)],[t.fee,money(order.delivery_fee)],[t.total,money(order.total)]];
  const greeting=merchant?"":t.hello+" "+order.customer_name+",";
  const pay=event==="customer_cancelled"?"":t.pay;
  const eventLines=order.items.map(x=>[x.quantity+" × "+x.product_name+(x.portion_label?" ("+x.portion_label+")":""),money(x.line_total)]);
  const table=(rows:readonly (readonly string[])[])=>rows.map(([key,value])=>'<tr><td style="padding:6px 0;color:#4a3534">'+escape(key)+'</td><td align="right" style="padding:6px 0;color:#2a1711;font-weight:600">'+escape(value)+'</td></tr>').join("");
  const subject=title+" · "+order.reference;
  const html='<div style="margin:0;padding:24px 12px;background:#f4efe5;font-family:Arial,sans-serif;color:#2a1711"><div style="max-width:600px;margin:auto;background:#fff;border:1px solid #e8dacf;border-radius:20px;overflow:hidden"><div style="padding:24px;text-align:center"><img src="https://lemansdeli.com/logo-horizontal.png" alt="Leman’s Deli" width="230" style="display:block;margin:auto;max-width:90%;height:auto"></div><div style="background:#641e2c;color:#fff;padding:22px;text-align:center"><h1 style="font-size:24px;margin:0">'+escape(title)+'</h1></div><div style="padding:24px"><p>'+escape(greeting)+'</p><p style="line-height:1.55">'+escape(intro)+'</p><table width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;border-bottom:1px solid #e8dacf;padding-bottom:12px">'+table(details)+'</table><h2 style="font-size:17px;color:#641e2c">'+escape(t.details)+'</h2><table width="100%" cellspacing="0" cellpadding="0" style="font-size:14px">'+table(eventLines)+'</table><table width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;border-top:1px solid #e8dacf;margin-top:12px">'+table(totals)+'</table><p style="font-weight:600">'+escape(pay)+'</p>'+(merchant?'<p><a href="https://lemansdeli.com/pos/preorders" style="color:#641e2c">'+escape(t.panel)+'</a></p>':'')+'</div><div style="text-align:center;padding:18px;background:#f4efe5;font-size:12px">Leman’s Deli · Kaş<br>+90 530 700 57 04 · info@lemansdeli.com</div></div></div>';
  const text=[title,greeting,intro,...details.map(([k,v])=>k+": "+v),t.details,...eventLines.map(([k,v])=>k+": "+v),...totals.map(([k,v])=>k+": "+v),pay,merchant?"https://lemansdeli.com/pos/preorders":"","Leman’s Deli · +90 530 700 57 04"].filter(Boolean).join("\n");
  return {subject,html,text};
}
