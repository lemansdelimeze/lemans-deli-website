export type Campaign = {
  enabled: boolean; title_tr: string; title_en: string; title_ru: string;
  starts_at: string; ends_at: string; delivery_date: string;
  minimum: number; second_threshold: number; first_discount: number; second_discount: number;
  slots: string[]; updated_at: string; product_ids: number[];
};
export type Product = {
  id: number; name: string|null; name_tr: string|null; name_en: string|null; name_ru: string|null;
  description_tr: string|null; description_en: string|null; description_ru: string|null;
  portion: string|null; portion_en: string|null; portion_ru: string|null;
  price: number; category: string; active: boolean; image_url: string|null; allergens: string[]|null;
};
export type Zone = {id:number;name:string;minimum_order:number;delivery_fee:number};
export type Line = {menu_item_id:number;product_name:string;quantity:number;portion_label:string|null;unit_price:number;line_total:number};
export type PreorderEmailLog = { event:"customer_received"|"customer_confirmed"|"customer_cancelled"|"merchant_received";status:"sending"|"sent"|"failed";attempted_at:string;sent_at:string|null;last_error:string|null };
export type Preorder = {
  id:string;reference:string;campaign_title:string;delivery_date:string;slot:string;customer_name:string;
  customer_phone:string;customer_email:string|null;order_type:"pickup"|"delivery";delivery_zone_name:string|null;
  address:string|null;note:string|null;items:Line[];subtotal:number;discount_percent:number;discount_amount:number;
  delivery_fee:number;total:number;status:"pending"|"confirmed"|"cancelled"|"delivered";pos_order_id:number|null;created_at:string;email_log?:PreorderEmailLog[];
};
export const money = (v:number) => new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY"}).format(v);
export function publicCampaign(c: Campaign) {
  const { product_ids, ...safe }=c;
  void product_ids;
  return safe;
}
export function isOpen(c: Campaign, now = Date.now()) {
  return c.enabled && now >= Date.parse(c.starts_at) && now < Date.parse(c.ends_at) &&
    new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(now) <= c.delivery_date;
}
export function totals(c: Pick<Campaign,"minimum"|"second_threshold"|"first_discount"|"second_discount">, rows: {price:number;quantity:number}[], fee=0) {
  const cents=rows.reduce((sum,r)=>sum+Math.round(r.price*100)*r.quantity,0);
  const percent=cents>=Math.round(c.second_threshold*100)?c.second_discount:cents>=Math.round(c.minimum*100)?c.first_discount:0;
  const discount=Math.round(cents*percent/100);
  return {subtotal:cents/100,percent,discount:discount/100,fee,total:(cents-discount+Math.round(fee*100))/100};
}
export function production(orders: Preorder[]) {
  const grouped = new Map<string, {name:string;portion:string;quantity:number}>();
  for(const o of orders.filter(o=>o.status==="confirmed")) for (const line of o.items) {
    const key=JSON.stringify([line.menu_item_id,line.portion_label]);
    const current=grouped.get(key);
    grouped.set(key,{name:line.product_name,portion:line.portion_label||"",quantity:(current?.quantity||0)+line.quantity});
  }
  return [...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name,"tr"));
}
