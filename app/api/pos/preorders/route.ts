import { NextRequest } from "next/server";
import { staffForPrint } from "@/lib/pos/printJobs";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { campaign, products } from "@/lib/preorder-server";
import type { Campaign } from "@/lib/preorder";
import { sendCurrentPreorderNotification } from "@/lib/preorder-email";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function authorized(request:NextRequest) {
  const auth=await staffForPrint(request);
  if(!auth.userId) return false;
  const {data,error}=await supabaseAdmin.from("staff_profiles").select("role,active").eq("user_id",auth.userId).maybeSingle();
  return !error&&data?.active&&["cashier","admin","owner"].includes(data.role);
}
export async function GET(request:NextRequest) {
  if(!await authorized(request)) return json({error:"Yetkiniz yok."},403);
  try {
    const [c,p,orders]=await Promise.all([campaign(),products(),supabaseAdmin.from("preorders").select("id,reference,campaign_title,delivery_date,slot,customer_name,customer_phone,customer_email,order_type,delivery_zone_name,address,note,items,subtotal,discount_percent,discount_amount,delivery_fee,total,status,pos_order_id,created_at").order("created_at",{ascending:false}).limit(1000)]);
    if(orders.error) throw orders.error;
    // Keep POS usable even if the optional email migration has not been applied.
    const list=orders.data??[];
    const logs: {preorder_id:string;event:string;status:string;attempted_at:string;sent_at:string|null;last_error:string|null}[]=[];
    let emailLogAvailable=true;
    for(let i=0;i<list.length;i+=100){
      const result=await supabaseAdmin.from("preorder_email_log").select("preorder_id,event,status,attempted_at,sent_at,last_error").in("preorder_id",list.slice(i,i+100).map(o=>o.id));
      if(result.error) {emailLogAvailable=false;break;}
      logs.push(...(result.data??[]));
    }
    return json({campaign:c,products:p,orders:list.map(o=>({...o,email_log:emailLogAvailable?logs.filter(l=>l.preorder_id===o.id):undefined})),emailLogAvailable});
  } catch {return json({error:"Ön sipariş verileri yüklenemedi. SQL kurulumunu kontrol edin."},500);}
}
function validDate(s:unknown):s is string {
  return typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
export async function POST(request:NextRequest) {
  if(!await authorized(request)) return json({error:"Yetkiniz yok."},403);
  try {
    const body=await request.json();
    if(body.action==="save") {
      const s=body.campaign as Campaign;
      const validTitle=(x:unknown)=>typeof x==="string"&&x.trim().length>0&&x.length<=100;
      const validAmount=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)&&x>0&&x<=1e6&&Math.abs(x*100-Math.round(x*100))<0.0001;
      const validPercent=(x:unknown)=>typeof x==="number"&&Number.isInteger(x)&&x>=0&&x<=99;
      if(!s||typeof s.enabled!=="boolean"||!validTitle(s.title_tr)||!validTitle(s.title_en)||!validTitle(s.title_ru)||
        !validDate(s.delivery_date)||!Number.isFinite(Date.parse(s.starts_at))||!Number.isFinite(Date.parse(s.ends_at))||Date.parse(s.ends_at)<=Date.parse(s.starts_at)||
        Date.parse(s.ends_at)>=Date.parse(s.delivery_date+"T23:59:59+03:00")||
        !validAmount(s.minimum)||!validAmount(s.second_threshold)||s.second_threshold<s.minimum||
        !validPercent(s.first_discount)||!validPercent(s.second_discount)||s.second_discount<s.first_discount||
        !Array.isArray(s.slots)||s.slots.length<1||s.slots.length>24||s.slots.some(x=>typeof x!=="string"||!/^(?:[01]\d|2[0-3]):[0-5]\d[–-](?:[01]\d|2[0-3]):[0-5]\d$/.test(x)||x.slice(0,5)>=x.slice(6))||new Set(s.slots).size!==s.slots.length||
        !Array.isArray(s.product_ids)||s.product_ids.length>300||s.product_ids.some(x=>!Number.isSafeInteger(x)||x<=0)||new Set(s.product_ids).size!==s.product_ids.length||
        (s.enabled&&(!s.product_ids.length||Date.parse(s.ends_at)<=Date.now()))||typeof s.updated_at!=="string") return json({error:"Geçersiz kampanya ayarları. Tarihleri, saatleri, indirimleri ve ürünleri kontrol edin."},400);
      const allowed=new Set((await products()).map(p=>p.id));
      if(s.product_ids.some(id=>!allowed.has(id))) return json({error:"Sadece geçerli fiyatlı meze ve zeytinyağlı seçebilirsiniz."},400);
      const {data,error}=await supabaseAdmin.from("preorder_campaign").update({
        enabled:s.enabled,title_tr:s.title_tr.trim(),title_en:s.title_en.trim(),title_ru:s.title_ru.trim(),starts_at:s.starts_at,ends_at:s.ends_at,delivery_date:s.delivery_date,
        minimum:s.minimum,second_threshold:s.second_threshold,first_discount:s.first_discount,second_discount:s.second_discount,slots:s.slots,product_ids:s.product_ids,updated_at:new Date().toISOString()
      }).eq("id",1).eq("updated_at",s.updated_at).select("*").maybeSingle();
      if(error) throw error;
      if(!data) return json({error:"Kampanya başka bir oturumda değiştirildi. Yenileyin."},409);
      return json({campaign:data});
    }
    if(!["confirm","cancel","deliver","email"].includes(body.action)||typeof body.id!=="string"||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(body.id)) return json({error:"Geçersiz işlem."},400);
    if(body.action==="email"){
      if(body.audience!=="customer"&&body.audience!=="merchant")return json({error:"Geçersiz alıcı."},400);
      const emailStatus=await sendCurrentPreorderNotification(body.id,body.audience);
      return json({ok:true,emailStatus});
    }
    const {data,error}=await supabaseAdmin.rpc("transition_preorder",{p_id:body.id,p_action:body.action,p_payment:body.payment??null});
    if(error) {
      const messages:Record<string,string>={ORDER_NOT_FOUND:"Sipariş bulunamadı.",INVALID_STATUS:"Sipariş durumu değişmiş. Yenileyin.",TOO_EARLY:"Teslim tarihinden önce satış kapatılamaz.",INVALID_PAYMENT:"Tahsilat yöntemini seçin."};
      if(messages[error.message]) return json({error:messages[error.message]},409);
      console.error("Preorder transition failed",error.code);
      return json({error:"İşlem tamamlanamadı; POS ve stok kaydı oluşmadı. Tekrar deneyin."},500);
    }
    let emailStatus;
    if(body.action==="confirm"||body.action==="cancel"){
      // Transition has committed. A notification failure cannot undo it.
      try{emailStatus=await sendCurrentPreorderNotification(body.id,"customer");}
      catch{emailStatus="failed";}
    }
    return json({ok:true,posOrderId:data,emailStatus});
  } catch {return json({error:"İşlem başarısız oldu."},500);}
}
