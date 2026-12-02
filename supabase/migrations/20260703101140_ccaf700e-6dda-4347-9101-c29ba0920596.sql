
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS age_group text NOT NULL DEFAULT 'youth' CHECK (age_group IN ('youth','adult'));
