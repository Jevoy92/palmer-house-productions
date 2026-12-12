REVOKE ALL ON public.studio_pal_action_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.studio_pal_action_receipts TO authenticated;
GRANT ALL ON public.studio_pal_action_receipts TO service_role;