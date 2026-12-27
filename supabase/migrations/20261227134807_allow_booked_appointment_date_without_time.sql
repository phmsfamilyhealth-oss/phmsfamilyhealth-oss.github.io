-- PHMS v2.4: allow a booked appointment to be recorded with its confirmed date even when the hospital slip has no clock time.
-- Preserve strict time validation whenever visit_time_known=true; never synthesize appointment_at.
SET lock_timeout='5s';
SET statement_timeout='90s';
ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS aim_walk_in_date_only_allowed;
ALTER TABLE public.appointments ADD CONSTRAINT aim_appointment_date_only_allowed CHECK (
  visit_time_known = true
  OR (
    appointment_at IS NULL
    AND planned_visit_date IS NOT NULL
    AND (
      (visit_mode IN ('booked','walk_in') AND status IN ('planned','scheduled'))
      OR status = 'completed'
    )
  )
);
COMMENT ON CONSTRAINT aim_appointment_date_only_allowed ON public.appointments
  IS 'Allows date-only booked/walk-in planned appointments and completed historical visits without inventing a clock time.';
