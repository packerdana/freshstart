import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';

// Add-a-route flow support (checklist item 55).
//
// Has today already been started on this route? Any operation_codes
// row for the route dated today means the day is underway (the 721
// start writes the first one). The add flow uses this for one thing
// only: which Done button to preselect, so a carrier mid-day on
// another route is not pulled off it by adding a route. Fail-safe:
// any error reads as "not started", the same suggestion the app
// made before this check existed, and the carrier makes the final
// tap either way.
export async function hasDayStartedToday(routeId) {
  if (!routeId || !supabase) return false;
  try {
    const { data, error } = await supabase
      .from('operation_codes')
      .select('id')
      .eq('route_id', routeId)
      .eq('date', getLocalDateString())
      .limit(1);
    if (error) return false;
    return (data || []).length > 0;
  } catch {
    return false;
  }
}
