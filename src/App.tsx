import { FormEvent, Fragment, ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { isConfigured, realtimeClient, supabase } from "./supabase";
import { rooms } from "./rooms";

type Role = "student" | "admin";
type Status = "queued" | "pending_approval" | "approved" | "checked_in" | "rejected" | "expired" | "cancelled" | "unmatched";
type Booking = { id: string; user_id: string; name: string; user_email: string | null; purpose_type: string; purpose: string; people: number; booking_date: string; start_hour: number; end_hour: number; pref_room: string | null; room_id: string | null; status: Status; note: string | null; start_ts: string };
type Occ = { room_id: string; booking_date: string; start_hour: number; end_hour: number };
type ClassRow = { room_id: string; weekday: number; start_min: number; end_min: number; course: string | null };
type NavItem = { key: string; label: string; icon: string };

const Icon = ({ name, size = 20 }: { name: string; size?: number }) => {
  const paths: Record<string, ReactNode> = {
    home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v10h14V10M9 20v-6h6v6" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    back: <path d="m15 18-6-6 6-6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
    building: <><path d="M4 21V4h11v17M15 9h5v12M8 8h3M8 12h3M8 16h3M2 21h20" /></>,
    people: <><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2" /><path d="M3 20a6 6 0 0 1 12 0M14 15a5 5 0 0 1 7 5" /></>,
    wifi: <><path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0" /><circle cx="12" cy="19" r="1" fill="currentColor" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M14 3h6a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-6" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.3 2.3 0 1 1 3.3 2.1c-.8.4-1.1.9-1.1 1.9M12 17h.01" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></>,
    filter: <><path d="M4 7h16M7 12h10M10 17h4" /></>,
    empty: <><path d="M5 8h14l1 13H4L5 8Z" /><path d="M9 10V6a3 3 0 0 1 6 0v4" /></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
};

const timeSlots = Array.from({ length: 14 }, (_, index) => {
  const hour = index + 7;
  return `${String(hour).padStart(2, "0")}:00`;
});

const toLocalISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = toLocalISO(new Date());
const hourEnd = (slot: string) => `${String(Number(slot.slice(0, 2)) + 1).padStart(2, "0")}:00`;
// Email admin (harus sama persis dengan yang ada di tabel admins di Supabase, huruf kecil semua).
const ADMIN_EMAIL = "adminpu@gmail.com";
// Ganti dengan nomor resmi layanan peminjaman ruangan kampus.
const CONTACT = { label: "Layanan Peminjaman Ruangan", phone: "(021) 8910 9762", hours: "Hubungi kami untuk perubahan, pembatalan, atau bantuan booking" };
const greeting = () => { const h = new Date().getHours(); return h < 11 ? "Selamat pagi," : h < 15 ? "Selamat siang," : h < 18 ? "Selamat sore," : "Selamat malam,"; };
const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
let classRows: ClassRow[] = [];
const isoDow = (date: string) => { const d = new Date(`${date}T00:00:00`).getDay(); return d === 0 ? 7 : d; };
const classAt = (roomId: string, date: string, slot: string) => { const h = Number(slot.slice(0, 2)) * 60; const dow = isoDow(date); return classRows.find((c) => c.room_id === roomId && c.weekday === dow && c.start_min < h + 60 && c.end_min > h); };
const occAt = (roomId: string, date: string, slot: string, occ: Occ[]) => { const h = Number(slot.slice(0, 2)); return occ.find((o) => o.room_id === roomId && o.booking_date === date && o.start_hour <= h && h < o.end_hour); };
const busySlots = (roomId: string, date: string, occ: Occ[]) => new Set(timeSlots.filter((t) => classAt(roomId, date, t) || occAt(roomId, date, t, occ)));
const roomName = (id: string | null) => (id ? rooms.find((r) => r.id === id)?.name ?? id : "Belum ada ruangan");
const purposeTypes: [string, string][] = [["diskusi", "Diskusi kelompok / belajar bersama"], ["rapat", "Rapat organisasi / panitia"], ["seminar", "Seminar / workshop"], ["kuliah", "Kuliah pengganti / tutorial"], ["praktikum", "Praktikum (butuh laboratorium)"]];
const statusLabel: Record<Status, string> = { queued: "Dalam antrean pencocokan", pending_approval: "Menunggu persetujuan admin", approved: "Disetujui - lakukan check-in", checked_in: "Sudah check-in", rejected: "Ditolak admin", expired: "Dibatalkan otomatis", cancelled: "Dibatalkan", unmatched: "Belum ada ruangan yang sesuai" };
const ACTIVE: Status[] = ["queued", "pending_approval", "approved", "checked_in"];
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
const useNow = () => { const [now, setNow] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []); return now; };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

function BottomNav({ items, active, navigate, onLogout }: { items: NavItem[]; active: string; navigate: (key: string) => void; onLogout: () => void }) {
  return (
    <nav className="bottom-nav" aria-label="Navigasi utama">
      {items.map((item) => (
        <button key={item.key} className={active === item.key ? "nav-item active" : "nav-item"} onClick={() => navigate(item.key)}><Icon name={item.icon} size={21} /><span>{item.label}</span></button>
      ))}
      <button className="nav-item nav-logout" onClick={onLogout}><Icon name="back" size={21} /><span>Keluar</span></button>
    </nav>
  );
}

function LogoMark({ large }: { large?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={`brand-mark ${large ? "large" : ""}`}><span>PU</span></div>;
  return <img className={`brand-logo ${large ? "large" : ""}`} src="/logo-pu.png" alt="Logo President University" onError={() => setFailed(true)} />;
}

function ContactCard() {
  return (
    <a className="contact-card" href={`tel:${CONTACT.phone.replace(/[^+\d]/g, "")}`}>
      <div className="contact-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg></div>
      <div><span>{CONTACT.label}</span><strong>{CONTACT.phone}</strong><small>{CONTACT.hours}</small></div>
    </a>
  );
}

function UniversityLogo({ light = false, large = false }: { light?: boolean; large?: boolean }) {
  return (
    <div className={`brand ${light ? "brand-light" : ""} ${large ? "brand-large" : ""}`}>
      <LogoMark large={large} />
      <div className="brand-copy">
        <strong>President University</strong>
        <span>{large ? "Room Booking System" : "Room Booking"}</span>
      </div>
    </div>
  );
}

function AppHeader({ title, subtitle, back, onProfile, studentName }: { title?: string; subtitle?: string; back?: () => void; onProfile?: () => void; studentName?: string }) {
  if (title) {
    return (
      <header className="page-header">
        <button className="icon-button" onClick={back} aria-label="Kembali"><Icon name="back" /></button>
        <div className="page-title"><strong>{title}</strong>{subtitle && <span>{subtitle}</span>}</div>
        <div className="header-brand" aria-label="President University"><LogoMark /><span>President<br />University</span></div>
      </header>
    );
  }
  return (
    <header className="home-header">
      <div className="home-identity">
        <UniversityLogo light />
        {studentName && <span>Halo, <strong>{studentName}</strong></span>}
      </div>
      {onProfile
        ? <button className="header-avatar" onClick={onProfile} aria-label="Buka profil"><Icon name="user" size={18} /></button>
        : <div className="header-avatar" aria-hidden="true"><Icon name="user" size={18} /></div>}
    </header>
  );
}

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("student");
  const [screen, setScreen] = useState("home");
  const [occ, setOcc] = useState<Occ[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [toast, setToast] = useState("");
  const name = email.split("@")[0] || "Pengguna";

  const refresh = useCallback(async () => {
    await supabase.rpc("run_matching");
    const [o, b] = await Promise.all([
      supabase.from("occupancy").select("room_id,booking_date,start_hour,end_hour").gte("booking_date", today),
      supabase.from("bookings").select("*").gte("booking_date", today).order("start_ts"),
    ]);
    if (o.data) setOcc(o.data as Occ[]);
    if (b.data) setBookings(b.data as Booking[]);
  }, []);

  useEffect(() => {
    if (!isConfigured) { setReady(true); return; }
    const apply = (user: { id: string; email?: string } | null | undefined) => { setUserId(user?.id ?? ""); setEmail(user?.email ?? ""); setLoggedIn(Boolean(user)); if (!user) { setBookings([]); setRole("student"); } };
    const guard = setTimeout(() => setReady(true), 4000);
    supabase.auth.getSession().then(({ data }) => { apply(data.session?.user); setReady(true); }).catch(() => setReady(true)).finally(() => clearTimeout(guard));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => apply(session?.user));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!loggedIn || !userId) return;
    supabase.rpc("is_admin").then(({ data }) => { const admin = data === true; setRole(admin ? "admin" : "student"); setScreen(admin ? "approval" : "home"); });
    supabase.from("class_schedule").select("room_id,weekday,start_min,end_min,course").then(({ data }) => { if (data) { classRows = data as ClassRow[]; setOcc((list) => [...list]); } });
    refresh();
    const timer = setInterval(refresh, 8000);
    let cleanup = () => {};
    supabase.auth.getSession().then(({ data }) => {
      const token = data.session?.access_token;
      if (!realtimeClient || !token) return;
      realtimeClient.realtime.setAuth(token);
      const channel = realtimeClient.channel("live").on("postgres_changes", { event: "*", schema: "public", table: "occupancy" }, refresh).on("postgres_changes", { event: "*", schema: "public", table: "bookings" }, refresh).subscribe();
      cleanup = () => { realtimeClient?.removeChannel(channel); };
    });
    return () => { clearInterval(timer); cleanup(); };
  }, [loggedIn, userId, refresh]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 6000); return () => clearTimeout(t); }, [toast]);

  const act = async (run: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => { const { error } = await run(); await refresh(); setToast(error ? error.message : ok); };
  const submitRequest = async (r: { name: string; purpose_type: string; purpose: string; people: number; booking_date: string; start_hour: number; end_hour: number; pref_room: string | null }) => {
    const { error } = await supabase.from("bookings").insert(r);
    if (error) return error.message;
    await refresh();
    setScreen("bookings");
    setToast("Permintaan masuk antrean. Sistem akan mencarikan ruangan yang sesuai.");
    return null;
  };
  const authenticate = async (mode: "login" | "signup", mail: string, password: string): Promise<string | null> => {
    const { data, error } = mode === "signup" ? await supabase.auth.signUp({ email: mail, password }) : await supabase.auth.signInWithPassword({ email: mail, password });
    if (error) {
      const msg = error.message;
      if (msg.includes("Invalid login")) return "Email atau password salah.";
      if (msg.includes("already")) return "Email sudah terdaftar. Silakan masuk.";
      if (msg.includes("Email not confirmed")) return "Email belum dikonfirmasi. Konfirmasi dulu (cek email, atau minta admin proyek menekan Confirm user di Supabase).";
      if (msg.includes("Database error")) return "Pendaftaran ditolak database. Gunakan email @student.president.ac.id, atau pastikan email admin sudah ada di tabel admins. (" + msg + ")";
      return msg;
    }
    if (mode === "signup" && !data.session) return "Akun dibuat. Cek email untuk konfirmasi, lalu masuk.";
    return null;
  };
  const logout = () => { supabase.auth.signOut(); setScreen("home"); };

  if (!isConfigured) return <main className="login-screen"><section className="login-panel"><h1>Konfigurasi belum lengkap</h1><p>Isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY (lihat SETUP.md).</p></section></main>;
  if (!ready) return null;
  if (!loggedIn) return <LoginScreen onAuth={authenticate} />;

  const nav: NavItem[] = role === "admin"
    ? [{ key: "approval", label: "Persetujuan", icon: "calendar" }, { key: "schedule", label: "Jadwal Ruangan", icon: "clock" }, { key: "profile", label: "Profil", icon: "user" }]
    : [{ key: "home", label: "Dashboard", icon: "home" }, { key: "request", label: "Ajukan Peminjaman", icon: "building" }, { key: "schedule", label: "Jadwal Ruangan", icon: "clock" }, { key: "bookings", label: "Booking Saya", icon: "calendar" }, { key: "profile", label: "Profil", icon: "user" }];
  return (
    <main className="app-shell">
      <div className="screen-transition" key={screen}>
        {role === "student" && screen === "home" && <StudentDashboard name={name} occ={occ} bookings={bookings} onRequest={() => setScreen("request")} onBookings={() => setScreen("bookings")} />}
        {role === "student" && screen === "request" && <RequestScreen defaultName={name} onSubmit={submitRequest} />}
        {role === "student" && screen === "bookings" && <MyBookingsScreen bookings={bookings} onCheckIn={(b) => act(() => supabase.rpc("check_in_booking", { b: b.id }), "Check-in berhasil. Selamat menggunakan ruangan.")} onCancel={(b) => act(() => supabase.rpc("cancel_booking", { b: b.id }), "Booking dibatalkan.")} />}
        {role === "admin" && screen === "approval" && <AdminScreen bookings={bookings} onDecide={(b, approve) => act(() => supabase.rpc("admin_decide", { b: b.id, approve }), approve ? "Booking disetujui." : "Booking ditolak.")} onRun={() => act(() => supabase.rpc("run_matching"), "Pencocokan dijalankan.")} onCancel={(b) => act(() => supabase.rpc("cancel_booking", { b: b.id }), "Booking dibatalkan.")} />}
        {screen === "schedule" && <ScheduleScreen occ={occ} />}
        {screen === "profile" && <ProfileScreen studentEmail={email} studentName={name} onLogout={logout} />}
      </div>
      <BottomNav items={nav} active={screen} navigate={setScreen} onLogout={logout} />
      {toast && <div className="toast-fixed" role="status">{toast}</div>}
    </main>
  );
}

function LoginScreen({ onAuth }: { onAuth: (mode: "login" | "signup", email: string, password: string) => Promise<string | null> }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    const isStudent = /@student\.president\.ac\.id$/.test(normalizedEmail);
    const isAdmin = normalizedEmail === ADMIN_EMAIL.trim().toLowerCase();
    if (!isStudent && !isAdmin) { setError("Gunakan email mahasiswa (@student.president.ac.id)."); return; }
    if (password.length < 8) { setError("Password minimal 8 karakter."); return; }
    setBusy(true);
    const failure = await onAuth(mode, normalizedEmail, password);
    setBusy(false);
    setError(failure ?? "");
  };
  return (
    <main className="login-screen">
      <div className="login-brand"><UniversityLogo light large /><p>Inspiring a Better Future</p></div>
      <section className="login-panel">
        <span className="eyebrow">Student Access</span>
        <h1>Welcome to<br />President University<br />Room Booking System</h1>
        <p>Masuk untuk melihat ketersediaan dan memesan ruangan kampus secara real-time.</p>
        <form className="login-form" onSubmit={submit}>
          <label>Email Kampus
            <input type="email" autoComplete="email" value={email} onChange={(event) => { setEmail(event.target.value); setError(""); }} placeholder="nama@student.president.ac.id" />
          </label>
          <label>Password
            <input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Minimal 8 karakter" />
          </label>
          {error && <div className="form-error"><Icon name="info" size={17} />{error}</div>}
          <button className="button button-primary button-large" type="submit" disabled={!email.trim() || !password || busy}>{busy ? "Memproses..." : mode === "login" ? "Masuk" : "Buat Akun"} <Icon name="chevron" /></button>
          <button className="link-button" type="button" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }}>{mode === "login" ? "Belum punya akun? Daftar" : "Sudah punya akun? Masuk"}</button>
        </form>
        <small>Login menggunakan akun mahasiswa President University</small>
      </section>
    </main>
  );
}

function StudentDashboard({ name, occ, bookings, onRequest, onBookings }: { name: string; occ: Occ[]; bookings: Booking[]; onRequest: () => void; onBookings: () => void }) {
  const stats = useMemo(() => {
    const busy = rooms.map((r) => busySlots(r.id, today, occ).size);
    const free = busy.filter((n) => n < timeSlots.length).length;
    return { free, usage: Math.round((busy.reduce((a, b) => a + b, 0) / (rooms.length * timeSlots.length)) * 100) };
  }, [occ]);
  const pct = Math.round((stats.free / rooms.length) * 100);
  const mineActive = bookings.filter((b) => ACTIVE.includes(b.status));
  return (
    <>
      <AppHeader studentName={name} />
      <section className="home-intro">
        <time>{new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</time>
        <h1>{greeting().replace(",", "")}, {name}!</h1>
        <span>Ajukan peminjaman ruangan, sistem yang mencarikan ruangan paling sesuai.</span>
        <button className="button button-primary" style={{ marginTop: 14, maxWidth: 260 }} onClick={onRequest}>Ajukan Peminjaman</button>
      </section>
      <section className="stats" aria-label="Ringkasan">
        <div className="stat-card"><i className="stat-ico blue"><Icon name="building" size={22} /></i><div><span>Total Ruangan</span><strong>{rooms.length}</strong></div></div>
        <div className="stat-card"><i className="stat-ico green"><Icon name="home" size={22} /></i><div><span>Tersedia Hari Ini</span><strong>{stats.free}</strong></div></div>
        <div className="stat-card"><i className="stat-ico orange"><Icon name="clock" size={22} /></i><div><span>Penggunaan</span><strong>{stats.usage}%</strong></div></div>
        <div className="stat-card"><i className="stat-ico purple"><Icon name="calendar" size={22} /></i><div><span>Booking Aktif Saya</span><strong>{mineActive.length}</strong></div></div>
      </section>
      <section className="dash-grid">
        <div className="dash-card"><h3>Ketersediaan Ruangan Hari Ini</h3>
          <div className="donut-wrap"><div className="donut" style={{ ["--p" as string]: `${pct}%` }}><strong>{pct}%</strong><span>Tersedia</span></div>
            <ul className="donut-legend"><li><i className="available-dot" />Tersedia<b>{stats.free}</b></li><li><i className="busy-dot" />Penuh<b>{rooms.length - stats.free}</b></li></ul></div></div>
        <div className="dash-card"><div className="dash-head"><h3>Booking Saya</h3><button onClick={onBookings}>Lihat semua</button></div>
          {mineActive.length ? mineActive.slice(0, 4).map((b) => <div className="up-row" key={b.id}><span>{hh(b.start_hour)}-{hh(b.end_hour)}</span><div><strong>{roomName(b.room_id)}</strong><small>{fmtDate(b.booking_date)}</small></div><em className="pill">{statusLabel[b.status].split(" - ")[0]}</em></div>) : <p className="empty">Belum ada booking aktif.</p>}</div>
      </section>
      <section className="content-section"><ContactCard /></section>
    </>
  );
}

function RequestScreen({ defaultName, onSubmit }: { defaultName: string; onSubmit: (r: { name: string; purpose_type: string; purpose: string; people: number; booking_date: string; start_hour: number; end_hour: number; pref_room: string | null }) => Promise<string | null> }) {
  const [name, setName] = useState(defaultName);
  const [date, setDate] = useState(today);
  const [start, setStart] = useState("09:00");
  const [hours, setHours] = useState(2);
  const [people, setPeople] = useState(10);
  const [type, setType] = useState("diskusi");
  const [purpose, setPurpose] = useState("");
  const [pref, setPref] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sh = Number(start.slice(0, 2));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sh + hours > 21) { setError("Jam selesai maksimal 21:00."); return; }
    if (!name.trim() || !purpose.trim()) { setError("Lengkapi nama dan keperluan."); return; }
    if (people < 1) { setError("Jumlah peserta minimal 1 orang."); return; }
    if (new Date(`${date}T${start}:00`).getTime() < Date.now() + 30 * 60000) { setError("Ajukan minimal 30 menit sebelum jam mulai."); return; }
    setBusy(true);
    const failure = await onSubmit({ name, purpose_type: type, purpose, people, booking_date: date, start_hour: sh, end_hour: sh + hours, pref_room: pref || null });
    setBusy(false);
    setError(failure ?? "");
  };
  return (
    <>
      <AppHeader title="Ajukan Peminjaman" subtitle="Sistem mencarikan ruangan yang sesuai" />
      <form className="booking-form" onSubmit={submit}>
        <div className="form-section"><div className="form-section-title"><span>01</span><div><strong>Kebutuhan Anda</strong><p>Jumlah orang dan keperluan menentukan ruangan yang dipilih</p></div></div>
          <label>Nama pemohon<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>Jumlah peserta<input type="number" min={1} max={300} value={people} onChange={(e) => setPeople(Number(e.target.value))} /></label>
          <label>Jenis keperluan<select value={type} onChange={(e) => setType(e.target.value)}>{purposeTypes.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Keterangan keperluan<textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={3} placeholder="Contoh: Diskusi tugas akhir mata kuliah..." /></label>
        </div>
        <div className="form-section"><div className="form-section-title"><span>02</span><div><strong>Waktu</strong><p>Slot per jam, 07:00 sampai 21:00</p></div></div>
          <label>Tanggal<input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label>Jam mulai<select value={start} onChange={(e) => setStart(e.target.value)}>{timeSlots.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          <label>Durasi<select value={hours} onChange={(e) => setHours(Number(e.target.value))}>{[1, 2, 3, 4].map((h) => <option key={h} value={h}>{h} jam (selesai {hh(sh + h)})</option>)}</select></label>
        </div>
        <div className="form-section"><div className="form-section-title"><span>03</span><div><strong>Ruangan pilihan (opsional)</strong><p>Jika tidak sesuai atau terpakai, sistem mencarikan ruangan lain</p></div></div>
          <label>Ruangan<select value={pref} onChange={(e) => setPref(e.target.value)}><option value="">Biarkan sistem memilih</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name} - {r.capacity ? `${r.capacity} kursi` : "kapasitas belum terdata"}</option>)}</select></label>
        </div>
        <p className="slot-help"><Icon name="info" size={16} /> Permintaan ditampung dulu, lalu sistem mencocokkan jumlah peserta dengan kapasitas (ideal terisi 60-100%) dan jenis keperluan. Setelah itu admin menyetujui, dan Anda wajib check-in 15 sampai 1 menit sebelum mulai.</p>
        {error && <div className="form-error"><Icon name="info" size={17} />{error}</div>}
        <button className="button button-primary button-large" type="submit" disabled={busy}>{busy ? "Mengirim..." : "Kirim Permintaan"}</button>
      </form>
    </>
  );
}

function MyBookingsScreen({ bookings, onCheckIn, onCancel }: { bookings: Booking[]; onCheckIn: (b: Booking) => void; onCancel: (b: Booking) => void }) {
  const now = useNow();
  const [tab, setTab] = useState<"active" | "history">("active");
  const list = bookings.filter((b) => ACTIVE.includes(b.status) === (tab === "active"));
  return (
    <>
      <AppHeader title="Booking Saya" subtitle="Pantau status permintaan Anda" />
      <section className="standard-page">
        <div className="tabs"><button className={tab === "active" ? "on" : ""} onClick={() => setTab("active")}>Aktif</button><button className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>Riwayat</button></div>
        {list.length === 0 && <p className="empty">Belum ada data.</p>}
        {list.map((b) => {
          const start = Date.parse(b.start_ts);
          const open = now >= start - 15 * 60000 && now <= start - 60000;
          return (
            <article className="booking-card" key={b.id}>
              <img className="room-thumb" src="/room.jpg" alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />
              <div><strong>{roomName(b.room_id)}</strong><small>{fmtDate(b.booking_date)} · {hh(b.start_hour)}-{hh(b.end_hour)} · {b.people} orang</small></div>
              <em className={`pill ${b.status}`}>{statusLabel[b.status]}</em>
              {b.note && <small className="note">{b.note}</small>}
              {b.status === "approved" && (open
                ? <div className="action-box warn"><span>Check-in ditutup dalam {mmss(start - 60000 - now)}</span><button className="button button-primary" onClick={() => onCheckIn(b)}>Check-in</button></div>
                : <div className="action-box"><span>Check-in dibuka pukul {new Date(start - 15 * 60000).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}, ditutup 1 menit sebelum mulai.</span></div>)}
              {["queued", "pending_approval", "approved"].includes(b.status) && <button className="link-button" onClick={() => onCancel(b)}>Batalkan</button>}
            </article>
          );
        })}
      </section>
    </>
  );
}

function ScheduleScreen({ occ }: { occ: Occ[] }) {
  const [roomId, setRoomId] = useState(rooms[0].id);
  const [offset, setOffset] = useState(0);
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + offset * 7);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return d; });
  return (
    <>
      <AppHeader title="Jadwal Ruangan" subtitle="Kuliah dan peminjaman, langsung dari data terbaru" />
      <section className="schedule">
        <div className="schedule-bar">
          <select aria-label="Pilih ruangan" value={roomId} onChange={(e) => setRoomId(e.target.value)}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <div><button onClick={() => setOffset(offset - 1)} aria-label="Minggu sebelumnya">‹</button><button onClick={() => setOffset(0)}>Minggu ini</button><button onClick={() => setOffset(offset + 1)} aria-label="Minggu berikutnya">›</button></div>
        </div>
        <div className="schedule-scroll"><div className="week-grid">
          <div className="wk-head" />
          {days.map((d) => <div className="wk-head" key={d.toISOString()}>{d.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" })}</div>)}
          {timeSlots.map((slot, idx) => (
            <Fragment key={slot}><div className="wk-time">{slot}</div>
              {days.map((d) => {
                const ds = toLocalISO(d);
                const cls = classAt(roomId, ds, slot);
                const o = occAt(roomId, ds, slot, occ);
                const prev = timeSlots[idx - 1];
                const label = cls ? (prev && classAt(roomId, ds, prev)?.course === cls.course ? "" : cls.course) : o ? (o.start_hour === Number(slot.slice(0, 2)) ? "Dipinjam" : "") : "";
                return <div key={ds} className={`wk-cell ${cls ? "is-class" : o ? "is-book" : ""}`}>{label}</div>;
              })}
            </Fragment>
          ))}
        </div></div>
        <p className="legend-row"><i className="class-dot" />Kuliah<i className="book-dot" />Dipinjam (oleh pengguna lain atau Anda)</p>
      </section>
    </>
  );
}

function AdminScreen({ bookings, onDecide, onRun, onCancel }: { bookings: Booking[]; onDecide: (b: Booking, approve: boolean) => void; onRun: () => void; onCancel: (b: Booking) => void }) {
  const [tab, setTab] = useState<"pending" | "approved" | "other">("pending");
  const count = (s: Status[]) => bookings.filter((b) => s.includes(b.status)).length;
  const groups = { pending: ["pending_approval"], approved: ["approved", "checked_in"], other: ["queued", "rejected", "expired", "cancelled", "unmatched"] } as Record<string, Status[]>;
  const list = bookings.filter((b) => groups[tab].includes(b.status));
  return (
    <>
      <AppHeader title="Persetujuan Booking" subtitle="Tinjau permintaan yang sudah dicocokkan sistem" />
      <section className="stats">
        <div className="stat-card"><i className="stat-ico orange"><Icon name="clock" size={22} /></i><div><span>Menunggu Persetujuan</span><strong>{count(["pending_approval"])}</strong></div></div>
        <div className="stat-card"><i className="stat-ico blue"><Icon name="search" size={22} /></i><div><span>Dalam Antrean</span><strong>{count(["queued"])}</strong></div></div>
        <div className="stat-card"><i className="stat-ico green"><Icon name="calendar" size={22} /></i><div><span>Disetujui</span><strong>{count(["approved", "checked_in"])}</strong></div></div>
        <div className="stat-card"><i className="stat-ico purple"><Icon name="info" size={22} /></i><div><span>Tanpa Ruangan</span><strong>{count(["unmatched"])}</strong></div></div>
      </section>
      <section className="standard-page">
        <div className="tabs"><button className={tab === "pending" ? "on" : ""} onClick={() => setTab("pending")}>Menunggu</button><button className={tab === "approved" ? "on" : ""} onClick={() => setTab("approved")}>Disetujui</button><button className={tab === "other" ? "on" : ""} onClick={() => setTab("other")}>Lainnya</button><button className="link-button" onClick={onRun}>Jalankan pencocokan sekarang</button></div>
        {list.length === 0 && <p className="empty">Tidak ada data.</p>}
        {list.map((b) => {
          const cap = rooms.find((r) => r.id === b.room_id)?.capacity ?? 0;
          return (
            <article className="booking-card" key={b.id}>
              <div><strong>{b.name}</strong><small>{b.user_email}</small></div>
              <div><strong>{roomName(b.room_id)}</strong><small>{fmtDate(b.booking_date)} · {hh(b.start_hour)}-{hh(b.end_hour)}</small></div>
              <div><strong>{b.people} orang{cap ? ` (${Math.round((b.people / cap) * 100)}% kapasitas)` : ""}</strong><small>{purposeTypes.find((p) => p[0] === b.purpose_type)?.[1]}: {b.purpose}</small></div>
              {b.note && <small className="note">{b.note}</small>}
              <em className={`pill ${b.status}`}>{statusLabel[b.status]}</em>
              {b.status === "pending_approval" && <div className="action-box"><button className="button button-primary" onClick={() => onDecide(b, true)}>Setujui</button><button className="button button-secondary" onClick={() => onDecide(b, false)}>Tolak</button></div>}
              {["approved", "pending_approval"].includes(b.status) && <button className="link-button" onClick={() => onCancel(b)}>Batalkan booking</button>}
            </article>
          );
        })}
      </section>
    </>
  );
}

function ProfileScreen({ onLogout, studentEmail, studentName }: { onLogout: () => void; studentEmail: string; studentName: string }) {
  const [panel, setPanel] = useState<"account" | "help" | "about" | null>(null);
  return (
    <>
      <AppHeader />
      <section className="standard-page"><div className="page-intro"><span>Akun</span><h1>Profil</h1></div>
        <div className="profile-card"><div className="profile-avatar">{studentName.slice(0, 2).toUpperCase()}</div><div><strong>{studentName}</strong><span>President University Student</span><small>{studentEmail}</small></div></div>
        <div className="menu-list">
          <button onClick={() => setPanel(panel === "account" ? null : "account")}><span><Icon name="user" />Informasi akun</span><Icon name="chevron" /></button>
          <button onClick={() => setPanel(panel === "help" ? null : "help")}><span><Icon name="help" />Bantuan & FAQ</span><Icon name="chevron" /></button>
          <button onClick={() => setPanel(panel === "about" ? null : "about")}><span><Icon name="info" />Tentang aplikasi</span><Icon name="chevron" /></button>
          <button className="logout" onClick={onLogout}><span><Icon name="logout" />Keluar</span><Icon name="chevron" /></button>
        </div>
        {panel && <div className="profile-panel">
          <strong>{panel === "account" ? "Informasi akun" : panel === "help" ? "Bantuan & FAQ" : "Tentang aplikasi"}</strong>
          <p>{panel === "account" ? "Akun terverifikasi sebagai mahasiswa aktif President University." : panel === "help" ? "Butuh bantuan? Hubungi Student Affairs melalui helpdesk kampus." : "Aplikasi booking ruangan real-time resmi untuk komunitas President University."}</p>
        </div>}
        <p className="version">President University Room Booking · v1.0</p>
      </section>
    </>
  );
}