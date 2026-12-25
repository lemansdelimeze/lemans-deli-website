import { supabaseAdmin } from "./supabaseAdmin";
import type { Campaign, Product, Zone } from "./preorder";
export async function campaign() {
  const {data,error}=await supabaseAdmin.from("preorder_campaign").select("*").eq("id",1).single();
  if(error) throw error;
  return data as Campaign;
}
export async function products() {
  const [items,categories]=await Promise.all([
    supabaseAdmin.from("menu_items").select("id,name,name_tr,name_en,name_ru,description_tr,description_en,description_ru,portion,portion_en,portion_ru,price,category,category_id,active,image_url,allergens").not("price","is",null).order("sort_order"),
    supabaseAdmin.from("categories").select("id,slug"),
  ]);
  if(items.error) throw items.error;
  if(categories.error) throw categories.error;
  const slugs=new Map(categories.data.map(c=>[c.id,c.slug]));
  return items.data.map(({category_id,...p})=>({...p,price:Number(p.price),category:p.category||slugs.get(category_id)||""}))
    .filter(p=>["meze","zeytinyagli"].includes(p.category)&&Number.isFinite(p.price)&&p.price>0) as Product[];
}
export async function zones() {
  const {data,error}=await supabaseAdmin.from("delivery_zones").select("id,name,minimum_order,delivery_fee").eq("active",true).order("sort_order");
  if(error) throw error;
  return data as Zone[];
}
