"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "./LanguageContext";
import { money, type Campaign } from "@/lib/preorder";
export default function PreorderBanner() {
  const {language}=useLanguage();
  const [c,setC]=useState<Campaign|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const load=()=>fetch("/api/preorders?summary=1",{cache:"no-store",signal:controller.signal}).then(r=>r.json()).then(d=>setC(d.open?d.campaign:null)).catch(()=>{});
    void load();
    const timer=setInterval(load,60000);
    return ()=>{controller.abort();clearInterval(timer);};
  },[]);
  if(!c)return null;
  const t={tr:"Ön sipariş oluştur",en:"Build your pre-order",ru:"Сделать предзаказ"}[language];
  const date=new Intl.DateTimeFormat(language,{day:"numeric",month:"long",timeZone:"Europe/Istanbul"}).format(new Date(c.delivery_date+"T12:00:00+03:00"));
  return <a href="/preorder" className="my-3 flex items-center justify-between gap-3 rounded-2xl bg-[#641e2c] px-4 py-4 !text-[#fff3df] shadow-sm hover:bg-[#7c2938]">
    <span><strong className="block text-base">{c["title_"+language as "title_tr"|"title_en"|"title_ru"]} · {date}</strong><span className="text-sm">{language==="tr"?money(c.minimum)+" ve üzeri %"+c.first_discount+" · "+money(c.second_threshold)+" ve üzeri %"+c.second_discount:language==="en"?money(c.minimum)+"+ save "+c.first_discount+"% · "+money(c.second_threshold)+"+ save "+c.second_discount+"%": "От "+money(c.minimum)+" −"+c.first_discount+"% · от "+money(c.second_threshold)+" −"+c.second_discount+"%"}</span></span>
    <span className="shrink-0 text-right text-xs font-bold">{t} →</span>
  </a>;
}
