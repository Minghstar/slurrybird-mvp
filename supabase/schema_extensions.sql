-- SlurryBird Phase B/C/D extensions (run after schema.sql)

-- Orthomosaic assets tied to a project (bird's-eye map overlay)
create table if not exists public.orthomosaics (
    id uuid primary key default uuid_generate_v4(),
    project_id uuid not null references public.projects (id) on delete cascade,
    storage_path text not null,
    public_url text,
    mosaic_width int,
    mosaic_height int,
    bounds_json jsonb,
    annotated_url text,
    created_at timestamptz not null default now()
);

create index if not exists orthomosaics_project_idx on public.orthomosaics (project_id);

-- Detections in full mosaic pixel space (Phase B)
alter table public.detections
    add column if not exists mosaic_bbox_x int,
    add column if not exists mosaic_bbox_y int,
    add column if not exists mosaic_bbox_width int,
    add column if not exists mosaic_bbox_height int;
 
alter table public.projects
    add column if not exists location text,
    add column if not exists notes text,
    add column if not exists orthomosaic_id uuid references public.orthomosaics (id) on delete set null;

-- Photogrammetry stitch jobs (Phase C — ODM / Pix4D)
create table if not exists public.photogrammetry_jobs (
    id uuid primary key default uuid_generate_v4(),
    project_id uuid not null references public.projects (id) on delete cascade,
    status text not null default 'queued'
        check (status in ('queued', 'processing', 'completed', 'failed')),
    source_image_count int not null default 0,
    orthomosaic_url text,
    odm_task_id text,
    crs text,
    error_message text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists photogrammetry_jobs_project_idx on public.photogrammetry_jobs (project_id);

-- LiDAR assets (Phase D)
create table if not exists public.lidar_assets (
    id uuid primary key default uuid_generate_v4(),
    project_id uuid not null references public.projects (id) on delete cascade,
    filename text not null,
    storage_path text,
    point_count bigint,
    crs text,
    bounds_json jsonb,
    dsm_url text,
    created_at timestamptz not null default now()
);

create index if not exists lidar_assets_project_idx on public.lidar_assets (project_id);

alter table public.orthomosaics enable row level security;
alter table public.photogrammetry_jobs enable row level security;
alter table public.lidar_assets enable row level security;

create policy "orthomosaics_select_demo" on public.orthomosaics for select using (true);
create policy "orthomosaics_insert_demo" on public.orthomosaics for insert with check (true);
create policy "orthomosaics_update_demo" on public.orthomosaics for update using (true);

create policy "photogrammetry_jobs_select_demo" on public.photogrammetry_jobs for select using (true);
create policy "photogrammetry_jobs_insert_demo" on public.photogrammetry_jobs for insert with check (true);
create policy "photogrammetry_jobs_update_demo" on public.photogrammetry_jobs for update using (true);

create policy "lidar_assets_select_demo" on public.lidar_assets for select using (true);
create policy "lidar_assets_insert_demo" on public.lidar_assets for insert with check (true);
