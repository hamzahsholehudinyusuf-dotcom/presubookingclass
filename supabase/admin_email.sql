-- Jalankan SEKALI di Supabase > SQL Editor. Aman dijalankan ulang. Tidak menghapus data booking.
-- 1. Admin hanya satu email ini (ganti jika perlu, dan samakan dengan ADMIN_EMAIL di src/App.tsx)
delete from public.admins;
insert into public.admins (email) values ('admin@gmail.com');

-- 2. Pendaftaran: hanya @student.president.ac.id atau email admin di atas
create or replace function public.enforce_campus_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null or not (
       lower(new.email) ~ '@student\.president\.ac\.id$'
       or exists (select 1 from public.admins a where lower(a.email) = lower(new.email))
     ) then
    raise exception 'Hanya email mahasiswa President University atau admin yang diizinkan';
  end if;
  return new;
end $$;
drop trigger if exists enforce_campus_email on auth.users;
create trigger enforce_campus_email before insert on auth.users for each row execute function public.enforce_campus_email();
