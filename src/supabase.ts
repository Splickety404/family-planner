import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

// The publishable key is meant to be public. Database rules protect the data.
export const supabase = url && key ? createClient(url, key) : null
