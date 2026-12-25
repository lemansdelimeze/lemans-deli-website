import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "./supabaseAdmin";
import { currentCustomerEvent, eligible, preorderEmail, type EmailEvent, type EmailOrder, type EmailState } from "./preorder-email-content";

const validEmail=(value:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)&&value.length<=254;
const columns="id,reference,campaign_title,delivery_date,slot,customer_name,customer_phone,customer_email,locale,order_type,delivery_zone_name,address,note,items,subtotal,discount_percent,discount_amount,delivery_fee,total,status,pos_order_id,created_at";
export async function getEmailOrder(field:"id"|"reference",value:string):Promise<EmailOrder|null> {
  const {data,error}=await supabaseAdmin.from("preorders").select(columns).eq(field,value).maybeSingle();
  if(error) {console.error("Preorder email order lookup failed",error.code);return null;}
  return data as EmailOrder|null;
}

// Provider acceptance is recorded independently of the order status.
// Retry with a stable provider key; a provider failure must never roll back a valid order.
export async function sendPreorderEmail(order:EmailOrder,event:EmailEvent):Promise<EmailState> {
  if(!eligible(order,event)) return "not_applicable";
  const recipient=event==="merchant_received"?(process.env.PREORDER_NOTIFICATION_EMAIL||"info@lemansdeli.com").trim():(order.customer_email||"").trim();
  if(!recipient||!validEmail(recipient))return event==="merchant_received"?"failed":"no_email";
  const token=randomUUID();
  try {
    const claim=await supabaseAdmin.rpc("claim_preorder_email",{p_id:order.id,p_event:event,p_token:token});
    if(claim.error) {console.error("Preorder email claim failed",claim.error.code);return "failed";}
    if(!claim.data) {
      const {data,error}=await supabaseAdmin.from("preorder_email_log").select("status").eq("preorder_id",order.id).eq("event",event).maybeSingle();
      if(error)return "failed";
      return data?.status==="sent"?"already_sent":"sending";
    }

    let providerId:string|null=null;
    let failure:string|null=null;
    try{
      const key=process.env.RESEND_API_KEY;
      if(!key)failure="RESEND_KEY_MISSING";
      else {
        const content=preorderEmail(order,event);
        const response=await fetch("https://api.resend.com/emails",{
          method:"POST",signal:AbortSignal.timeout(10000),
          headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","User-Agent":"lemans-deli-order-api/1.0","Idempotency-Key":"preorder-"+order.id+"-"+event},
          body:JSON.stringify({from:"Leman's Deli <no-reply@lemansdeli.com>",to:[recipient],...content})
        });
        if(!response.ok)failure="RESEND_"+response.status;
        else {
          const result=await response.json().catch(()=>null);
          if(typeof result?.id==="string")providerId=result.id;
          else failure="PROVIDER_RESPONSE_UNVERIFIED";
        }
      }
    }catch{failure="NETWORK_OR_TIMEOUT";}
    const save=await supabaseAdmin.from("preorder_email_log").update({
      status:failure?"failed":"sent",sent_at:failure?null:new Date().toISOString(),provider_id:providerId,last_error:failure
    }).eq("preorder_id",order.id).eq("event",event).eq("attempt_token",token);
    if(save.error){console.error("Preorder email result not saved",save.error.code);return "failed";}
    if(failure){console.error("Preorder email send failed",event,failure);return "failed";}
    return "sent";
  }catch {console.error("Preorder email unexpected failure",event);return "failed";}
}
export async function sendNewPreorderNotifications(reference:string) {
  const order=await getEmailOrder("reference",reference);
  if(!order)return;
  await Promise.all([sendPreorderEmail(order,"customer_received"),sendPreorderEmail(order,"merchant_received")]);
}
export async function sendCurrentPreorderNotification(id:string,audience:"customer"|"merchant"):Promise<EmailState> {
  const order=await getEmailOrder("id",id);
  if(!order)return "failed";
  const event=audience==="merchant"?"merchant_received":currentCustomerEvent(order.status);
  return event?sendPreorderEmail(order,event):"not_applicable";
}
