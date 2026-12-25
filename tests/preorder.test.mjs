import assert from "node:assert/strict";
import {test} from "node:test";
import { totals, production, isOpen } from "../lib/preorder.ts";
const campaign={minimum:1000,second_threshold:2000,first_discount:10,second_discount:15};
test("thresholds are inclusive, shipping is excluded, discounts use product subtotal",()=>{
  for(const [subtotal,percent,total] of [[999.99,0,999.99],[1000,10,900],[1999.99,10,1799.99],[2000,15,1700],[3000,15,2550]]) {
    const q=totals(campaign,[{price:subtotal,quantity:1}]);assert.equal(q.percent,percent);assert.equal(q.total,total);
  }
  assert.deepEqual(totals(campaign,[{price:1000,quantity:1}],60),{subtotal:1000,percent:10,discount:100,fee:60,total:960});
  assert.equal(totals(campaign,[{price:999,quantity:1}],200).percent,0);
});
test("production contains confirmed orders only, groups identical products and portions",()=>{
  const order=(status,quantity)=>({status,items:[{menu_item_id:1,product_name:"Humus",portion_label:"200 g",quantity}]});
  assert.deepEqual(production([order("confirmed",2),order("confirmed",3),order("pending",99),order("cancelled",2),order("delivered",7)]),[{name:"Humus",portion:"200 g",quantity:5}]);
});
test("campaign uses Turkey timestamps, closes at exact cutoff, respects disable",()=>{
  const c={enabled:true,starts_at:"2026-12-25T00:00:00+03:00",ends_at:"2026-12-30T18:00:00+03:00",delivery_date:"2026-12-31"};
  assert.equal(isOpen(c,Date.parse("2026-12-25T00:00:00+03:00")),true);
  assert.equal(isOpen(c,Date.parse("2026-12-30T17:59:59+03:00")),true);
  assert.equal(isOpen(c,Date.parse("2026-12-30T18:00:00+03:00")),false);
  assert.equal(isOpen({...c,enabled:false},Date.parse("2026-12-26T12:00:00+03:00")),false);
});
