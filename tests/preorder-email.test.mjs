import assert from "node:assert/strict";
import { test } from "node:test";
import { currentCustomerEvent, eligible, preorderEmail } from "../lib/preorder-email-content.ts";
const base={
  id:"81c3e52b-f0ce-4ad4-a9e6-7fa64d2cd619",reference:"ON-TEST",campaign_title:"Yılbaşı ön siparişi",delivery_date:"2026-12-31",slot:"14:00–16:00",
  customer_name:"<script>alert(1)</script>",customer_phone:"+900000000000",customer_email:"test@example.com",locale:"tr",order_type:"delivery",delivery_zone_name:"Kaş",address:"Test & adresi",note:"<b>not</b>",
  items:[{menu_item_id:1,product_name:"Humus <img>",quantity:5,portion_label:"200 g",unit_price:525,line_total:2625}],subtotal:2625,discount_percent:15,discount_amount:393.75,delivery_fee:250,total:2481.25,status:"pending",pos_order_id:null,created_at:"2026-12-25T09:00:00Z"
};
test("correct notification event only for the current state",()=>{
  assert.equal(currentCustomerEvent("pending"),"customer_received");
  assert.equal(currentCustomerEvent("confirmed"),"customer_confirmed");
  assert.equal(currentCustomerEvent("cancelled"),"customer_cancelled");
  assert.equal(currentCustomerEvent("delivered"),null);
  assert.equal(eligible(base,"customer_received"),true);
  assert.equal(eligible({...base,status:"confirmed"},"customer_received"),false);
  assert.equal(eligible({...base,status:"confirmed"},"customer_confirmed"),true);
  assert.equal(eligible({...base,status:"cancelled"},"merchant_received"),false);
});
test("Turkish email includes truthful confirmation, amounts, slot and escaped user data",()=>{
  const received=preorderEmail(base,"customer_received");
  assert.match(received.text,/Henüz kesinleşmedi/);
  assert.match(received.html,/14:00–16:00/);
  assert.match(received.html,/2\.481,25/);
  assert.match(received.html,/&lt;script&gt;/);
  assert.doesNotMatch(received.html,/<script>|<img>\s*\(/);
  assert.match(received.html,/Test &amp; adresi/);
  const confirmed=preorderEmail({...base,status:"confirmed"},"customer_confirmed");
  assert.match(confirmed.subject,/onaylandı/);
  assert.match(confirmed.text,/Siparişiniz kesinleşti/);
});
test("EN and RU confirmations and cancellation differ, merchant email is Turkish",()=>{
  assert.match(preorderEmail({...base,locale:"en",status:"confirmed"},"customer_confirmed").subject,/confirmed/);
  assert.match(preorderEmail({...base,locale:"ru",status:"cancelled"},"customer_cancelled").subject,/отменён/);
  assert.doesNotMatch(preorderEmail({...base,status:"cancelled"},"customer_cancelled").text,/Ödeme teslimatta/);
  const merchant=preorderEmail({...base,locale:"en"},"merchant_received");
  assert.match(merchant.subject,/Yeni ön sipariş/);
  assert.match(merchant.text,/test@example.com/);
  assert.match(merchant.text,/https:\/\/lemansdeli.com\/pos\/preorders/);
});
