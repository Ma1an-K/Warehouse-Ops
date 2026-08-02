// The demo has no backend. Everything the app asks for is answered from an
// in-memory database that is rebuilt on every page load, so each visitor gets
// their own world and a refresh puts it back.
//
// See src/demo/ for the whole of it. The production app imports the real
// @supabase/supabase-js client here; nothing else in the app changes.
export { supabase } from '../demo/client'
