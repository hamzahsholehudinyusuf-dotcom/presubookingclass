/// <reference types="vite/client" />
import { createClient } from "@supabase/supabase-js";

console.error('URL DIBACA:', JSON.stringify(import.meta.env.VITE_SUPABASE_URL));
const direct = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// Di situs yang sudah di-hosting, permintaan data lewat alamat situs sendiri (/supabase)
// yang diteruskan Netlify, supaya tidak terhalang DNS jaringan pengguna.
const isLocal = typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname);
export const viaProxy = !isLocal;

export const isConfigured = Boolean(direct && key);
const url = viaProxy ? `${window.location.origin}/supabase` : direct;
export const supabase = createClient(url || "https://placeholder.supabase.co", key || "placeholder");
// Klien terpisah hanya untuk realtime (koneksi langsung ke Supabase). Jika jaringan memblokir,
// aplikasi tetap menyegarkan data otomatis tiap 8 detik.
export const realtimeClient = isConfigured && direct ? createClient(direct, key as string, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
