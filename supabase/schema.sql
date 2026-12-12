-- ============================================================================
-- 日本書道表演互動學習與課堂討論平台 — Supabase Schema & RLS
-- 請將此檔案完整複製並貼到 Supabase Dashboard -> SQL Editor 執行
-- ============================================================================

-- 1. 資料表：討論貼文 (posts)
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  room_code text not null default 'shodo-101',
  title text not null check (char_length(trim(title)) between 1 and 120),
  content text not null check (char_length(trim(content)) between 1 and 5000),
  category text not null default '問題發問' check (category in ('問題發問', '作品分享', '企劃討論', '筆法道具')),
  author_name text not null check (char_length(trim(author_name)) between 1 and 40),
  author_class text not null default '' check (char_length(author_class) <= 30),
  client_id text not null check (char_length(trim(client_id)) >= 8),
  image_url text,
  is_pinned boolean not null default false,
  is_locked boolean not null default false,
  upvotes_count integer not null default 0,
  replies_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_posts_room_pinned_created
  on public.posts (room_code, is_pinned desc, created_at desc);

-- 2. 資料表：討論回覆 (replies)
create table if not exists public.replies (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 2000),
  author_name text not null check (char_length(trim(author_name)) between 1 and 40),
  author_class text not null default '' check (char_length(author_class) <= 30),
  client_id text not null check (char_length(trim(client_id)) >= 8),
  created_at timestamptz not null default now()
);

create index if not exists idx_replies_post_created
  on public.replies (post_id, created_at asc);

-- 3. 資料表：推文紀錄 (post_votes，防止重複按讚)
create table if not exists public.post_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  client_id text not null check (char_length(trim(client_id)) >= 8),
  created_at timestamptz not null default now(),
  primary key (post_id, client_id)
);

-- 4. 自動同步 replies_count 與 upvotes_count 的 Trigger
create or replace function public.sync_replies_count()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set replies_count = replies_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set replies_count = greatest(0, replies_count - 1) where id = old.post_id;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_sync_replies_count on public.replies;
create trigger trg_sync_replies_count
after insert or delete on public.replies
for each row execute function public.sync_replies_count();

create or replace function public.sync_upvotes_count()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set upvotes_count = upvotes_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set upvotes_count = greatest(0, upvotes_count - 1) where id = old.post_id;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_sync_upvotes_count on public.post_votes;
create trigger trg_sync_upvotes_count
after insert or delete on public.post_votes
for each row execute function public.sync_upvotes_count();

-- 5. 啟用 RLS 與 Data API 存取權限（免登入課堂討論版模式）
alter table public.posts enable row level security;
alter table public.replies enable row level security;
alter table public.post_votes enable row level security;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.posts to anon, authenticated;
grant select, insert, update, delete on public.replies to anon, authenticated;
grant select, insert, delete on public.post_votes to anon, authenticated;

-- posts RLS policies
drop policy if exists "posts_select_all" on public.posts;
create policy "posts_select_all" on public.posts
  for select to anon, authenticated using (true);

drop policy if exists "posts_insert_all" on public.posts;
create policy "posts_insert_all" on public.posts
  for insert to anon, authenticated with check (true);

drop policy if exists "posts_update_all" on public.posts;
create policy "posts_update_all" on public.posts
  for update to anon, authenticated using (true) with check (true);

drop policy if exists "posts_delete_all" on public.posts;
create policy "posts_delete_all" on public.posts
  for delete to anon, authenticated using (true);

-- replies RLS policies
drop policy if exists "replies_select_all" on public.replies;
create policy "replies_select_all" on public.replies
  for select to anon, authenticated using (true);

drop policy if exists "replies_insert_all" on public.replies;
create policy "replies_insert_all" on public.replies
  for insert to anon, authenticated with check (true);

drop policy if exists "replies_delete_all" on public.replies;
create policy "replies_delete_all" on public.replies
  for delete to anon, authenticated using (true);

-- post_votes RLS policies
drop policy if exists "votes_select_all" on public.post_votes;
create policy "votes_select_all" on public.post_votes
  for select to anon, authenticated using (true);

drop policy if exists "votes_insert_all" on public.post_votes;
create policy "votes_insert_all" on public.post_votes
  for insert to anon, authenticated with check (true);

drop policy if exists "votes_delete_all" on public.post_votes;
create policy "votes_delete_all" on public.post_votes
  for delete to anon, authenticated using (true);

-- 6. 啟用 Realtime 即時同步（若已加入會略過錯誤）
do $$
begin
  alter publication supabase_realtime add table public.posts;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.replies;
exception when duplicate_object then null;
end $$;

-- 7. 建立圖片上傳 Storage Bucket (discussion-images)
insert into storage.buckets (id, name, public)
values ('discussion-images', 'discussion-images', true)
on conflict (id) do nothing;

drop policy if exists "images_public_select" on storage.objects;
create policy "images_public_select" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'discussion-images');

drop policy if exists "images_public_insert" on storage.objects;
create policy "images_public_insert" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'discussion-images');

drop policy if exists "images_public_update" on storage.objects;
create policy "images_public_update" on storage.objects
  for update to anon, authenticated
  using (bucket_id = 'discussion-images')
  with check (bucket_id = 'discussion-images');
