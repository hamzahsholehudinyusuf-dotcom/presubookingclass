-- VERSI 8 (revisi) - portal mahasiswa + admin, pencocokan metode C. Jalankan SEKALI di Supabase > SQL Editor.
-- PERHATIAN: tabel occupancy, bookings, dan rooms dihapus lalu dibuat ulang (data uji booking hilang).
-- class_schedule TIDAK disentuh (jadwal kuliah aman). Jalankan script jadwal kuliah SETELAH script ini.
create extension if not exists btree_gist;

-- ===== HAPUS TABEL LAMA (urutan penting: anak dulu, baru induk) =====
drop table if exists public.occupancy cascade;
drop table if exists public.bookings cascade;
drop function if exists public.confirm_booking(uuid);
drop function if exists public.list_bookings(date);
drop table if exists public.rooms cascade;

-- ===== RUANGAN =====
create table public.rooms (
  id text primary key, name text not null, building text not null, floor int,
  capacity int, kind text not null check (kind in ('class','lab'))
);
alter table public.rooms enable row level security;
create policy "lihat ruangan" on public.rooms for select to authenticated using (true);
insert into public.rooms (id, name, building, floor, capacity, kind) values
('A420','A420','A',4,40,'class'),
('A421','A421','A',4,40,'class'),
('A424','A424','A',4,40,'class'),
('A428','A428 (Lab Accounting)','A',4,40,'lab'),
('A429','A429 (MMTek Classroom)','A',4,40,'class'),
('LabA209','LabA209','A',2,40,'lab'),
('LabA210','LabA210','A',2,40,'lab'),
('LabA211','LabA211','A',2,40,'lab'),
('LabA215','LabA215','A',2,40,'lab'),
('LabA216','LabA216','A',2,40,'lab'),
('B101','B101','B',1,40,'class'),
('B102','B102','B',1,40,'class'),
('B103','B103','B',1,40,'class'),
('B104','B104','B',1,40,'class'),
('B105','B105','B',1,40,'class'),
('B108','B108','B',1,40,'class'),
('B109','B109 (VCD)','B',1,null,'class'),
('B110','B110 (VCD)','B',1,null,'class'),
('B201','B201','B',2,40,'class'),
('B202','B202','B',2,40,'class'),
('B203','B203','B',2,40,'class'),
('B204','B204','B',2,40,'class'),
('B205','B205','B',2,40,'class'),
('B206','B206','B',2,40,'class'),
('B207','B207','B',2,40,'class'),
('B208','B208','B',2,40,'class'),
('B209','B209','B',2,40,'class'),
('B210','B210','B',2,40,'class'),
('B211','B211','B',2,40,'class'),
('B301','B301','B',3,40,'class'),
('B302','B302','B',3,40,'class'),
('B303','B303','B',3,40,'class'),
('B304','B304','B',3,40,'class'),
('B305','B305','B',3,40,'class'),
('B306','B306','B',3,40,'class'),
('B307','B307','B',3,40,'class'),
('B308','B308','B',3,40,'class'),
('B309','B309','B',3,40,'class'),
('B310','B310','B',3,40,'class'),
('B311','B311','B',3,40,'class'),
('B401','B401','B',4,40,'class'),
('B402','B402','B',4,40,'class'),
('B403','B403','B',4,40,'class'),
('B404','B404','B',4,40,'class'),
('B405','B405','B',4,40,'class'),
('B406','B406','B',4,40,'class'),
('B407','B407','B',4,40,'class'),
('B408','B408','B',4,40,'class'),
('B409','B409','B',4,40,'class'),
('B410','B410','B',4,40,'class'),
('B411','B411','B',4,40,'class');

-- ===== JADWAL KULIAH (tidak dihapus kalau sudah ada) =====
create table if not exists public.class_schedule (
  id bigint generated always as identity primary key,
  room_id text not null, weekday int not null check (weekday between 1 and 7),
  start_min int not null, end_min int not null check (end_min > start_min), course text
);
alter table public.class_schedule enable row level security;
drop policy if exists "lihat jadwal kuliah" on public.class_schedule;
create policy "lihat jadwal kuliah" on public.class_schedule for select to authenticated using (true);

-- ===== ADMIN =====
-- tambahkan email admin lain dengan: insert into public.admins values ('nama@president.ac.id');
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;
delete from public.admins;
insert into public.admins (email) values ('admin@gmail.com');  -- ganti dengan email admin Anda, samakan dengan ADMIN_EMAIL di src/App.tsx
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- ===== BOOKINGS =====
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  user_email text,
  name text not null check (char_length(name) between 1 and 80),
  purpose_type text not null check (purpose_type in ('diskusi','rapat','seminar','kuliah','praktikum')),
  purpose text not null check (char_length(purpose) between 1 and 300),
  people int not null check (people between 1 and 300),
  booking_date date not null, start_hour int not null, end_hour int not null,
  pref_room text references public.rooms(id),
  room_id text references public.rooms(id),
  status text not null default 'queued' check (status in ('queued','pending_approval','approved','checked_in','rejected','expired','cancelled','unmatched')),
  note text, start_ts timestamptz not null, created_at timestamptz not null default now(), decided_at timestamptz,
  check (start_hour >= 7 and end_hour <= 21 and start_hour < end_hour),
  constraint no_overlap exclude using gist (room_id with =, booking_date with =, int4range(start_hour, end_hour) with &&)
    where (room_id is not null and status in ('pending_approval','approved','checked_in'))
);
alter table public.bookings enable row level security;
create policy "lihat booking sendiri atau admin" on public.bookings for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "buat permintaan sendiri" on public.bookings for insert to authenticated with check (user_id = auth.uid());

-- okupansi publik: hanya ruangan, tanggal, jam (tanpa data pribadi), dilihat semua pengguna dan realtime
create table public.occupancy (
  booking_id uuid primary key references public.bookings(id) on delete cascade,
  room_id text not null, booking_date date not null, start_hour int not null, end_hour int not null
);
alter table public.occupancy enable row level security;
create policy "lihat okupansi" on public.occupancy for select to authenticated using (true);

create or replace function public.sync_occupancy() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then delete from public.occupancy where booking_id = old.id; return old; end if;
  if new.room_id is not null and new.status in ('pending_approval','approved','checked_in') then
    insert into public.occupancy values (new.id, new.room_id, new.booking_date, new.start_hour, new.end_hour)
    on conflict (booking_id) do update set room_id = excluded.room_id, booking_date = excluded.booking_date, start_hour = excluded.start_hour, end_hour = excluded.end_hour;
  else delete from public.occupancy where booking_id = new.id; end if;
  return new;
end $$;
create trigger sync_occupancy after insert or update or delete on public.bookings for each row execute function public.sync_occupancy();

do $$ begin alter publication supabase_realtime add table public.bookings; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.occupancy; exception when duplicate_object then null; end $$;

create or replace function public.guard_booking() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.start_ts := (new.booking_date + make_interval(hours => new.start_hour)) at time zone 'Asia/Jakarta';
  if new.start_ts < now() + interval '30 minutes' then raise exception 'Ajukan minimal 30 menit sebelum jam mulai'; end if;
  new.user_email := lower(auth.jwt() ->> 'email');
  new.status := 'queued'; new.room_id := null; new.note := null; new.decided_at := null;
  return new;
end $$;
create trigger guard_booking before insert on public.bookings for each row execute function public.guard_booking();

-- Aturan waktu: wajib check-in 15 sampai 1 menit sebelum mulai; yang terlewat dibatalkan otomatis
create or replace function public.expire_bookings() returns void language sql security definer set search_path = '' as $$
  update public.bookings set status = 'expired',
    note = trim(coalesce(note, '') || case when status = 'approved' then ' Tidak check-in tepat waktu.' else ' Tidak disetujui sebelum waktu mulai.' end)
  where status in ('pending_approval','approved') and now() > start_ts - interval '1 minute';
  update public.bookings set status = 'unmatched', note = 'Tidak ada ruangan yang sesuai sampai mendekati waktu mulai.'
  where status = 'queued' and now() > start_ts - interval '15 minutes';
$$;

-- METODE C: semua permintaan ditampung (antrean), lalu sistem mencocokkan ruangan.
-- Urutan: peserta terbanyak dulu. Syarat: kapasitas >= peserta, jenis ruangan sesuai keperluan, tidak bentrok kuliah/booking.
-- Pilihan terbaik: ruangan pilihan jika pas (terisi 60-100%), lalu ruangan lain dengan kapasitas paling pas.
create or replace function public.run_matching() returns int language plpgsql security definer set search_path = '' as $$
declare r record; picked text; why text; n int := 0;
begin
  perform public.expire_bookings();
  if not pg_try_advisory_xact_lock(8675309) then return 0; end if;
  for r in select * from public.bookings where status = 'queued' and created_at <= now() - interval '1 minute' order by people desc, created_at loop
    select rm.id into picked from public.rooms rm
    where rm.capacity is not null and rm.capacity >= r.people
      and ((r.purpose_type = 'praktikum' and rm.kind = 'lab') or (r.purpose_type <> 'praktikum' and rm.kind = 'class'))
      and not exists (select 1 from public.class_schedule cs where cs.room_id = rm.id and cs.weekday = extract(isodow from r.booking_date)::int
                      and cs.start_min < r.end_hour * 60 and cs.end_min > r.start_hour * 60)
      and not exists (select 1 from public.bookings b where b.room_id = rm.id and b.booking_date = r.booking_date
                      and b.status in ('pending_approval','approved','checked_in') and int4range(b.start_hour, b.end_hour) && int4range(r.start_hour, r.end_hour))
    order by (rm.id = r.pref_room and r.people::numeric / rm.capacity >= 0.6) desc,
             (r.people::numeric / rm.capacity >= 0.6) desc,
             rm.capacity asc,
             (rm.building = (select p.building from public.rooms p where p.id = r.pref_room)) desc nulls last,
             abs(coalesce(rm.floor, 0) - coalesce((select p.floor from public.rooms p where p.id = r.pref_room), 0)),
             rm.id
    limit 1;
    if picked is null then
      update public.bookings set status = 'unmatched', note = 'Tidak ada ruangan yang sesuai (kapasitas, jenis ruangan, atau jadwal penuh).' where id = r.id;
    else
      why := case when picked = r.pref_room then 'Sesuai ruangan pilihan.'
                  when r.pref_room is null then 'Dipilihkan sistem berdasarkan kapasitas dan keperluan.'
                  else 'Dialihkan dari ' || r.pref_room || ' karena kapasitas/jenis tidak sesuai atau sudah terpakai.' end;
      update public.bookings set room_id = picked, status = 'pending_approval', note = why where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.check_in_booking(b uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.expire_bookings();
  update public.bookings set status = 'checked_in'
  where id = b and user_id = auth.uid() and status = 'approved'
    and now() >= start_ts - interval '15 minutes' and now() <= start_ts - interval '1 minute';
  if not found then raise exception 'Check-in hanya bisa 15 sampai 1 menit sebelum jam mulai'; end if;
end $$;

create or replace function public.admin_decide(b uuid, approve boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Hanya admin yang boleh memproses'; end if;
  perform public.expire_bookings();
  update public.bookings set status = case when approve then 'approved' else 'rejected' end, decided_at = now()
  where id = b and status = 'pending_approval';
  if not found then raise exception 'Permintaan sudah diproses atau kedaluwarsa'; end if;
end $$;

create or replace function public.cancel_booking(b uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set status = 'cancelled'
  where id = b and (user_id = auth.uid() or public.is_admin()) and status in ('queued','pending_approval','approved');
  if not found then raise exception 'Booking tidak bisa dibatalkan'; end if;
end $$;

revoke all on function public.is_admin(), public.expire_bookings(), public.run_matching(), public.check_in_booking(uuid), public.admin_decide(uuid, boolean), public.cancel_booking(uuid) from public, anon;
grant execute on function public.is_admin(), public.expire_bookings(), public.run_matching(), public.check_in_booking(uuid), public.admin_decide(uuid, boolean), public.cancel_booking(uuid) to authenticated;

-- ===== PEMBATASAN EMAIL =====
-- hanya @student.president.ac.id dan email admin yang boleh mendaftar
create or replace function public.enforce_campus_email() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null or not (lower(new.email) ~ '@student\.president\.ac\.id$' or exists (select 1 from public.admins a where lower(a.email) = lower(new.email))) then
    raise exception 'Hanya email mahasiswa President University atau admin yang diizinkan';
  end if;
  return new;
end $$;
drop trigger if exists enforce_campus_email on auth.users;
create trigger enforce_campus_email before insert on auth.users for each row execute function public.enforce_campus_email();
