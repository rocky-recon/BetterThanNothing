// Both values are meant to be public: they ship in every visitor's browser. What protects the
// data is the row-level security in supabase/migrations. A secret key must never go here.
// The environment variable lets tests point the built app at a local stand-in.
export const API_URL = import.meta.env?.VITE_SUPABASE_URL ?? 'https://vwvrhlqinytszvngnqfq.supabase.co'
export const API_KEY = 'sb_publishable_ogxd10yem7GZmMSQKCoLlg_1Jv4zHhm'
