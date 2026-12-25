"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import PaymentModal from "../../components/pos/PaymentModal";
import Receipt from "../../components/pos/Receipt";
import { queuePosPrint } from "../../components/pos/printClient";
import WeightModal from "../../components/pos/WeightModal";
import type {
  CartItem,
  Category,
  DiscountType,
  MenuItem,
  OpenOrder,
  OrderType,
  PaymentMethod,
  PortionType,
  PosTable,
} from "../../components/pos/types";
import {
  BRAND_FONT,
  HALF_CATEGORIES,
  PAYMENT_LABELS,
  WEIGHT_CATEGORIES,
  categorySlug,
  halfPortion,
  money,
  nameOf,
  receiptNo,
} from "../../components/pos/utils";


type StaffRole = "cashier" | "kitchen" | "admin" | "owner";

type IncomingOrder = {
  id: number;
  receipt_number: string | null;
  order_type: string | null;
  table_id: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  order_note: string | null;
  subtotal: number | null;
  discount_amount: number | null;
  total: number | null;
  payment_method: string | null;
  status: string;
  source: string | null;
  external_order_id: string | null;
  external_status: string | null;
  external_payload: unknown | null;
  pos_stage: string | null;
  invoice_status?: string | null;
  invoice_number?: string | null;
  invoice_error?: string | null;
  created_at: string;
};

type IntegrationAccount = {
  channel: "trendyol" | "yemeksepeti";
  active: boolean;
  credentials_configured: boolean;
  last_sync_at: string | null;
};


type OnlineOrderSettings = {
  id: number;
  ordering_enabled: boolean;
  pickup_enabled: boolean;
  delivery_enabled: boolean;
  auto_schedule_enabled: boolean;
  open_time: string;
  close_time: string;
  pickup_minimum: number;
  delivery_minimum: number;
  prep_time_min: number;
  prep_time_max: number;
  closed_message: string;
  busy_message: string | null;
};

function sourceLabel(source: string | null) {
  if (source === "web") return "WEB SİPARİŞİ";
  if (source === "trendyol") return "TRENDYOL GO";
  if (source === "yemeksepeti") return "YEMEKSEPETİ";
  if (source === "pos") return "BEKLEYEN POS SİPARİŞİ";
  return "SİPARİŞ";
}

function sourceBadgeClass(source: string | null) {
  if (source === "web") return "bg-emerald-100 text-emerald-800";
  if (source === "trendyol") return "bg-orange-100 text-orange-800";
  if (source === "yemeksepeti") return "bg-pink-100 text-pink-800";
  if (source === "pos") return "bg-slate-100 text-slate-800";
  return "bg-slate-100 text-slate-700";
}

function cartSignature(cart: CartItem[]) {
  return JSON.stringify(cart.map((item) => [item.lineId, item.quantity, item.unitPrice, Boolean(item.isComplimentary)]));
}

function phoneHref(phone: string | null) {
  if (!phone) return null;
  const clean = phone.replace(/[^0-9+]/g, "");
  return clean ? `tel:${clean}` : null;
}

function whatsappHref(phone: string | null) {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `90${digits.slice(1)}`;
  if (digits.length === 10) digits = `90${digits}`;
  return digits ? `https://wa.me/${digits}` : null;
}

function mapsHref(address: string | null) {
  if (!address) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function portionWeightGrams(portion?: string | null) {
  const match = portion?.match(/(\d+(?:[.,]\d+)?)\s*(?:gr|g)\b/i);
  const grams = match ? Number(match[1].replace(",", ".")) : NaN;
  return Number.isFinite(grams) && grams > 0 ? grams : 1000;
}

function weightPriceLabel(item: MenuItem) {
  const grams = portionWeightGrams(item.portion);
  return grams === 1000 ? "Kg fiyatı" : `${grams} gr fiyatı`;
}

function weightedSalePrice(item: MenuItem, grams: number) {
  return ((item.price ?? 0) * grams) / portionWeightGrams(item.portion);
}


const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
  "BF7-ghGe_nLIJ6dBSXM9-hoCcJzWXfWd61msNQwhh-nFy2bpL2xZovMs4Qy-eQyG_nYxZouVbLVlB81WvsWldHU";

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);
  return Uint8Array.from(
    [...rawData].map((character) => character.charCodeAt(0))
  );
}

export default function PosPage() {
  const [sessionLoading, setSessionLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [staffRole, setStaffRole] = useState<StaffRole | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<PosTable[]>([]);
  const [openOrders, setOpenOrders] = useState<OpenOrder[]>([]);
  const [incomingOrders, setIncomingOrders] = useState<IncomingOrder[]>([]);
  const [integrationAccounts, setIntegrationAccounts] = useState<IntegrationAccount[]>([]);
  const [channelMessage, setChannelMessage] = useState("");
  const [syncingTrendyol, setSyncingTrendyol] = useState(false);
const [trendyolAutoSync, setTrendyolAutoSync] = useState(true);  const [newOrderNotice, setNewOrderNotice] = useState<IncomingOrder | null>(null);
  const [acceptingOrderId, setAcceptingOrderId] = useState<number | null>(null);
  const [onlineSettings, setOnlineSettings] =
    useState<OnlineOrderSettings | null>(null);
  const [savingOnlineSettings, setSavingOnlineSettings] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const alertsEnabledRef = useRef(false);
  const [alarmMuted, setAlarmMuted] = useState(false);
  const knownIncomingIdsRef = useRef<Set<number>>(new Set());
  const alarmRepeatTimerRef = useRef<number | null>(null);
  const alarmAudioRef = useRef<HTMLAudioElement | null>(null);
  const initialIncomingLoadedRef = useRef(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState<number | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [orderType, setOrderType] = useState<OrderType>("Masa");
  const [tableId, setTableId] = useState<number | null>(null);
  const [orderId, setOrderId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [orderNote, setOrderNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<{
    id: number;
    source: string | null;
  } | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [weightItem, setWeightItem] = useState<MenuItem | null>(null);
  const [weightInput, setWeightInput] = useState("");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [incomingPaymentTarget, setIncomingPaymentTarget] =
    useState<IncomingOrder | null>(null);
  const [incomingPayment, setIncomingPayment] =
    useState<Extract<PaymentMethod, "cash" | "card" | "online" | "edenred" | "setcard" | "pluxee">>("cash");
  const [deliveryPaymentChosen, setDeliveryPaymentChosen] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod>("cash");
  const [cash, setCash] = useState("");
  const [card, setCard] = useState("");
  const [mealCard, setMealCard] = useState("");
  const [internalReason, setInternalReason] = useState("Personel");
  const [printAfterClose, setPrintAfterClose] = useState(true);
  const [queuingPrint, setQueuingPrint] = useState(false);
  const [discountType, setDiscountType] = useState<DiscountType>("none");
  const [discountValue, setDiscountValue] = useState("");
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitQuantities, setSplitQuantities] = useState<Record<string, number>>({});
  const [mergeSourceOrderId, setMergeSourceOrderId] = useState<number | null>(null);
  const [savedCartSignature, setSavedCartSignature] = useState("");
  const [accountLabel, setAccountLabel] = useState("");

  const [printedReceipt, setPrintedReceipt] = useState("");
  const [printedPayment, setPrintedPayment] = useState("");
  const [printedCart, setPrintedCart] = useState<CartItem[]>([]);
  const [printedSubtotal, setPrintedSubtotal] = useState(0);
  const [printedDiscount, setPrintedDiscount] = useState(0);
  const [printedDiscountLabel, setPrintedDiscountLabel] = useState("");
  const [printedTotal, setPrintedTotal] = useState(0);
  const [printedOrderLabel, setPrintedOrderLabel] = useState("");
  const [printedOrderNote, setPrintedOrderNote] = useState("");

  const canCancelOrder = staffRole === "admin" || staffRole === "owner";

  const loadData = useCallback(async () => {
    setLoading(true);
    const [
      categoryResult,
      itemResult,
      tableResult,
      orderResult,
      incomingResult,
      accountResult,
      onlineSettingsResult,
    ] = await Promise.all([
      supabase.from("categories").select("id,slug,name_tr,sort_order,active").eq("active", true).order("sort_order"),
      supabase.from("menu_items").select("id,name,name_tr,price,portion,category_id,category,active,sort_order").not("price", "is", null).order("sort_order"),
      supabase.from("pos_tables").select("id,name,sort_order,active").eq("active", true).order("sort_order"),
      supabase.from("pos_orders").select("id,table_id,account_table_id,account_label,total").eq("status", "open"),
      supabase
        .from("pos_orders")
        .select("id,receipt_number,order_type,table_id,customer_name,customer_phone,delivery_address,order_note,subtotal,discount_amount,total,payment_method,status,source,external_order_id,external_status,external_payload,pos_stage,invoice_status,invoice_number,invoice_error,created_at")
        .eq("status", "open")
        .in("source", ["web", "trendyol", "yemeksepeti", "pos"])
        .in("order_type", ["Paket", "Gel-Al", "Gel Al"])
        .order("created_at", { ascending: false }),
      supabase
        .from("integration_accounts")
        .select("channel,active,credentials_configured,last_sync_at")
        .eq("environment", "production"),
      supabase
        .from("online_order_settings")
        .select(
          "id,ordering_enabled,pickup_enabled,delivery_enabled,auto_schedule_enabled,open_time,close_time,pickup_minimum,delivery_minimum,prep_time_min,prep_time_max,closed_message,busy_message"
        )
        .eq("id", 1)
        .single(),
    ]);
    const error =
      categoryResult.error ||
      itemResult.error ||
      tableResult.error ||
      orderResult.error ||
      incomingResult.error ||
      accountResult.error ||
      onlineSettingsResult.error;
    if (error) {
      alert(`POS verileri yüklenemedi: ${error.message}`);
      setLoading(false);
      return;
    }
    const loadedCategories = (categoryResult.data ?? []) as Category[];
    setCategories(loadedCategories);
    setItems((itemResult.data ?? []) as MenuItem[]);
    setTables((tableResult.data ?? []) as PosTable[]);
    setOpenOrders((orderResult.data ?? []) as OpenOrder[]);
    setIncomingOrders((incomingResult.data ?? []) as IncomingOrder[]);
    setIntegrationAccounts((accountResult.data ?? []) as IntegrationAccount[]);
    setOnlineSettings(onlineSettingsResult.data as OnlineOrderSettings);
    if (loadedCategories.length > 0) setActiveCategoryId((current) => current ?? loadedCategories[0].id);
    setLoading(false);
  }, []);

  const loadIncomingOrdersOnly = useCallback(async () => {
    const { data, error } = await supabase
      .from("pos_orders")
      .select(
        "id,receipt_number,order_type,table_id,customer_name,customer_phone,delivery_address,order_note,subtotal,discount_amount,total,payment_method,status,source,external_order_id,external_status,external_payload,pos_stage,invoice_status,invoice_number,invoice_error,created_at"
      )
      .eq("status", "open")
      .in("source", ["web", "trendyol", "yemeksepeti", "pos"])
      .in("order_type", ["Paket", "Gel-Al", "Gel Al"])
      .order("created_at", { ascending: false });

    if (error) return;

    const rows = (data ?? []) as IncomingOrder[];

    if (!initialIncomingLoadedRef.current) {
      knownIncomingIdsRef.current = new Set(rows.map((row) => row.id));
      initialIncomingLoadedRef.current = true;
      setIncomingOrders(rows);
      return;
    }

    const fresh = rows.filter(
      (row) =>
        !knownIncomingIdsRef.current.has(row.id) &&
        ["web", "trendyol", "yemeksepeti"].includes(String(row.source))
    );

    knownIncomingIdsRef.current = new Set(rows.map((row) => row.id));
    setIncomingOrders(rows);

    if (fresh.length > 0) {
      const newest = fresh[0];
      setAlarmMuted(false);
      setNewOrderNotice(newest);
      ringNewOrder();

      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        new Notification(`Yeni ${sourceLabel(newest.source)}`, {
          body: `${newest.customer_name || "Müşteri"} · ${money(
            Number(newest.total || 0)
          )} ₺`,
        });
      }
    }
  }, [alertsEnabled]);

  useEffect(() => {
    if (!loggedIn) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadIncomingOrdersOnly();
      }
    }, 30_000);

    return () => window.clearInterval(timer);
  }, [loadIncomingOrdersOnly, loggedIn]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("lemans-pos-alerts") === "1";
      alertsEnabledRef.current = saved;
      setAlertsEnabled(saved);
    }
  }, []);

  useEffect(() => {
    if (!loggedIn || !alertsEnabled) return;
    if (
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    ) {
      return;
    }

    void ensureBackgroundPush(false).catch((error) => {
      console.error(
        "BACKGROUND PUSH RESTORE ERROR:",
        error
      );
    });
  }, [loggedIn, alertsEnabled]);

  useEffect(() => {
    let active = true;

    async function authorizeSession(
      session: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]
    ) {
      if (!active) return;

      if (!session) {
        setLoggedIn(false);
        setStaffRole(null);
        setSessionLoading(false);
        return;
      }

      const { data: staff, error: staffError } = await supabase
        .from("staff_profiles")
        .select("role,active")
        .eq("user_id", session.user.id)
        .maybeSingle();

      const role = staff?.role as StaffRole | undefined;
      const allowed =
        !staffError &&
        Boolean(staff?.active) &&
        (role === "cashier" ||
          role === "kitchen" ||
          role === "admin" ||
          role === "owner");

      if (!allowed) {
        setLoggedIn(false);
        setStaffRole(null);
        setSessionLoading(false);
        await supabase.auth.signOut();
        return;
      }

      setStaffRole(role ?? null);
      setLoggedIn(true);
      setSessionLoading(false);
      await loadData();
    }

    async function checkSession() {
      const { data: { session } } = await supabase.auth.getSession();
      await authorizeSession(session);
    }

    void checkSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      void authorizeSession(session);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadData]);

useEffect(() => {
  if (!alertsEnabled || alarmMuted) return;

  const pendingOrder = incomingOrders.find(
    (order) =>
      ["web", "trendyol", "yemeksepeti"].includes(String(order.source)) &&
      (order.pos_stage || "new") === "new"
  );

  if (!pendingOrder) {
    return;
  }

  if (newOrderNotice?.id !== pendingOrder.id) {
    setNewOrderNotice(pendingOrder);
    ringNewOrder();
  }
}, [
  incomingOrders,
  alertsEnabled,
  alarmMuted,
  newOrderNotice?.id,
]);

useEffect(() => {
  alertsEnabledRef.current = alertsEnabled;
}, [alertsEnabled]);

  useEffect(() => {
    if (!loggedIn) return;

    const channel = supabase
      .channel("pos-live-orders")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pos_orders" },
        (payload) => {
          const row = payload.new as Partial<IncomingOrder> | null;

          if (
            payload.eventType === "INSERT" &&
            row &&
            row.status === "open" &&
            ["web", "trendyol", "yemeksepeti"].includes(String(row.source))
          ) {
            const incoming = row as IncomingOrder;
            knownIncomingIdsRef.current.add(incoming.id);
            setAlarmMuted(false);
            setNewOrderNotice(incoming);
            ringNewOrder();

            if (
              typeof Notification !== "undefined" &&
              Notification.permission === "granted"
            ) {
              new Notification(`Yeni ${sourceLabel(incoming.source)}`, {
                body: `${incoming.customer_name || "Müşteri"} · ${money(
                  Number(incoming.total || 0)
                )} ₺`,
              });
            }
          }
          if (
            ["web", "trendyol", "yemeksepeti", "pos"].includes(
              String(row?.source)
            )
          ) {
            void loadIncomingOrdersOnly();
          } else {
            void loadData();
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };

  }, [loadData, loggedIn]);

  useEffect(() => {
    if (
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    const onServiceWorkerMessage = (
      event: MessageEvent
    ) => {
      if (event.data?.type !== "LEMANS_POS_PUSH") {
        return;
      }

      setAlarmMuted(false);
      ringNewOrder();
      void loadIncomingOrdersOnly();
    };

    navigator.serviceWorker.addEventListener(
      "message",
      onServiceWorkerMessage
    );

    return () => {
      navigator.serviceWorker.removeEventListener(
        "message",
        onServiceWorkerMessage
      );
    };
  }, [loadIncomingOrdersOnly]);

useEffect(() => {
  if (!loggedIn || !trendyolAutoSync) return;

  void syncTrendyol(false);

  const timer = window.setInterval(() => {
    void syncTrendyol(false);
  }, 60_000);

  return () => window.clearInterval(timer);
}, [trendyolAutoSync, loggedIn]);

  useEffect(() => {
    if (alarmRepeatTimerRef.current) {
      window.clearTimeout(alarmRepeatTimerRef.current);
      alarmRepeatTimerRef.current = null;
    }

    if (!newOrderNotice || !alertsEnabled || alarmMuted) return;

    // İlk alarm yeni sipariş algılandığı anda zaten çalıyor.
    // Kabul edilmezse yalnızca 60 saniye sonra BİR KEZ daha hatırlat.
    alarmRepeatTimerRef.current = window.setTimeout(() => {
      ringNewOrder();
      alarmRepeatTimerRef.current = null;
    }, 60_000);

    return () => {
      if (alarmRepeatTimerRef.current) {
        window.clearTimeout(alarmRepeatTimerRef.current);
        alarmRepeatTimerRef.current = null;
      }
    };
  }, [newOrderNotice, alertsEnabled, alarmMuted]);

  function ringNewOrder(force = false) {
if (
  (!alertsEnabledRef.current && !force) ||
  typeof window === "undefined"
) {
  return;
}
    try {
      let audio = alarmAudioRef.current;
      if (!audio) {
        audio = new Audio("/pos-alarm.wav");
        audio.preload = "auto";
        audio.volume = 1;
        alarmAudioRef.current = audio;
      }

      audio.pause();
      audio.currentTime = 0;

      void audio.play().catch(() => {
        try {
          const AudioContextClass =
            window.AudioContext ||
            (window as typeof window & {
              webkitAudioContext?: typeof AudioContext;
            }).webkitAudioContext;

          if (!AudioContextClass) return;

          const context = new AudioContextClass();
          const now = context.currentTime;

          [0, 0.25, 0.5, 0.75].forEach((offset, index) => {
            const oscillator = context.createOscillator();
            const gain = context.createGain();

            oscillator.type = "square";
            oscillator.frequency.setValueAtTime(
              index % 2 === 0 ? 1200 : 700,
              now + offset
            );
            gain.gain.setValueAtTime(0.0001, now + offset);
            gain.gain.exponentialRampToValueAtTime(0.55, now + offset + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.21);

            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.start(now + offset);
            oscillator.stop(now + offset + 0.22);
          });

          window.setTimeout(() => void context.close(), 1500);
        } catch {}
      });
    } catch {}
  }

  async function savePushSubscription(
    subscription: PushSubscription
  ) {
    const { data: sessionData } =
      await supabase.auth.getSession();
    const token = sessionData.session?.access_token;

    if (!token) {
      throw new Error("Personel oturumu bulunamadı.");
    }

    const response = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(subscription.toJSON()),
    });

    const result = await response.json();

    if (!response.ok || !result.ok) {
      throw new Error(
        result.error || "Push bildirimi kaydedilemedi."
      );
    }
  }

  async function ensureBackgroundPush(
    requestPermission = false
  ) {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      typeof Notification === "undefined"
    ) {
      throw new Error(
        "Bu tarayıcı arka plan bildirimini desteklemiyor."
      );
    }

    let permission = Notification.permission;

    if (permission === "default" && requestPermission) {
      permission = await Notification.requestPermission();
    }

    if (permission !== "granted") {
      throw new Error(
        "Bildirim izni verilmedi. Chrome/Windows bildirim iznini açın."
      );
    }

    const registration =
      await navigator.serviceWorker.register("/pos-sw.js", {
        scope: "/",
      });

    await navigator.serviceWorker.ready;

    let subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription =
        await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey:
            urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
    }

    await savePushSubscription(subscription);
    return subscription;
  }

  async function disableBackgroundPush() {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    const registration =
      await navigator.serviceWorker.getRegistration("/pos-sw.js");

    const subscription =
      await registration?.pushManager.getSubscription();

    if (!subscription) return;

    try {
      const { data: sessionData } =
        await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      if (token) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            endpoint: subscription.endpoint,
          }),
        });
      }
    } catch {}

    try {
      await subscription.unsubscribe();
    } catch {}
  }

  async function toggleAlerts() {
    const next = !alertsEnabled;

alertsEnabledRef.current = next;
setAlertsEnabled(next);

localStorage.setItem(
  "lemans-pos-alerts",
  next ? "1" : "0"
);

    if (!next) {
      setAlarmMuted(true);
      if (alarmRepeatTimerRef.current) {
        window.clearTimeout(alarmRepeatTimerRef.current);
        alarmRepeatTimerRef.current = null;
      }
      await disableBackgroundPush();
      setChannelMessage(
        "Yeni sipariş sesi ve arka plan bildirimi kapatıldı."
      );
      return;
    }

    setAlarmMuted(false);

    try {
      let audio = alarmAudioRef.current;
      if (!audio) {
        audio = new Audio("/pos-alarm.wav");
        audio.preload = "auto";
        audio.volume = 1;
        alarmAudioRef.current = audio;
      }
      audio.currentTime = 0;
      await audio.play();
    } catch {}

    ringNewOrder(true);

    try {
      await ensureBackgroundPush(true);
      setChannelMessage(
        "Alarm + arka plan sipariş bildirimi etkinleştirildi. POS kapalı olsa da bildirim gelecektir."
      );
    } catch (pushError) {
      setChannelMessage(
        pushError instanceof Error
          ? `Alarm açık; arka plan bildirimi açılamadı: ${pushError.message}`
          : "Alarm açık; arka plan bildirimi açılamadı."
      );
    }
  }

  function muteCurrentAlarm() {
    setAlarmMuted(true);

    if (alarmRepeatTimerRef.current) {
      window.clearTimeout(alarmRepeatTimerRef.current);
      alarmRepeatTimerRef.current = null;
    }

    setChannelMessage(
      "Mevcut sipariş alarmı susturuldu. Yeni sipariş geldiğinde alarm tekrar çalışır."
    );
  }

  async function saveOnlineSettings(
    patch: Partial<OnlineOrderSettings>
  ) {
    if (!onlineSettings) return;

    const next = { ...onlineSettings, ...patch };
    setOnlineSettings(next);
    setSavingOnlineSettings(true);



    const { error } = await supabase
      .from("online_order_settings")
      .update({
        ordering_enabled: next.ordering_enabled,
        pickup_enabled: next.pickup_enabled,
        delivery_enabled: next.delivery_enabled,
        auto_schedule_enabled: next.auto_schedule_enabled,
        open_time: next.open_time,
        close_time: next.close_time,
        pickup_minimum: Number(next.pickup_minimum || 0),
        delivery_minimum: Number(next.delivery_minimum || 0),
        prep_time_min: Number(next.prep_time_min || 0),
        prep_time_max: Number(next.prep_time_max || 0),
        closed_message: next.closed_message,
        busy_message: next.busy_message || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);

    setSavingOnlineSettings(false);

    if (error) {
      alert(error.message);
      await loadData();
    }
  }

  async function syncTrendyol(showMessage = true) {
    if (syncingTrendyol) return;

    setSyncingTrendyol(true);
    if (showMessage) setChannelMessage("Trendyol Go siparişleri sorgulanıyor...");

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("POS oturumu sona ermiş. Yeniden giriş yapın.");
      const response = await fetch("/api/integrations/trendyolgo/sync", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = (await response.json()) as {
        ok?: boolean;
        fetched?: number;
        imported?: number;
        skipped?: number;
        unmatched?: number;
        error?: string;
      };

      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Trendyol Go sorgusu başarısız.");
      }

      if (showMessage || Number(data.imported || 0) > 0) {
        setChannelMessage(
          `Trendyol: ${data.imported ?? 0} yeni sipariş · ${data.unmatched ?? 0} eşleşmeyen ürün`
        );
      }

await loadIncomingOrdersOnly();
    } catch (error) {
      setChannelMessage(
        error instanceof Error ? error.message : "Trendyol Go sorgulanamadı."
      );
    } finally {
      setSyncingTrendyol(false);
    }
  }

  async function openIncomingOrder(order: IncomingOrder) {
    const { data, error } = await supabase
      .from("pos_order_items")
      .select("id,menu_item_id,product_name,quantity,portion_type,portion_label,weight_grams,unit_price,is_complimentary,original_unit_price")
      .eq("order_id", order.id)
      .order("id");

    if (error) {
      alert(error.message);
      return;
    }

    const restored = (data ?? []).map((row): CartItem => {
      const source = items.find((item) => item.id === row.menu_item_id);
      return {
        id: source?.id ?? row.menu_item_id ?? -1,
        name: source?.name ?? row.product_name,
        name_tr: source?.name_tr ?? row.product_name,
        price: source?.price ?? Number(row.unit_price),
        portion: source?.portion ?? null,
        category_id: source?.category_id ?? null,
        category: source?.category ?? null,
        active: true,
        sort_order: source?.sort_order ?? 0,
        lineId: `saved-${row.id}`,
        quantity: Number(row.quantity),
        portionType: (row.portion_type as PortionType) ?? "unit",
        unitPrice: Number(row.unit_price),
        displayPortion: row.portion_label,
        weightGrams: row.weight_grams,
        isComplimentary: Boolean(row.is_complimentary),
        originalUnitPrice: row.original_unit_price == null ? undefined : Number(row.original_unit_price),
      };
    });

    setOrderType(order.order_type === "Gel-Al" ? "Gel-Al" : "Paket");
    setTableId(null);
    setOrderId(order.id);
    setCustomerName(order.customer_name || "");
    setOrderNote(order.order_note || "");
    setDiscountType("none");
    setDiscountValue("");
    setCart(restored);
    setNewOrderNotice(null);
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  }

  async function requestLucaAutoInvoice(orderIdValue: number) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const response = await fetch("/api/integrations/luca/auto-invoice", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({ orderId: orderIdValue }),
      });
      const result = await response.json();

      if (!response.ok || !result.ok) {
        return { ok: false, error: result.error || "LUCA faturası gönderilemedi." };
      }
      return { ok: true, status: String(result.status || ""), invoiceNumber: result.invoiceNumber as string | undefined };
    } catch (error) {
      console.error("LUCA otomatik fatura isteği gönderilemedi:", error);
      return { ok: false, error: "LUCA faturası gönderilemedi." };
    }
  }

  async function closeInvoiceMessage(order: IncomingOrder) {
    if (order.source !== "trendyol") return "";
    const invoice = await requestLucaAutoInvoice(order.id);
    if (!invoice.ok) {
      alert(`Sipariş kapandı fakat fatura kesilemedi. Siparişler ekranında “Fatura başarısız” olarak görünecek.\n\n${invoice.error}`);
      return " · Fatura başarısız";
    }
    if (invoice.status === "sent") return ` · Fatura kesildi${invoice.invoiceNumber ? `: ${invoice.invoiceNumber}` : ""}`;
    if (invoice.status === "already_sent") return " · Fatura zaten kesilmiş";
    if (invoice.status === "out_of_scope") return "";
    if (invoice.status === "disabled") return " · Otomatik fatura kapalı";
    return " · Fatura kontrol ediliyor";
  }

  async function acceptIncomingOrder(order: IncomingOrder) {
    if (acceptingOrderId === order.id) return;

    setAcceptingOrderId(order.id);
    try {
      const accepted = await setIncomingStage(order.id, "accepted");
      if (!accepted) return;

      setNewOrderNotice(null);
      setChannelMessage(`${sourceLabel(order.source)} ${
        order.receipt_number || `#${order.id}`
      } kabul edildi.`);
      await loadIncomingOrdersOnly();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Sipariş kabul edilemedi.");
    } finally {
      setAcceptingOrderId(null);
    }
  }

  function startCompleteIncomingOrder(order: IncomingOrder) {
    // Web siparişinde ödeme, sipariş oluşturulurken bilinmez. Teslim anında
    // kasiyer mutlaka tahsilat yöntemini kaydetmelidir.
    if (
      (order.source === "web" && (!order.payment_method || order.payment_method === "pending")) ||
      (order.source === "trendyol" && order.payment_method === "Kapıda Ödeme")
    ) {
      setIncomingPayment("cash");
      setDeliveryPaymentChosen(false);
      setIncomingPaymentTarget(order);
      return;
    }

    void completeIncomingOrder(order);
  }

  async function completeIncomingOrder(
    order: IncomingOrder,
    selectedPayment?: Extract<PaymentMethod, "cash" | "card" | "online" | "edenred" | "setcard" | "pluxee">
  ) {
    const isPickup =
      order.order_type === "Gel-Al" || order.order_type === "Gel Al";
    const completionLabel = isPickup ? "teslim alındı" : "teslim edildi";
    const confirmed = window.confirm(
      `${order.receipt_number || `#${order.id}`} ${completionLabel} mi? Sipariş kapatılacak.`
    );

    if (!confirmed) return;

    if (order.source === "trendyol") {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const response = await fetch("/api/integrations/trendyolgo/stage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({ orderId: order.id, stage: "delivered", paymentMethod: selectedPayment }),
      });
      const result = await response.json();

      if (!response.ok || !result.ok) {
        alert([result.error, result.response].filter(Boolean).join("\n\n"));
        return;
      }

      const invoiceMessage = await closeInvoiceMessage(order);
      setChannelMessage(
        `TRENDYOL GO ${order.receipt_number || `#${order.id}`} teslim edildi olarak bildirildi.${invoiceMessage}`
      );
      await loadData();
      return;
    }

    const total = Number(order.total || 0);
    const paymentUpdate = selectedPayment
      ? {
          payment_method: selectedPayment,
          cash_amount: selectedPayment === "cash" ? total : 0,
          card_amount: ["card", "online"].includes(selectedPayment) ? total : 0,
          meal_card_amount: ["edenred", "setcard", "pluxee"].includes(selectedPayment) ? total : 0,
        }
      : {};

    const { error } = await supabase
      .from("pos_orders")
      .update({
        status: "closed",
        pos_stage: "delivered",
        closed_at: new Date().toISOString(),
        ...paymentUpdate,
      })
      .eq("id", order.id)
      .eq("status", "open");

    if (error) {
      alert(error.message);
      return;
    }

    const invoiceMessage = await closeInvoiceMessage(order);

    setChannelMessage(
      `${sourceLabel(order.source)} ${
        order.receipt_number || `#${order.id}`
      } ${completionLabel} olarak kapatıldı.${invoiceMessage}`
    );

    await loadData();
  }

  async function setIncomingStage(
    orderIdValue: number,
    stage: "new" | "accepted" | "preparing" | "ready" | "on_the_way"
  ): Promise<boolean> {
    const currentOrder = incomingOrders.find(
      (order) => order.id === orderIdValue
    );

    const notifyYemeksepeti =
      currentOrder?.source === "yemeksepeti" &&
      (stage === "accepted" || stage === "ready" || stage === "on_the_way");
    const notifyTrendyol =
      currentOrder?.source === "trendyol" &&
      (stage === "accepted" || stage === "ready" || stage === "on_the_way");

    if (notifyYemeksepeti || notifyTrendyol) {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const response = await fetch(
        notifyYemeksepeti
          ? "/api/integrations/yemeksepeti/stage"
          : "/api/integrations/trendyolgo/stage",
        {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({
          orderId: orderIdValue,
          stage,
          preparationTime: Number(onlineSettings?.prep_time_max || 30),
        }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.ok) {
        alert(
          [result.error, result.response]
            .filter(Boolean)
            .join("\n\n")
        );
        if (notifyTrendyol) await syncTrendyol(false);
        return false;
      }

      await loadData();
      return true;
    }

    const { error } = await supabase
      .from("pos_orders")
      .update({ pos_stage: stage })
      .eq("id", orderIdValue);

    if (error) {
      alert(error.message);
      return false;
    }

    if (
      currentOrder?.source === "web" &&
      (stage === "preparing" || stage === "ready")
    ) {
      try {
        await fetch("/api/orders/status-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: orderIdValue,
            stage,
          }),
        });
      } catch (emailError) {
        console.error("Durum maili gönderilemedi:", emailError);
      }
    }

    await loadData();
    return true;
  }

  const visibleItems = useMemo(() => {
    const search = productSearch.trim().toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (search) {
      return items
        .filter((item) => nameOf(item).toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(search))
        .sort((a, b) => Number(b.active) - Number(a.active) || a.sort_order - b.sort_order);
    }
    const category = categories.find((item) => item.id === activeCategoryId);
    if (!category) return [];
    return items
      .filter((item) => item.active && (item.category_id !== null ? item.category_id === category.id : item.category === category.slug))
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [activeCategoryId, categories, items, productSearch]);

  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0), [cart]);
  const discountAmount = useMemo(() => {
    const value = Number(discountValue.replace(",", "."));
    if (!Number.isFinite(value) || value <= 0) return 0;
    if (discountType === "percent") return Math.min(subtotal, (subtotal * value) / 100);
    if (discountType === "amount") return Math.min(subtotal, value);
    return 0;
  }, [discountType, discountValue, subtotal]);
  const total = Math.max(0, subtotal - discountAmount);
  const accountActionsReady = orderType === "Masa" && Boolean(orderId) && cartSignature(cart) === savedCartSignature && discountAmount === 0;
  const discountLabel = discountType === "percent" && discountAmount > 0
    ? `%${Number(discountValue.replace(",", "."))}`
    : discountType === "amount" && discountAmount > 0 ? "Tutar indirimi" : "";

  const calculatedWeightPrice = useMemo(() => {
    if (!weightItem) return 0;
    const grams = Number(weightInput.replace(",", "."));
    return Number.isFinite(grams) && grams > 0
      ? weightedSalePrice(weightItem, grams)
      : 0;
  }, [weightInput, weightItem]);

  function scrollToMobileSection(id: string) {
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function selectTable(table: PosTable, accountId?: number, keepAtOrder = false) {
    setOrderType("Masa"); setTableId(table.id);
    if (!keepAtOrder) {
      setCart([]); setOrderId(null); setAccountLabel(""); setSavedCartSignature("");
      setCustomerName(""); setOrderNote(""); setDiscountType("none"); setDiscountValue("");
    }
    setSplitOpen(false); setSplitQuantities({}); setMergeSourceOrderId(null);
    let query = supabase
      .from("pos_orders")
      .select("id,customer_name,order_note,discount_type,discount_value,account_label")
      .eq("status", "open");
    query = accountId ? query.eq("id", accountId).eq("account_table_id", table.id)
      : query.eq("table_id", table.id);
    const { data: order, error } = await query.maybeSingle();
    if (error) { alert(error.message); return; }
    if (!order) {
      setCart([]); setOrderId(null); setAccountLabel(""); setSavedCartSignature("");
      setCustomerName(""); setOrderNote(""); setDiscountType("none"); setDiscountValue("");
      if (!keepAtOrder) scrollToMobileSection("pos-products");
      return;
    }
    const { data, error: itemError } = await supabase
      .from("pos_order_items")
      .select("id,menu_item_id,product_name,quantity,portion_type,portion_label,weight_grams,unit_price,is_complimentary,original_unit_price")
      .eq("order_id", order.id).order("id");
    if (itemError) { alert(itemError.message); return; }
    const restored = (data ?? []).map((row): CartItem => {
      const source = items.find((item) => item.id === row.menu_item_id);
      return {
        id: source?.id ?? row.menu_item_id ?? -1,
        name: source?.name ?? row.product_name,
        name_tr: source?.name_tr ?? row.product_name,
        price: source?.price ?? Number(row.unit_price),
        portion: source?.portion ?? null,
        category_id: source?.category_id ?? null,
        category: source?.category ?? null,
        active: true,
        sort_order: source?.sort_order ?? 0,
        lineId: `saved-${row.id}`,
        quantity: Number(row.quantity),
        portionType: (row.portion_type as PortionType) ?? "unit",
        unitPrice: Number(row.unit_price),
        displayPortion: row.portion_label,
        weightGrams: row.weight_grams,
        isComplimentary: Boolean(row.is_complimentary),
        originalUnitPrice: row.original_unit_price == null ? undefined : Number(row.original_unit_price),
      };
    });
    setOrderId(order.id); setAccountLabel(order.account_label || ""); setCustomerName(order.customer_name || ""); setOrderNote(order.order_note || "");
    setDiscountType((order.discount_type as DiscountType) || "none");
    setDiscountValue(order.discount_value ? String(order.discount_value) : "");
    setCart(restored);
    setSavedCartSignature(cartSignature(restored));
    if (!keepAtOrder) scrollToMobileSection("pos-products");
  }

  function startNonTable(type: "Paket" | "Gel-Al") {
    setOrderType(type); setTableId(null); setOrderId(null); setCart([]);
    setCustomerName(""); setOrderNote(""); setDiscountType("none"); setDiscountValue("");
    setAccountLabel("");
    setSavedCartSignature(""); setSplitOpen(false);
    scrollToMobileSection("pos-products");
  }

  function addStandard(item: MenuItem, portionType: PortionType) {
    const unitPrice = (item.price ?? 0) * (portionType === "half" ? 0.5 : 1);
    const lineId = `${item.id}-${portionType}`;
    setCart((current) => {
      const existing = current.find((cartItem) => cartItem.lineId === lineId);
      if (existing) return current.map((cartItem) => cartItem.lineId === lineId ? { ...cartItem, quantity: cartItem.quantity + 1 } : cartItem);
      return [...current, {
        ...item, lineId, quantity: 1, portionType, unitPrice, weightGrams: null,
        displayPortion: portionType === "half" ? halfPortion(item.portion) : item.portion,
      }];
    });
  }

  function toggleComplimentary(lineId: string) {
    setCart((current) => current.flatMap((item) => {
      if (item.lineId !== lineId) return [item];
      if (!item.isComplimentary && item.quantity > 1) {
        return [{ ...item, quantity: item.quantity - 1 }, {
          ...item, quantity: 1, isComplimentary: true, originalUnitPrice: item.unitPrice,
          unitPrice: 0, lineId: `${item.id}-${item.portionType}-gift-${crypto.randomUUID()}`,
        }];
      }
      return [{ ...item, isComplimentary: !item.isComplimentary,
        originalUnitPrice: item.isComplimentary ? undefined : item.unitPrice,
        unitPrice: item.isComplimentary ? (item.originalUnitPrice ?? 0) : 0,
        lineId: item.lineId.startsWith("saved-") ? item.lineId : `${item.id}-${item.portionType}-${item.isComplimentary ? "paid" : "gift"}-${crypto.randomUUID()}` }];
    }));
  }

  function addWeight() {
    if (!weightItem) return;
    const grams = Number(weightInput.replace(",", "."));
    if (!Number.isFinite(grams) || grams <= 0) { alert("Geçerli gramaj girin."); return; }
    setCart((current) => [...current, {
      ...weightItem,
      lineId: `${weightItem.id}-weight-${Date.now()}`,
      quantity: 1,
      portionType: "weight",
      unitPrice: weightedSalePrice(weightItem, grams),
      displayPortion: `${grams} gr`,
      weightGrams: grams,
    }]);
    setWeightItem(null); setWeightInput("");
  }

  function changeQuantity(lineId: string, amount: number) {
    setCart((current) => current
      .map((item) => item.lineId === lineId ? { ...item, quantity: item.quantity + amount } : item)
      .filter((item) => item.quantity > 0));
  }

  async function splitTableOrder() {
    if (!accountActionsReady || !orderId) return;
    const lines = cart.map((item) => ({ id: Number(item.lineId.replace("saved-", "")), quantity: splitQuantities[item.lineId] || 0 }))
      .filter((item) => item.quantity > 0);
    if (!lines.length || lines.some((item) => !Number.isSafeInteger(item.id)) ||
      lines.reduce((sum, item) => sum + item.quantity, 0) >= cart.reduce((sum, item) => sum + item.quantity, 0)) {
      alert("Ayıracağınız ürünleri seçin; kaynak adisyonda en az bir ürün kalsın."); return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("pos_split_table_order", {
        p_order_id: orderId, p_lines: lines,
      });
      if (error) throw error;
      const table = tables.find((entry) => entry.id === tableId);
      if (table) await selectTable(table, accountLabel ? orderId : undefined);
      await loadData();
      alert("Seçilen ürünler aynı masada yeni bir açık hesaba ayrıldı.");
    } catch (error) { alert(error instanceof Error ? error.message : "Hesap ayrılamadı."); }
    finally { setSaving(false); }
  }

  async function mergeTableOrder() {
    if (!accountActionsReady || !orderId || accountLabel || !mergeSourceOrderId) return;
    const sourceTable = openOrders.find((entry) => entry.id === mergeSourceOrderId);
    if (!sourceTable || !window.confirm("Diğer masanın tüm ürünleri bu adisyona taşınacak. Devam edilsin mi?")) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("pos_merge_table_orders", {
        p_target_order_id: orderId, p_source_order_id: mergeSourceOrderId,
      });
      if (error) throw error;
      const table = tables.find((entry) => entry.id === tableId);
      if (table) await selectTable(table);
      await loadData();
      alert("Adisyonlar ana hesapta birleştirildi.");
    } catch (error) { alert(error instanceof Error ? error.message : "Adisyonlar birleştirilemedi."); }
    finally { setSaving(false); }
  }

  async function replaceItems(targetOrderId: number) {
    const { error: deleteError } = await supabase.from("pos_order_items").delete().eq("order_id", targetOrderId);
    if (deleteError) throw deleteError;
    if (!cart.length) return;
    const { error } = await supabase.from("pos_order_items").insert(cart.map((item) => ({
      order_id: targetOrderId,
      menu_item_id: item.id > 0 ? item.id : null,
      product_name: nameOf(item),
      quantity: item.quantity,
      portion_type: item.portionType,
      portion_label: item.displayPortion,
      weight_grams: item.weightGrams,
      unit_price: item.unitPrice,
      line_total: item.unitPrice * item.quantity,
      is_complimentary: Boolean(item.isComplimentary),
      original_unit_price: item.isComplimentary ? item.originalUnitPrice ?? 0 : null,
    })));
    if (error) throw error;
  }

  async function saveOpen() {
    if (!cart.length) { alert("Sipariş boş."); return; }
    if (orderType === "Masa" && !tableId) { alert("Önce masa seçin."); return; }
    setSaving(true);
    try {
      let targetOrderId = orderId;
      const values = {
        customer_name: customerName || null,
        order_note: orderNote || null,
        subtotal,
        discount_type: discountType,
        discount_value: discountValue ? Number(discountValue.replace(",", ".")) : 0,
        discount_amount: discountAmount,
        total,
      };
      if (!targetOrderId) {
        const { data, error } = await supabase.from("pos_orders").insert({
          receipt_number: `OPEN-${receiptNo()}`,
          order_type: orderType,
          table_id: orderType === "Masa" ? tableId : null,
          ...values,
          payment_method: "pending",
          status: "open",
          source: "pos",
          pos_stage: "new",
        }).select("id").single();
        if (error) throw error;
        targetOrderId = data.id; setOrderId(targetOrderId);
      } else {
        const { error } = await supabase.from("pos_orders").update(values).eq("id", targetOrderId);
        if (error) throw error;
      }
     if (!targetOrderId) {
  throw new Error("Sipariş ID oluşturulamadı.");
}

await replaceItems(targetOrderId);
await loadData();
      if (orderType === "Masa" && tableId) {
        const table = tables.find((entry) => entry.id === tableId);
      if (table) await selectTable(table, accountLabel ? targetOrderId : undefined);
      }
      alert(orderType === "Masa" ? "Adisyon masaya kaydedildi." : "Sipariş beklemeye alındı.");
    } catch (error) {
      alert(error instanceof Error ? error.message : "Kaydedilemedi.");
    } finally { setSaving(false); }
  }

  function requestCancelOrder(
    targetOrderId?: number,
    source?: string | null
  ) {
    const id = targetOrderId ?? orderId;

    if (!canCancelOrder) {
      alert("Adisyon iptali yalnızca admin veya owner tarafından yapılabilir.");
      return;
    }

    if (!id) {
      alert("İptal edilecek kayıtlı bir adisyon yok.");
      return;
    }

    if (source === "trendyol" || source === "yemeksepeti") {
      alert(
        "Harici kanal siparişleri buradan iptal edilemez. Önce ilgili platformda iptal işlemini tamamlayın."
      );
      return;
    }

    setCancelReason("");
    setCancelTarget({
      id,
      source: source ?? null,
    });
  }

  async function confirmCancelOrder() {
    if (!cancelTarget) return;

    const reason = cancelReason.trim();

    if (!reason) {
      alert("İptal nedeni zorunludur.");
      return;
    }

    setSaving(true);

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error("Personel oturumu bulunamadı.");
      }

      const { data: currentOrder, error: orderError } = await supabase
        .from("pos_orders")
        .select("id,status,source")
        .eq("id", cancelTarget.id)
        .single();

      if (orderError) throw orderError;

      if (currentOrder.status !== "open") {
        throw new Error(
          "Bu adisyon artık açık değil. Kapanmış adisyonlar bu ekrandan iptal edilemez."
        );
      }

      if (
        currentOrder.source === "trendyol" ||
        currentOrder.source === "yemeksepeti"
      ) {
        throw new Error(
          "Harici kanal siparişleri önce ilgili platform üzerinden iptal edilmelidir."
        );
      }

      const { error } = await supabase
        .from("pos_orders")
        .update({
          status: "cancelled",
          pos_stage: "cancelled",
          cancelled_at: new Date().toISOString(),
          cancelled_by: user.id,
          cancel_reason: reason,
        })
        .eq("id", cancelTarget.id)
        .eq("status", "open");

      if (error) throw error;

      if (newOrderNotice?.id === cancelTarget.id) {
        setNewOrderNotice(null);
        setAlarmMuted(true);
      }

      if (orderId === cancelTarget.id) {
        setCart([]);
        setOrderId(null);
        setTableId(null);
        setCustomerName("");
        setOrderNote("");
        setDiscountType("none");
        setDiscountValue("");
      }

      if (currentOrder.source === "web") {
        try {
          const response = await fetch("/api/orders/status-email", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              orderId: cancelTarget.id,
              stage: "cancelled",
              cancelReason: reason,
            }),
          });

          const result = await response.json();

          if (!response.ok || !result.ok) {
            console.error(
              "İptal maili gönderilemedi:",
              result.error || result
            );
          }
        } catch (emailError) {
          console.error("İptal maili gönderilemedi:", emailError);
        }
      }

      setChannelMessage(
        `Adisyon #${cancelTarget.id} iptal edildi · ${reason}`
      );
      setCancelTarget(null);
      setCancelReason("");

      await loadData();
    } catch (error) {
      alert(
        error instanceof Error
          ? error.message
          : "Adisyon iptal edilemedi."
      );
    } finally {
      setSaving(false);
    }
  }

  function preparePrint(label: string, paymentLabel: string, nextReceipt: string) {
    setPrintedReceipt(nextReceipt); setPrintedPayment(paymentLabel); setPrintedCart([...cart]);
    setPrintedOrderNote(orderNote);
    setPrintedSubtotal(subtotal); setPrintedDiscount(discountAmount); setPrintedDiscountLabel(discountLabel);
    setPrintedTotal(total); setPrintedOrderLabel(label);
  }

  async function printCurrentOrder() {
    if (!cart.length) { alert("Sipariş boş."); return; }
    const label = orderType === "Masa" ? `${tables.find((table) => table.id === tableId)?.name || "Masa"}${accountLabel ? ` · ${accountLabel}` : ""}` : orderType;
    setQueuingPrint(true);
    try {
      await queuePosPrint({
        receiptNumber: orderId ? `AÇIK-${orderId}` : `AÇIK-${receiptNo()}`,
        orderLabel: label,
        orderNote,
        paymentLabel: "ÖDENMEDİ / AÇIK ADİSYON",
        subtotal, discount: discountAmount, discountLabel, total,
        items: cart.map((item) => ({
          name: `${item.portionType === "half" ? "½ " : ""}${nameOf(item)}${item.displayPortion ? ` (${item.displayPortion})` : ""}${item.isComplimentary ? " · İKRAM" : ""}`,
          quantity: item.quantity, lineTotal: item.unitPrice * item.quantity,
        })),
      });
      alert("Adisyon ana bilgisayardaki yazdırma kuyruğuna eklendi.");
    } catch (error) {
      alert(error instanceof Error ? error.message : "Adisyon yazdırılamadı.");
    } finally { setQueuingPrint(false); }
  }

  async function closeOrder() {
    const mixed = (Number(cash) || 0) + (Number(card) || 0) + (Number(mealCard) || 0);
    if (payment === "mixed" && Math.abs(mixed - total) > 0.01) {
      alert(`Karma ödeme ${money(total)} ₺ olmalı.`); return;
    }
    setSaving(true);
    try {
      const nextReceipt = receiptNo();
      const label = orderType === "Masa" ? `${tables.find((table) => table.id === tableId)?.name || "Masa"}${accountLabel ? ` · ${accountLabel}` : ""}` : orderType;
      const paymentLabel = payment === "internal" ? `${PAYMENT_LABELS[payment]} – ${internalReason}` : PAYMENT_LABELS[payment];
      let targetOrderId = orderId;
      const amounts = {
        cash_amount: payment === "cash" ? total : payment === "mixed" ? Number(cash) || 0 : 0,
        card_amount: ["card", "online"].includes(payment) ? total : payment === "mixed" ? Number(card) || 0 : 0,
        meal_card_amount: ["edenred", "setcard", "pluxee", "meal_card"].includes(payment) ? total : payment === "mixed" ? Number(mealCard) || 0 : 0,
      };
      const values = {
        receipt_number: nextReceipt,
        customer_name: customerName || null,
        order_note: orderNote || null,
        subtotal,
        discount_type: discountType,
        discount_value: discountValue ? Number(discountValue.replace(",", ".")) : 0,
        discount_amount: discountAmount,
        total,
        payment_method: payment,
        ...amounts,
        internal_reason: payment === "internal" ? internalReason : null,
        status: "closed",
        closed_at: new Date().toISOString(),
      };
      if (!targetOrderId) {
        const { data, error } = await supabase.from("pos_orders").insert({
          ...values,
          order_type: orderType,
          table_id: orderType === "Masa" ? tableId : null,
        }).select("id").single();
        if (error) throw error;
        targetOrderId = data.id;
      } else {
        const { error } = await supabase.from("pos_orders").update(values).eq("id", targetOrderId);
        if (error) throw error;
      }

      if (!targetOrderId) {
        throw new Error("Adisyon ID oluşturulamadı.");
      }

      await replaceItems(targetOrderId);

      const { error: stockError } = await supabase.rpc(
        "apply_stock_for_pos_order",
        { p_order_id: targetOrderId }
      );

      if (stockError) {
        throw new Error(`Adisyon kapandı fakat stok düşürülemedi: ${stockError.message}`);
      }

      preparePrint(label, paymentLabel, nextReceipt);
      setPaymentOpen(false);
      if (printAfterClose) {
        try {
          await queuePosPrint({
            receiptNumber: nextReceipt, orderLabel: label, paymentLabel,
            orderNote,
            subtotal, discount: discountAmount, discountLabel, total,
            items: cart.map((item) => ({
              name: `${item.portionType === "half" ? "½ " : ""}${nameOf(item)}${item.displayPortion ? ` (${item.displayPortion})` : ""}${item.isComplimentary ? " · İKRAM" : ""}`,
              quantity: item.quantity, lineTotal: item.unitPrice * item.quantity,
            })),
          });
        } catch (error) {
          alert(`Adisyon kapandı ancak ana bilgisayara yazdırılamadı: ${error instanceof Error ? error.message : "Kuyruk hatası"}`);
        }
      }
      setCart([]); setOrderId(null); setTableId(null); setAccountLabel(""); setCustomerName(""); setOrderNote("");
      setDiscountType("none"); setDiscountValue("");
      await loadData();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Adisyon kapatılamadı.");
    } finally { setSaving(false); }
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError(null);
    setSessionLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      setSessionLoading(false);
      setLoginError("E-posta veya şifre hatalı.");
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setCart([]);
    setOrderId(null);
    setTableId(null);
    setIncomingOrders([]);
    setOpenOrders([]);
  }

  if (sessionLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4efe5] px-4 text-[#292821]">
        <div className="rounded-3xl border border-[#6e1f12]/15 bg-white px-8 py-7 text-center shadow-sm">
          <p className="text-lg font-bold text-[#6e1f12]" style={{ fontFamily: BRAND_FONT }}>
            Leman&apos;s Deli POS
          </p>
          <p className="mt-2 text-sm opacity-60">Yetki kontrol ediliyor...</p>
        </div>
      </main>
    );
  }

  if (!loggedIn) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4efe5] px-4 text-[#292821]">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-md rounded-3xl border border-[#6e1f12]/15 bg-white p-7 shadow-sm"
        >
          <h1 className="text-3xl font-bold text-[#6e1f12]" style={{ fontFamily: BRAND_FONT }}>
            Leman&apos;s Deli POS
          </h1>
          <p className="mt-2 text-sm opacity-60">Personel hesabınızla giriş yapın.</p>

          <label className="mt-6 block text-sm font-semibold">
            E-posta
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1.5 w-full rounded-xl border px-3 py-3 outline-none focus:border-[#6e1f12]"
            />
          </label>

          <label className="mt-4 block text-sm font-semibold">
            Şifre
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1.5 w-full rounded-xl border px-3 py-3 outline-none focus:border-[#6e1f12]"
            />
          </label>

          {loginError && (
            <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
              {loginError}
            </p>
          )}

          <button
            type="submit"
            className="mt-5 w-full rounded-xl bg-[#6e1f12] px-4 py-3 font-bold text-white"
          >
            POS&apos;a Giriş Yap
          </button>

          <p className="mt-4 text-xs leading-5 opacity-50">
            Yalnızca aktif cashier, kitchen, admin veya owner personel hesapları POS&apos;a erişebilir.
          </p>
        </form>
      </main>
    );
  }

  return (
    <>
      <style jsx global>{`
        @page { size: 58mm auto; margin: 0; }
        @media print {
          html, body { width: 58mm !important; margin: 0 !important; padding: 0 !important; background: white !important; }
          body * { visibility: hidden !important; }
          #thermal-receipt, #thermal-receipt * { visibility: visible !important; box-sizing: border-box !important; }
          #thermal-receipt { position: absolute !important; top: 0 !important; left: 0 !important; width: 48mm !important; margin: 0 !important; padding: 1.5mm !important; background: white !important; color: black !important; }
          .no-print { display: none !important; }
        }
      `}</style>

      <main className="min-h-screen min-w-0 overflow-x-hidden bg-[#f4efe5] pb-28 text-[#292821] lg:pb-0">
        <div className="no-print mx-auto w-full max-w-[1500px] min-w-0 px-3 py-4 sm:px-4 sm:py-5">
          <header className="mb-5 flex flex-col gap-4 border-b border-[#6e1f12]/15 pb-5 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-3xl font-bold text-[#6e1f12]" style={{ fontFamily: BRAND_FONT }}>Leman&apos;s Deli POS</h1>
              <p className="mt-1 text-sm opacity-50">Masa, gramaj, indirim ve ödeme yönetimi</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href="#pos-products" className="rounded-xl bg-[#6e1f12] px-4 py-2 text-sm font-semibold text-white">🔎 Ürün Bul</a>
              <button type="button" onClick={() => startNonTable("Paket")} className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">📦 Yeni Paket</button>
              <button type="button" onClick={() => startNonTable("Gel-Al")} className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">🛍 Yeni Gel-Al</button>
              <a href="/pos/preorders" className="rounded-xl border border-[#6e1f12] bg-[#6e1f12] px-4 py-2 text-sm font-semibold !text-white">Ön Siparişler</a>
              <a href="/pos/orders" className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">Kapanan Adisyonlar</a>
              <a href="/pos/report" className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">Raporlar</a>
              <a href="/pos/stock" className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">Stok</a>
              <a href="/pos/stock/link" className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold">Stok Bağlantıları</a>
              {(staffRole === "admin" || staffRole === "owner") && (
                <a href="/tv-menu/admin" className="rounded-xl border bg-white px-4 py-2 text-sm">Menü Yönetimi</a>
              )}
              <span className="rounded-xl border border-[#6e1f12]/15 bg-[#fffdf8] px-3 py-2 text-xs font-bold uppercase text-[#6e1f12]">
                {staffRole}
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="hidden rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 lg:inline-flex"
              >
                Çıkış
              </button>
            </div>
          </header>

          {onlineSettings && (staffRole === "admin" || staffRole === "owner") && (
            <section className="mb-5 rounded-3xl border-2 border-[#6e1f12]/15 bg-white p-4">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div>
                  <h2
                    className="text-xl font-bold text-[#6e1f12]"
                    style={{ fontFamily: BRAND_FONT }}
                  >
                    Online Sipariş Kontrolü
                  </h2>
                  <p className="mt-1 text-xs opacity-50">
                    lemansdeli.com menüsünden gelen siparişleri buradan açıp kapat.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={savingOnlineSettings}
                  onClick={() =>
                    void saveOnlineSettings({
                      ordering_enabled: !onlineSettings.ordering_enabled,
                    })
                  }
                  className={`rounded-2xl px-5 py-3 text-sm font-bold text-white ${
                    onlineSettings.ordering_enabled
                      ? "bg-green-700"
                      : "bg-red-700"
                  }`}
                >
                  {onlineSettings.ordering_enabled
                    ? "🟢 ONLINE SİPARİŞ AÇIK"
                    : "🔴 ONLINE SİPARİŞ KAPALI"}
                </button>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={() =>
                    void saveOnlineSettings({
                      pickup_enabled: !onlineSettings.pickup_enabled,
                    })
                  }
                  className={`rounded-xl border px-4 py-3 text-sm font-bold ${
                    onlineSettings.pickup_enabled
                      ? "border-green-200 bg-green-50 text-green-800"
                      : "border-red-200 bg-red-50 text-red-800"
                  }`}
                >
                  Gel-Al: {onlineSettings.pickup_enabled ? "Açık" : "Kapalı"}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void saveOnlineSettings({
                      delivery_enabled: !onlineSettings.delivery_enabled,
                    })
                  }
                  className={`rounded-xl border px-4 py-3 text-sm font-bold ${
                    onlineSettings.delivery_enabled
                      ? "border-green-200 bg-green-50 text-green-800"
                      : "border-red-200 bg-red-50 text-red-800"
                  }`}
                >
                  Paket Servis: {onlineSettings.delivery_enabled ? "Açık" : "Kapalı"}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void saveOnlineSettings({
                      auto_schedule_enabled:
                        !onlineSettings.auto_schedule_enabled,
                    })
                  }
                  className={`rounded-xl border px-4 py-3 text-sm font-bold ${
                    onlineSettings.auto_schedule_enabled
                      ? "border-blue-200 bg-blue-50 text-blue-800"
                      : "border-black/10 bg-white"
                  }`}
                >
                  Saat Kuralı:{" "}
                  {onlineSettings.auto_schedule_enabled ? "Açık" : "Kapalı"}
                </button>

                <button
                  type="button"
                  onClick={() => void toggleAlerts()}
                  className={`rounded-xl border px-4 py-3 text-sm font-bold ${
                    alertsEnabled
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-black/10 bg-white"
                  }`}
                >
                  🔔 Alarm & Bildirim: {alertsEnabled ? "Açık" : "Kapalı"}
                </button>
                <button
                  type="button"
                  onClick={() => ringNewOrder(true)}
                  className="rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-black text-red-800"
                >
                  🚨 TEST ALARMI
                </button>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <label className="text-xs font-semibold">
                  Açılış
                  <input
                    type="time"
                    value={onlineSettings.open_time.slice(0, 5)}
                    onChange={(event) =>
                      setOnlineSettings({
                        ...onlineSettings,
                        open_time: event.target.value,
                      })
                    }
                    onBlur={() => void saveOnlineSettings({})}
                    className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>

                <label className="text-xs font-semibold">
                  Kapanış
                  <input
                    type="time"
                    value={onlineSettings.close_time.slice(0, 5)}
                    onChange={(event) =>
                      setOnlineSettings({
                        ...onlineSettings,
                        close_time: event.target.value,
                      })
                    }
                    onBlur={() => void saveOnlineSettings({})}
                    className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>

                <label className="text-xs font-semibold">
                  Gel-Al minimum ₺
                  <input
                    type="number"
                    min="0"
                    value={onlineSettings.pickup_minimum}
                    onChange={(event) =>
                      setOnlineSettings({
                        ...onlineSettings,
                        pickup_minimum: Number(event.target.value || 0),
                      })
                    }
                    onBlur={() => void saveOnlineSettings({})}
                    className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>

                <label className="text-xs font-semibold">
                  Paket minimum ₺
                  <input
                    type="number"
                    min="0"
                    value={onlineSettings.delivery_minimum}
                    onChange={(event) =>
                      setOnlineSettings({
                        ...onlineSettings,
                        delivery_minimum: Number(event.target.value || 0),
                      })
                    }
                    onBlur={() => void saveOnlineSettings({})}
                    className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>
              </div>

              <p className="mt-3 text-xs text-black/60">
                Haftalık online sipariş saatleri (Saat Kuralı açıkken): Pazartesi ve Çarşamba–Pazar{" "}
                {onlineSettings.open_time.slice(0, 5)}–
                {onlineSettings.close_time.slice(0, 5)}; Salı kapalı.
              </p>

              <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <label className="text-xs font-semibold">
                  Hazırlık min. dk
                  <input
                    type="number"
                    min="0"
                    value={onlineSettings.prep_time_min}
                    onChange={(event) =>
                      setOnlineSettings({
                        ...onlineSettings,
                        prep_time_min: Number(event.target.value || 0),
                      })
                    }
                    onBlur={() => void saveOnlineSettings({})}
                    className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>

                <label className="text-xs font-semibold">
                  Hazırlık max. dk
                  <input
                    type="number"
                    min={onlineSettings.prep_time_min}
                    value={onlineSettings.prep_time_max}
                    onChange={(event) =>
                      setOnlineSettings({
                        ...onlineSettings,
                        prep_time_max: Number(event.target.value || 0),
                      })
                    }
                    onBlur={() => void saveOnlineSettings({})}
                    className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>

                <label className="text-xs font-semibold md:col-span-2">
                  Yoğunluk mesajı
                  <input
                    value={onlineSettings.busy_message || ""}
                    onChange={(event) =>
                      setOnlineSettings({
                        ...onlineSettings,
                        busy_message: event.target.value,
                      })
                    }
                    onBlur={() => void saveOnlineSettings({})}
                    placeholder="Örn. Yoğunluk nedeniyle hazırlık süresi uzayabilir."
                    className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>
              </div>
            </section>
          )}

          {incomingOrders.length > 0 && (
            <section className="mb-5 rounded-3xl border-2 border-[#6e1f12]/20 bg-white p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2
                    className="text-xl font-bold text-[#6e1f12]"
                    style={{ fontFamily: BRAND_FONT }}
                  >
                    Yeni Siparişler
                  </h2>
                  <p className="mt-1 text-xs opacity-50">
                    Web, POS, Trendyol Go ve Yemeksepeti siparişleri burada toplanır.
                  </p>
                </div>
                <span className="rounded-full bg-[#6e1f12] px-3 py-1.5 text-xs font-bold text-white">
                  {incomingOrders.length}
                </span>
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                {incomingOrders.map((order) => {
                  const call = phoneHref(order.customer_phone);
                  const whatsapp = whatsappHref(order.customer_phone);
                  const maps = mapsHref(order.delivery_address);
                  const stage = order.pos_stage || "new";
                  const isPickup =
                    order.order_type === "Gel-Al" ||
                    order.order_type === "Gel Al";
                  const yemeksepetiPayload =
                    order.source === "yemeksepeti" &&
                    order.external_payload &&
                    typeof order.external_payload === "object"
                      ? (order.external_payload as {
                          preOrder?: boolean;
                          payment?: { type?: string | null };
                          comments?: { customerComment?: string | null };
                          delivery?: {
                            expectedDeliveryTime?: string | null;
                            address?: { deliveryInstructions?: string | null };
                          };
                        })
                      : null;
                  const expectedDeliveryTime =
                    yemeksepetiPayload?.delivery?.expectedDeliveryTime || null;
                  const expectedDeliveryDate = expectedDeliveryTime
                    ? new Date(expectedDeliveryTime)
                    : null;
                  const expectedDeliveryMillis = expectedDeliveryDate?.getTime();
                  const expectedDeliveryIsValid = Number.isFinite(
                    expectedDeliveryMillis
                  );
                  const remainingMinutes =
                    expectedDeliveryIsValid && expectedDeliveryMillis !== undefined
                    ? Math.round(
                        (expectedDeliveryMillis - Date.now()) / 60_000
                      )
                    : null;
                  const deliveryInstruction =
                    yemeksepetiPayload?.delivery?.address?.deliveryInstructions ||
                    yemeksepetiPayload?.comments?.customerComment ||
                    null;
                  // A mention such as "çatal bıçak istemiyorum" is not a request.
                  const explicitCutleryRequest = (value: string | null | undefined) =>
                    /^(?:lütfen\s+)?(?:çatal\s*(?:ve|\/|,)?\s*bıçak(?:\s+takımı)?\s+(?:istiyorum|gönderin|ekleyin)|servis\s+istiyorum)[.!\s]*$|^(?:please\s+include\s+cutlery|cutlery\s+requested)[.!\s]*$/iu.test(value?.trim() || "");
                  const wantsCutlery = explicitCutleryRequest(deliveryInstruction);
                  const webCutleryRequested = order.source === "web" &&
                    (order.order_note || "").split("\n").includes("Servis istiyorum (çatal/bıçak)");

                  return (
                    <article
                      key={order.id}
                      className="rounded-2xl border border-black/10 bg-[#fffdf8] p-4 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${sourceBadgeClass(order.source)}`}>
                            {stage === "new" ? "YENİ · " : ""}
                            {sourceLabel(order.source)}
                          </span>
                          <p className="mt-2 text-lg font-bold text-[#6e1f12]">
                            {order.customer_name || "İsimsiz müşteri"}
                          </p>
                          <p className="mt-1 text-xs opacity-55">
                            {order.receipt_number || `Sipariş #${order.id}`} ·{" "}
                            {order.order_type || "Paket"}
                            {order.created_at && (
                              <> · Sipariş saati: {new Date(order.created_at).toLocaleTimeString("tr-TR", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}</>
                            )}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xl font-bold text-[#6e1f12]">
                            {money(Number(order.total || 0))} ₺
                          </p>
                          {order.source === "trendyol" && order.payment_method === "Online Kart Ödemesi" && (
                            <span className="mt-1 inline-flex rounded-full bg-green-100 px-2.5 py-1 text-[10px] font-bold text-green-800">
                              ✓ ONLINE ÖDENDİ
                            </span>
                          )}
                        </div>
                      </div>

                      {order.customer_phone && (
                        <p className="mt-3 text-sm font-semibold">
                          📱 {order.customer_phone}
                        </p>
                      )}
                      {order.delivery_address && (
                        <p className="mt-2 text-sm leading-5">
                          📍 {order.delivery_address}
                        </p>
                      )}
                      {yemeksepetiPayload && (
                        <div className="mt-3 rounded-xl border border-pink-200 bg-pink-50 px-3 py-3 text-sm leading-5">
                          <p className="font-bold text-pink-900">
                            Yemeksepeti operasyon bilgisi
                          </p>
                          <div className="mt-1 space-y-1 text-pink-950">
                            {yemeksepetiPayload.preOrder && (
                              <p>📅 Ön sipariş</p>
                            )}
                            {yemeksepetiPayload.payment?.type && (
                              <p>💳 Ödeme: {yemeksepetiPayload.payment.type}</p>
                            )}
                            {expectedDeliveryIsValid && expectedDeliveryDate && (
                              <p>
                                ⏱ Hedef teslim: {expectedDeliveryDate.toLocaleString("tr-TR", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                                {remainingMinutes !== null &&
                                  ` · ${
                                    remainingMinutes >= 0
                                      ? `${remainingMinutes} dk kaldı`
                                      : `${Math.abs(remainingMinutes)} dk geçti`
                                  }`}
                              </p>
                            )}
                            {deliveryInstruction && (
                              <p>📝 Teslimat talimatı: {deliveryInstruction}</p>
                            )}
                            {wantsCutlery && <p>🍴 Çatal / bıçak istiyor</p>}
                          </div>
                        </div>
                      )}
                      {webCutleryRequested && (
                        <p className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900">🍴 Servis istiyor</p>
                      )}
                      {order.source !== "yemeksepeti" && order.order_note && (
                        <p className="mt-2 whitespace-pre-line rounded-xl bg-amber-50 px-3 py-2 text-sm">
                          <strong>Not:</strong> {order.order_note}
                        </p>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void openIncomingOrder(order)}
                          className="rounded-xl border border-[#6e1f12] bg-white px-3 py-2 text-xs font-bold text-[#6e1f12]"
                        >
                          🧾 Ürünleri Gör
                        </button>
                        {call && (
                          <a
                            href={call}
                            className="rounded-xl border bg-white px-3 py-2 text-xs font-bold"
                          >
                            📞 Ara
                          </a>
                        )}
                        {whatsapp && (
                          <a
                            href={whatsapp}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs font-bold text-green-800"
                          >
                            WhatsApp
                          </a>
                        )}
                        {maps && (
                          <a
                            href={maps}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800"
                          >
                            📍 Haritada Aç
                          </a>
                        )}
                        {stage === "new" && (
                        <button
                          type="button"
                          onClick={() => void acceptIncomingOrder(order)}
                          disabled={acceptingOrderId === order.id}
                          className="rounded-xl bg-[#6e1f12] px-3 py-2 text-xs font-bold text-white disabled:cursor-wait disabled:opacity-50"
                        >
                          {acceptingOrderId === order.id ? "İşleniyor…" : "✓ Kabul Et"}
                        </button>
                        )}

                        <button
                          type="button"
                          onClick={() => startCompleteIncomingOrder(order)}
                          className="rounded-xl border border-green-700 bg-green-700 px-3 py-2 text-xs font-bold text-white"
                        >
                          ✓ {isPickup ? "Teslim Alındı" : "Teslim Edildi"} · Kapat
                        </button>


                        {canCancelOrder && order.source === "web" && (
                          <button
                            type="button"
                            onClick={() => requestCancelOrder(order.id, order.source)}
                            disabled={saving}
                            className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 disabled:opacity-40"
                          >
                            İptal Et
                          </button>
                        )}
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {[
                          ["new", "Yeni"],
                          ["accepted", "Kabul Edildi"],
                          ["preparing", "Hazırlanıyor"],
                          ["ready", isPickup ? "Hazır" : "Kurye Bekliyor"],
                          ...(!isPickup ? [["on_the_way", "Yolda"]] : []),
                        ].map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() =>
                              void setIncomingStage(
                                order.id,
                                value as
                                  | "new"
                                  | "accepted"
                                  | "preparing"
                                  | "ready"
                                  | "on_the_way"
                              )
                            }
                            className={`rounded-lg border px-2 py-2 text-[11px] font-bold ${
                              stage === value
                                ? "border-[#6e1f12] bg-[#6e1f12] text-white"
                                : "bg-white"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
 
          <section className="mb-5 rounded-3xl border border-[#6e1f12]/10 bg-white p-4">
            <h2 className="mb-3 text-xl font-bold text-[#6e1f12]" style={{ fontFamily: BRAND_FONT }}>Masalar</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {tables.map((table) => {
                const accounts = openOrders.filter((order) => order.table_id === table.id || order.account_table_id === table.id);
                const open = accounts.length > 0;
                const selected = tableId === table.id && orderType === "Masa";
                return (
                  <button key={table.id} type="button" onClick={() => void selectTable(table)} className={`rounded-2xl border p-4 text-left ${selected ? "border-[#6e1f12] ring-2 ring-[#6e1f12]/20" : open ? "border-red-800/30 bg-red-50" : "border-green-800/20 bg-green-50"}`}>
                    <p className="font-bold">{table.name}</p><p className="mt-2 text-xs opacity-60">{open ? `${accounts.length} hesap · ${money(accounts.reduce((sum, account) => sum + Number(account.total), 0))} ₺` : "Boş"}</p>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_410px]">
            <section id="pos-products" className="min-w-0 scroll-mt-4">
              <div className="mb-4 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-[#6e1f12]">
                Aktif işlem: {orderType === "Masa" ? `${tables.find((table) => table.id === tableId)?.name || "Masa seçilmedi"}${accountLabel ? ` · ${accountLabel}` : ""}` : orderType}
              </div>
              <label htmlFor="pos-product-search" className="mb-2 block text-sm font-bold text-[#6e1f12]">Ürün ara</label>
              <div className="mb-4 flex min-w-0 gap-2">
                <input id="pos-product-search" type="search" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Ürün adı yazın, örn. humus" className="min-w-0 w-full rounded-xl border bg-white px-4 py-3 text-base outline-none focus:border-[#6e1f12]" />
                {productSearch && <button type="button" onClick={() => setProductSearch("")} className="shrink-0 rounded-xl border bg-white px-3 text-sm font-bold">Temizle</button>}
              </div>
              <div className="mb-4 flex min-w-0 flex-wrap gap-2 pb-2">
                {categories.map((category) => (
                  <button key={category.id} type="button" onClick={() => { setActiveCategoryId(category.id); setProductSearch(""); }} className={`rounded-full border px-3 py-2 text-sm font-bold sm:px-4 ${!productSearch && activeCategoryId === category.id ? "bg-[#6e1f12] text-white" : "bg-white text-[#6e1f12]"}`}>
                    {category.name_tr}
                  </button>
                ))}
              </div>
              {loading ? <p>Ürünler yükleniyor...</p> : (
                visibleItems.length === 0 ? <p className="rounded-xl bg-white p-4 text-sm">{productSearch ? "Aramanızla eşleşen ürün yok." : "Bu kategoride ürün yok."}</p> :
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {visibleItems.map((item) => {
                    const slug = categorySlug(item, categories);
                    const isPortion = HALF_CATEGORIES.has(slug);
                    const isWeight = WEIGHT_CATEGORIES.has(slug);
                    return (
                      <article key={item.id} className="flex min-w-0 flex-col rounded-2xl border border-[#6e1f12]/10 bg-white p-4 shadow-sm sm:min-h-40">
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-bold text-[#6e1f12]" style={{ fontFamily: BRAND_FONT }}>{nameOf(item)}</p>
                          {!item.active && <p className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">Menüde kapalı · POS&apos;ta eklenebilir</p>}
                          {item.portion && <p className="mt-1 text-sm opacity-55">{item.portion}</p>}
                          <p className="mt-3 text-lg font-bold">
                            {money(item.price ?? 0)} ₺
                            {isWeight ? ` / ${weightPriceLabel(item).replace(" fiyatı", "")}` : ""}
                          </p>
                        </div>
                        {isPortion ? (
                          <div className="mt-4 grid grid-cols-2 gap-2">
                            <button type="button" onClick={() => addStandard(item, "full")} className="rounded-xl bg-[#6e1f12] px-3 py-3 text-sm font-bold text-white">+ Tam</button>
                            <button type="button" onClick={() => addStandard(item, "half")} className="rounded-xl border bg-[#f4efe5] px-3 py-3 text-sm font-bold text-[#6e1f12]">+ ½</button>
                          </div>
                        ) : isWeight ? (
                          <button type="button" onClick={() => { setWeightItem(item); setWeightInput(""); }} className="mt-4 rounded-xl bg-[#6e1f12] px-3 py-3 text-sm font-bold text-white">Gram Gir</button>
                        ) : (
                          <button type="button" onClick={() => addStandard(item, "unit")} className="mt-4 rounded-xl bg-[#6e1f12] px-3 py-3 text-sm font-bold text-white">+ Sepete Ekle</button>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <aside id="pos-current-order" className="h-fit scroll-mt-4 rounded-3xl border border-[#6e1f12]/10 bg-white p-5 shadow-sm lg:sticky lg:top-5">
              <h2 className="text-2xl font-bold text-[#6e1f12]" style={{ fontFamily: BRAND_FONT }}>Adisyon</h2>
              {orderType === "Masa" && tableId && openOrders.some((entry) => entry.account_table_id === tableId) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { const table = tables.find((entry) => entry.id === tableId); if (table) void selectTable(table, undefined, true); }} className={`rounded-lg border px-3 py-2 text-xs font-bold ${!accountLabel ? "bg-[#6e1f12] text-white" : ""}`}>Ana hesap</button>
                  {openOrders.filter((entry) => entry.account_table_id === tableId).map((entry) => (
                    <button key={entry.id} type="button" onClick={() => { const table = tables.find((item) => item.id === tableId); if (table) void selectTable(table, entry.id, true); }} className={`rounded-lg border px-3 py-2 text-xs font-bold ${orderId === entry.id ? "bg-[#6e1f12] text-white" : ""}`}>{entry.account_label || `Hesap ${entry.id}`} · {money(entry.total)} ₺</button>
                  ))}
                </div>
              )}
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Müşteri adı" className="mt-4 w-full rounded-xl border px-3 py-3" />
              <div className="mt-5 space-y-3">
                {!cart.length ? <p className="rounded-xl bg-[#f4efe5] px-4 py-6 text-center text-sm opacity-50">Henüz ürün eklenmedi.</p> : cart.map((item) => (
                  <div key={item.lineId} className="rounded-xl border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div><p className="font-semibold">{item.portionType === "half" ? "½ " : ""}{nameOf(item)}{item.isComplimentary ? " · İKRAM" : ""}</p>{item.displayPortion && <p className="mt-1 text-xs opacity-50">{item.displayPortion}</p>}</div>
                      <p className="shrink-0 font-bold">{money(item.unitPrice * item.quantity)} ₺</p>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button type="button" onClick={() => changeQuantity(item.lineId, -1)} className="h-9 w-9 rounded-full border">−</button>
                      <span className="min-w-8 text-center font-bold">{item.quantity}</span>
                      <button type="button" onClick={() => changeQuantity(item.lineId, 1)} className="h-9 w-9 rounded-full border">+</button>
                      <button type="button" onClick={() => toggleComplimentary(item.lineId)} className={`ml-auto rounded-lg border px-2 py-2 text-xs font-bold ${item.isComplimentary ? "border-amber-600 bg-amber-100 text-amber-900" : ""}`}>{item.isComplimentary ? "İkramı kaldır" : item.quantity > 1 ? "1 adet ikram" : "İkram yap"}</button>
                    </div>
                  </div>
                ))}
              </div>
              <textarea value={orderNote} onChange={(e) => setOrderNote(e.target.value)} rows={3} placeholder="Sipariş notu..." className="mt-4 w-full rounded-xl border px-3 py-3" />

              <div className="mt-5 rounded-2xl bg-[#f4efe5] p-4">
                <p className="mb-3 text-sm font-semibold text-[#6e1f12]">İndirim</p>
                <div className="grid grid-cols-4 gap-2">
                  <button type="button" onClick={() => { setDiscountType("none"); setDiscountValue(""); }} className={`rounded-xl border px-2 py-2 text-xs font-bold ${discountType === "none" ? "bg-[#6e1f12] text-white" : "bg-white"}`}>Yok</button>
                  {[5, 10, 15].map((value) => <button key={value} type="button" onClick={() => { setDiscountType("percent"); setDiscountValue(String(value)); }} className={`rounded-xl border px-2 py-2 text-xs font-bold ${discountType === "percent" && discountValue === String(value) ? "bg-[#6e1f12] text-white" : "bg-white"}`}>%{value}</button>)}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setDiscountType("percent"); setDiscountValue("20"); }} className={`rounded-xl border px-3 py-2 text-xs font-bold ${discountType === "percent" && discountValue === "20" ? "bg-[#6e1f12] text-white" : "bg-white"}`}>%20</button>
                  <button type="button" onClick={() => { setDiscountType("amount"); setDiscountValue(""); }} className={`rounded-xl border px-3 py-2 text-xs font-bold ${discountType === "amount" ? "bg-[#6e1f12] text-white" : "bg-white"}`}>₺ Manuel</button>
                </div>
                {discountType !== "none" && <input type="number" min="0" step="0.01" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} placeholder={discountType === "percent" ? "İndirim yüzdesi" : "İndirim tutarı"} className="mt-2 w-full rounded-xl border bg-white px-3 py-3" />}
              </div>

              <div className="mt-5 space-y-1 border-t pt-4 text-sm">
                <div className="flex justify-between"><span>Ara toplam</span><span>{money(subtotal)} ₺</span></div>
                {discountAmount > 0 && <div className="flex justify-between text-[#6e1f12]"><span>İndirim {discountLabel}</span><span>-{money(discountAmount)} ₺</span></div>}
                <div className="flex justify-between pt-2 text-lg font-semibold"><span>Ödenecek</span><span className="text-2xl font-bold text-[#6e1f12]">{money(total)} ₺</span></div>
              </div>

              {orderType === "Masa" && orderId && (
                <div className="mt-5 rounded-2xl border border-[#6e1f12]/20 bg-[#faf7f0] p-4">
                  <p className="font-bold text-[#6e1f12]">Hesap işlemleri</p>
                  {!accountActionsReady && <p className="mt-1 text-xs text-amber-900">Önce değişiklikleri Masaya Kaydet ile kaydedin; genel indirim varsa kaldırın.</p>}
                  <div className="mt-3 flex gap-2">
                    <button type="button" disabled={!accountActionsReady || saving} onClick={() => setSplitOpen((value) => !value)} className="rounded-xl border bg-white px-3 py-2 text-sm font-bold disabled:opacity-40">Hesabı Ayır</button>
                    {!accountLabel && <button type="button" disabled={!accountActionsReady || saving} onClick={() => setSplitOpen(false)} className="rounded-xl border bg-white px-3 py-2 text-sm font-bold disabled:opacity-40">Birleştir</button>}
                  </div>
                  {splitOpen && accountActionsReady ? (
                    <div className="mt-3 space-y-3 text-sm">
                      <p>Yeni adisyona taşınacak miktarlar:</p>
                      {cart.map((item) => (
                        <label key={item.lineId} className="flex items-center justify-between gap-2">
                          <span>{nameOf(item)}{item.isComplimentary ? " (İkram)" : ""} · {item.quantity} adet</span>
                          <input type="number" min="0" max={item.quantity} step="1" value={splitQuantities[item.lineId] || 0}
                            onChange={(event) => setSplitQuantities((current) => ({ ...current, [item.lineId]: Math.max(0, Math.min(item.quantity, Math.floor(Number(event.target.value) || 0))) }))}
                            className="w-20 rounded-lg border px-2 py-2 text-right" />
                        </label>
                      ))}
                      <button type="button" onClick={() => void splitTableOrder()} disabled={saving} className="w-full rounded-xl bg-[#6e1f12] p-3 font-bold text-white disabled:opacity-40">Aynı Masada Yeni Hesap Aç</button>
                    </div>
                  ) : accountActionsReady && !accountLabel && (
                    <div className="mt-3 flex gap-2">
                      <select value={mergeSourceOrderId ?? ""} onChange={(event) => setMergeSourceOrderId(Number(event.target.value) || null)} className="min-w-0 flex-1 rounded-xl border bg-white p-2 text-sm">
                        <option value="">Birleştirilecek açık masa</option>
                        {openOrders.filter((order) => order.id !== orderId && (order.table_id != null || order.account_table_id === tableId)).map((order) =>
                          <option key={order.id} value={order.id}>{tables.find((table) => table.id === (order.table_id ?? order.account_table_id))?.name || `Masa ${order.table_id ?? order.account_table_id}`}{order.account_label ? ` · ${order.account_label}` : ""} · {money(order.total)} ₺</option>)}
                      </select>
                      <button type="button" onClick={() => void mergeTableOrder()} disabled={saving || !mergeSourceOrderId} className="rounded-xl bg-[#6e1f12] px-3 text-sm font-bold text-white disabled:opacity-40">Birleştir</button>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-5 grid grid-cols-2 gap-3">
                <button type="button" onClick={() => void printCurrentOrder()} disabled={!cart.length || queuingPrint} className="rounded-xl border px-4 py-4 font-bold disabled:opacity-40">{queuingPrint ? "Gönderiliyor..." : "Adisyon Yazdır"}</button>
                <button type="button" onClick={() => void saveOpen()} disabled={saving || !cart.length} className="rounded-xl border border-[#6e1f12]/20 px-4 py-4 font-bold text-[#6e1f12] disabled:opacity-40">{orderType === "Masa" ? "Masaya Kaydet" : "Beklemeye Al"}</button>
              </div>
              {canCancelOrder && orderId && (
                <button
                  type="button"
                  onClick={() => requestCancelOrder()}
                  disabled={saving}
                  className="mt-3 w-full rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 font-bold text-red-800 disabled:opacity-40"
                >
                  Adisyonu İptal Et
                </button>
              )}
              <button type="button" onClick={() => { if (!cart.length) return; setPaymentOpen(true); setPayment("cash"); setCash(""); setCard(""); setMealCard(""); }} disabled={saving || !cart.length} className="mt-3 w-full rounded-xl bg-[#6e1f12] px-4 py-4 font-bold text-white disabled:opacity-40">Hesabı Kapat</button>
            </aside>
          </div>
        </div>

        <div className="no-print fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-3 z-40 flex flex-col items-end gap-2 lg:hidden">
          {(orderType !== "Masa" || tableId !== null || cart.length > 0) && (
            <button type="button" onClick={() => scrollToMobileSection("pos-current-order")} className="rounded-full bg-[#6e1f12] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-black/25">
              Adisyona Git {cart.length > 0 ? `(${cart.length})` : ""} ↓
            </button>
          )}
          <button type="button" onClick={() => void handleLogout()} className="rounded-full border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 shadow-md">
            Çıkış
          </button>
        </div>

        {newOrderNotice && (
          <div className="fixed inset-x-4 top-4 z-[120] mx-auto max-w-xl rounded-2xl border-2 border-[#6e1f12] bg-white p-4 shadow-2xl no-print">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${sourceBadgeClass(newOrderNotice.source)}`}>
                  YENİ · {sourceLabel(newOrderNotice.source)}
                </span>
                <p className="mt-2 text-lg font-bold text-[#6e1f12]">
                  {newOrderNotice.customer_name || "Yeni müşteri"}
                </p>
                <p className="mt-1 text-sm">
                  {money(Number(newOrderNotice.total || 0))} ₺
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={muteCurrentAlarm}
                  className="rounded-xl border px-4 py-2 text-sm font-bold"
                >
                  🔕 Sustur
                </button>
                <button
                  type="button"
                  onClick={() => void acceptIncomingOrder(newOrderNotice)}
                  disabled={acceptingOrderId === newOrderNotice.id}
                  className="rounded-xl bg-[#6e1f12] px-4 py-2 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-50"
                >
                  {acceptingOrderId === newOrderNotice.id ? "İşleniyor…" : "✓ Kabul Et"}
                </button>
              </div>
            </div>
          </div>
        )}


        {cancelTarget && (
          <div className="no-print fixed inset-0 z-[20000] flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-md rounded-3xl border border-black/10 bg-[#fffaf4] p-6 shadow-2xl">
              <h2
                className="text-2xl font-bold text-[#6e1f12]"
                style={{ fontFamily: BRAND_FONT }}
              >
                Adisyonu İptal Et
              </h2>

              <p className="mt-2 text-sm opacity-60">
                Adisyon #{cancelTarget.id} silinmeyecek; iptal kaydı olarak saklanacak.
              </p>

              <label className="mt-5 block text-sm font-bold">
                İptal nedeni
                <textarea
                  autoFocus
                  rows={4}
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  placeholder="Örn. Müşteri vazgeçti, yanlış adisyon açıldı..."
                  className="mt-2 w-full resize-none rounded-2xl border border-black/15 bg-white px-4 py-3 outline-none focus:border-[#6e1f12]/50"
                />
              </label>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setCancelTarget(null);
                    setCancelReason("");
                  }}
                  disabled={saving}
                  className="rounded-2xl border border-black/10 bg-white px-4 py-3 font-bold"
                >
                  Vazgeç
                </button>

                <button
                  type="button"
                  onClick={() => void confirmCancelOrder()}
                  disabled={saving || !cancelReason.trim()}
                  className="rounded-2xl bg-red-700 px-4 py-3 font-bold text-white disabled:opacity-40"
                >
                  {saving ? "İptal ediliyor..." : "Adisyonu İptal Et"}
                </button>
              </div>
            </div>
          </div>
        )}

        {weightItem && (
          <WeightModal
            item={weightItem}
            grams={weightInput}
            calculatedPrice={calculatedWeightPrice}
            baseWeightGrams={portionWeightGrams(weightItem.portion)}
            onGramsChange={setWeightInput}
            onCancel={() => { setWeightItem(null); setWeightInput(""); }}
            onAdd={addWeight}
          />
        )}
        {paymentOpen && <PaymentModal subtotal={subtotal} discountAmount={discountAmount} discountLabel={discountLabel} total={total} payment={payment} cash={cash} card={card} mealCard={mealCard} internalReason={internalReason} printAfterClose={printAfterClose} saving={saving} onPaymentChange={setPayment} onCashChange={setCash} onCardChange={setCard} onMealCardChange={setMealCard} onInternalReasonChange={setInternalReason} onPrintAfterCloseChange={setPrintAfterClose} onCancel={() => setPaymentOpen(false)} onClose={() => void closeOrder()} />}
        {incomingPaymentTarget && (
          <div className="fixed inset-0 z-[130] grid place-items-center bg-black/45 p-4 no-print">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <h2 className="text-xl font-bold text-[#6e1f12]">Tahsilat yöntemi</h2>
              <p className="mt-2 text-sm opacity-70">
                {incomingPaymentTarget.receipt_number || `Sipariş #${incomingPaymentTarget.id}`} için nasıl tahsilat yapıldı?
              </p>
              <p className="mt-3 text-2xl font-bold text-[#6e1f12]">{money(Number(incomingPaymentTarget.total || 0))} ₺</p>
              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {([
                  ["cash", "Nakit"],
                  ["card", "Kapıda Kart"],
                  ["online", "Online / CepPOS"],
                  ["edenred", "Edenred"],
                  ["setcard", "Setcard"],
                  ["pluxee", "Pluxee"],
                ] as const).filter(([value]) => incomingPaymentTarget.source !== "trendyol" || value === "cash" || value === "card").map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => { setIncomingPayment(value); setDeliveryPaymentChosen(true); }}
                    className={`rounded-xl border px-2 py-3 text-sm font-bold ${deliveryPaymentChosen && incomingPayment === value ? "border-[#6e1f12] bg-[#6e1f12] text-white" : "bg-white"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-6 flex gap-3">
                <button type="button" onClick={() => setIncomingPaymentTarget(null)} className="flex-1 rounded-xl border px-4 py-3 font-bold">Vazgeç</button>
                <button
                  type="button"
                  disabled={saving || !deliveryPaymentChosen}
                  onClick={() => {
                    const target = incomingPaymentTarget;
                    setIncomingPaymentTarget(null);
                    void completeIncomingOrder(target, incomingPayment);
                  }}
                  className="flex-1 rounded-xl bg-green-700 px-4 py-3 font-bold text-white disabled:opacity-40"
                >
                  Teslim Et ve Kapat
                </button>
              </div>
            </div>
          </div>
        )}
        <Receipt receiptNumber={printedReceipt} orderLabel={printedOrderLabel} orderNote={printedOrderNote} paymentLabel={printedPayment} cart={printedCart} subtotal={printedSubtotal} discount={printedDiscount} discountLabel={printedDiscountLabel} total={printedTotal} />
      </main>

    </>

  );
}
