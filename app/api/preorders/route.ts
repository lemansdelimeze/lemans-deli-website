import { createHash } from "node:crypto";
import { campaign, products, zones } from "@/lib/preorder-server";
import { isOpen, publicCampaign } from "@/lib/preorder";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendPosPush } from "@/lib/sendPosPush";
import { after } from "next/server";
import { sendNewPreorderNotifications } from "@/lib/preorder-email";

const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const bad=(error:string,status=400)=>json({error},status);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text=(x:unknown,max:number)=>typeof x==="string"&&x.trim().length<=max?x.trim():null;
const amount=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1e7;

export async function GET(request:Request) {
  try {
    const c=await campaign();
    if(!isOpen(c)||!c.product_ids.length) return json({open:false});
    const all=await products();
    const items=all.filter(p=>c.product_ids.includes(p.id));
    if(!items.length) return json({open:false});
    if(new URL(request.url).searchParams.get("summary")==="1") return json({open:true,campaign:publicCampaign(c)});
    return json({open:true,campaign:publicCampaign(c),products:items.map(({active,...p})=>{void active;return p;}),zones:await zones()});
  } catch {return json({open:false});} // A missing migration must not affect the regular menu.
}

export async function POST(request:Request) {
  try {
    const raw=await request.text();
    if(raw.length>24000) return bad("INVALID_ORDER",413);
    const body=JSON.parse(raw);
    if(!body||typeof body!=="object") return bad("INVALID_ORDER");
    const name=text(body.name,120),phone=text(body.phone,40),email=text(body.email??"",254),address=text(body.address??"",500),note=text(body.note??"",500),slot=text(body.slot,50);
    const normalizedPhone=phone?.replace(/[^\d+]/g,"")||"";
    if(!name||name.length<2||!/^\+?\d{7,15}$/.test(normalizedPhone)||email===null||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||address===null||note===null||!slot||
      !["tr","en","ru"].includes(body.locale)||!["pickup","delivery"].includes(body.orderType)||
      (body.orderType==="delivery"&&(address.length<8||!Number.isSafeInteger(body.deliveryZoneId)||body.deliveryZoneId<=0))||
      typeof body.key!=="string"||!uuid.test(body.key)||typeof body.revision!=="string"||!Number.isFinite(Date.parse(body.revision))||
      !amount(body.expectedTotal)||!Array.isArray(body.items)||body.items.length<1||body.items.length>60) return bad("INVALID_ORDER");
    const seen=new Set<number>();
    const items=[];
    for(const row of body.items) {
      if(!row||!Number.isSafeInteger(row.menuItemId)||row.menuItemId<=0||seen.has(row.menuItemId)||!Number.isInteger(row.quantity)||row.quantity<1||row.quantity>50||!amount(row.unitPrice)||row.unitPrice<=0) return bad("INVALID_ITEMS");
      seen.add(row.menuItemId);
      items.push({menuItemId:row.menuItemId,quantity:row.quantity,unitPrice:row.unitPrice});
    }
    items.sort((a,b)=>a.menuItemId-b.menuItemId);
    const order={name,phone:normalizedPhone,email,address:body.orderType==="delivery"?address:"",note,slot,locale:body.locale,orderType:body.orderType,deliveryZoneId:body.orderType==="delivery"?body.deliveryZoneId:null,revision:body.revision,expectedTotal:body.expectedTotal,items};
    const hash=createHash("sha256").update(JSON.stringify(order)).digest("hex");
    const {data,error}=await supabaseAdmin.rpc("place_preorder",{p_key:body.key,p_hash:hash,p_order:order});
    if(error) {
      const codes=["REQUEST_CONFLICT","CAMPAIGN_CLOSED","MENU_CHANGED","INVALID_SLOT","INVALID_ITEMS","MINIMUM_ORDER","INVALID_ZONE","INVALID_ORDER","TOO_MANY_ORDERS"];
      if(codes.includes(error.message)) return bad(error.message,error.message==="TOO_MANY_ORDERS"?429:409);
      console.error("Preorder creation failed",error.code);
      return bad("SERVER_ERROR",500);
    }
    if(!data.duplicate) after(async()=>{try {await sendPosPush({title:"Yeni ön sipariş",body:data.reference+" · "+data.total+" TL",tag:"preorder-"+data.reference,url:"/pos/preorders"});} catch {console.error("Preorder push failed");}});
    // Idempotent retries can recover missed background notifications.
    after(async()=>{try {await sendNewPreorderNotifications(data.reference);} catch {console.error("Preorder notifications failed");}});
    return json({reference:data.reference,total:data.total},201);
  } catch(error) {return bad(error instanceof SyntaxError?"INVALID_ORDER":"SERVER_ERROR",error instanceof SyntaxError?400:500);}
}
