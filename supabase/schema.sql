-- SlurryBird.ai MVP schema (Supabase / Postgres)
-- Run in Supabase SQL editor or via migrate tooling.

create extension if not exists "uuid-ossp";

-- Projects inspected from uploaded imagery
create table if not exists public.projects (
    id uuid primary key default uuid_generate_v4(),
    name text not null,
    created_at timestamptz not null default now(),
    original_image_url text,
    annotated_image_url text,
    severity text check (severity in ('Low', 'Medium', 'High')),
    summary text
);

create index if not exists projects_created_at_idx on public.projects (created_at desc);

-- Individual defect findings for a project
create table if not exists public.detections (
    id uuid primary key default uuid_generate_v4(),
    project_id uuid not null references public.projects (id) on delete cascade,
    type text not null,
    confidence double precision not null check (confidence >= 0 and confidence <= 1),
    bbox_x int not null,
    bbox_y int not null,
    bbox_width int not null,
    bbox_height int not null
);

create index if not exists detections_project_idx on public.detections (project_id);

-- Row Level Security: MVP demo has no login; permissive anon policies.
-- Swap to authenticated policies before any production rollout.
alter table public.projects enable row level security;
alter table public.detections enable row level security;

create policy "projects_select_demo" on public.projects for select using (true);
create policy "projects_insert_demo" on public.projects for insert with check (true);

create policy "detections_select_demo" on public.detections for select using (true);
create policy "detections_insert_demo" on public.detections for insert with check (true);

-- Storage bucket for original + annotated images (public URLs for MVP reporting)
insert into storage.buckets (id, name, public)
values ('projects', 'projects', true)
on conflict (id) do nothing;

create policy "objects_select_projects"
    on storage.objects for select using (bucket_id = 'projects');

create policy "objects_insert_projects"
    on storage.objects for insert with check (bucket_id = 'projects');

create policy "objects_update_projects"
    on storage.objects for update using (bucket_id = 'projects');
