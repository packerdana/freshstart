import { useEffect, useRef, useState } from 'react';
import useRouteStore from '../stores/routeStore';
import { streetTimeService } from '../services/streetTimeService';
import { offRouteService } from '../services/offRouteService';
import {
  streetAccumulatedSeconds,
  streetDisplaySeconds,
  streetStripState,
} from '../utils/streetClock';

// The Street page's window onto the one street clock (build
// .88, checklist item 87). Loads the same inputs the Office
// page's loadStreetTimeSession reads (the open 721 session,
// today's segment total, the banked preload) and computes the
// total through utils/streetClock, the same math the Office
// card uses, so the strip and the card can never disagree.
// Screens remount on tab switches, so a mount load is fresh
// each time the carrier opens the Street tab. Display only:
// no controls live here, by design (two sets of hands on one
// session is how a carrier ends the wrong one with gloves on).
export default function useStreetClock(routeId) {
  const streetPreloadSeconds = useRouteStore((state) => state.streetPreloadSeconds);
  const [session, setSession] = useState(null);
  const [offRouteSession, setOffRouteSession] = useState(null);
  const [accumulatedSeconds, setAccumulatedSeconds] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const preloadRef = useRef(streetPreloadSeconds);
  preloadRef.current = streetPreloadSeconds;

  useEffect(() => {
    if (!routeId) {
      setSession(null);
      setOffRouteSession(null);
      setAccumulatedSeconds(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [active, totalMinutes, offRoute] = await Promise.all([
          streetTimeService.getActiveSession(),
          offRouteService.getTotalStreetTimeToday(routeId),
          offRouteService.getActiveOffRouteSession(),
        ]);
        if (cancelled) return;
        setSession(active);
        setOffRouteSession(offRoute);
        setAccumulatedSeconds(
          streetAccumulatedSeconds({
            totalMinutes,
            preloadSeconds: preloadRef.current,
            session: active,
            nowMs: Date.now(),
          })
        );
      } catch {
        // A failed read leaves the strip hidden rather than
        // showing a number it cannot stand behind.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [routeId]);

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  return {
    state: streetStripState({ session, offRouteSession }),
    totalSeconds: streetDisplaySeconds({ accumulatedSeconds, session, nowMs }),
    session,
  };
}
