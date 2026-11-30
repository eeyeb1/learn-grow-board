CREATE OR REPLACE FUNCTION public.company_profile_visible(_company_id uuid, _uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.jobs j WHERE j.company_id = _company_id AND j.status = 'active')
    OR EXISTS (SELECT 1 FROM public.company_profiles c WHERE c.id = _company_id AND c.user_id = _uid)
    OR EXISTS (SELECT 1 FROM public.company_memberships m WHERE m.company_id = _company_id AND m.user_id = _uid)
    OR EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id::text = a.job_id WHERE j.company_id = _company_id AND a.user_id = _uid)
    OR (_uid IS NOT NULL AND public.has_role(_uid, 'admin'));
$$;
GRANT EXECUTE ON FUNCTION public.company_profile_visible(uuid, uuid) TO anon, authenticated;
DROP POLICY IF EXISTS "Company profiles are viewable by everyone" ON public.company_profiles;
CREATE POLICY "Company profiles visible when published or related" ON public.company_profiles
  FOR SELECT TO anon, authenticated USING (public.company_profile_visible(id, auth.uid()));
DROP POLICY IF EXISTS "Avatar images are publicly accessible" ON storage.objects;
CREATE POLICY "Users can view their own avatar files" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'avatars' AND (auth.uid())::text = (storage.foldername(name))[1]);