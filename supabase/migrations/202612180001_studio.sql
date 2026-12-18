create table public.transcripts (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null,
  channel text not null,
  language text not null,
  duration integer not null check (duration >= 0),
  segments jsonb not null check (jsonb_typeof(segments) = 'array'),
  favorite boolean not null default false,
  updated_at timestamptz not null default now()
);
create index transcripts_owner_updated on public.transcripts(user_id,updated_at desc);
create table public.preferences (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  language text not null default 'auto',
  timestamps boolean not null default true,
  autosave boolean not null default true,
  format text not null default 'txt' check (format in ('txt','srt','vtt'))
);
alter table public.transcripts enable row level security;
alter table public.preferences enable row level security;
revoke all on public.transcripts, public.preferences from public, anon, authenticated;
grant select, insert, update, delete on public.transcripts, public.preferences to authenticated;
create policy own_transcripts on public.transcripts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_preferences on public.preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
