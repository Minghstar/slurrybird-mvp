-- Segment MVP extensions (run after schema.sql + schema_extensions.sql)

alter table public.detections
    add column if not exists lat double precision,
    add column if not exists lng double precision;

alter table public.projects
    add column if not exists capture_source text default 'ortho_upload'
        check (capture_source in ('ortho_upload', 'legacy_jpg', 'odm', 'demo'));

-- Optional field close-ups attached to a segment (not used for tiling in MVP v1)
create table if not exists public.project_images (
    id uuid primary key default uuid_generate_v4(),
    project_id uuid not null references public.projects (id) on delete cascade,
    storage_path text not null,
    public_url text,
    original_filename text,
    created_at timestamptz not null default now()
);

create index if not exists project_images_project_idx on public.project_images (project_id);

-- Tight map footprint excluding black GeoTIFF padding (see ortho content-bounds pass)
alter table public.orthomosaics
    add column if not exists content_bounds_json jsonb,
    add column if not exists content_crop_json jsonb;

alter table public.project_images enable row level security;

drop policy if exists "project_images_select_demo" on public.project_images;
drop policy if exists "project_images_insert_demo" on public.project_images;
create policy "project_images_select_demo" on public.project_images for select using (true);
create policy "project_images_insert_demo" on public.project_images for insert with check (true);
