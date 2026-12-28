import { supabase } from '../lib/supabase';

// December load pool (Dana, Dec 14, 2026): December loading is its own
// thing — December volume plus rearranging/stacking to keep the truck
// organized makes loading fundamentally slower in December. So on a
// December day, the expected load time is calculated from December
// loading_history entries only (pooled across years), once at least
// this many December entries exist. Before that, all loading history
// is used, as before. Mirrors the December street-time rule in
// perRouteModelService.js (MIN_DECEMBER_DAYS = 4).
export const MIN_DECEMBER_LOAD_ENTRIES = 4;

function isDecemberTimestamp(ts) {
  if (!ts) return false;
  const d = new Date(ts);
  return !Number.isNaN(d.getTime()) && d.getMonth() === 11; // December = 11
}

// Expected load minutes for a package count, from one pool of
// loading_history entries. Least-squares fit of load minutes on
// package count (expected = base + ratePerPackage * packages), so a
// heavy day and a light day get different estimates. Falls back to
// the pool's average when the pool is too small or its package counts
// have too little spread to fit a line. The result is clamped to the
// pool's observed range (with a little headroom above the max).
function fitLoadMinutes(entries, packageCount) {
  const points = (entries || [])
    .filter((e) => Number(e.package_count) > 0 && Number(e.loading_time) > 0)
    .map((e) => ({ x: Number(e.package_count), y: Number(e.loading_time) / 60000 }));

  if (points.length === 0) return null;

  const ys = points.map((p) => p.y);
  const minObserved = Math.min(...ys);
  const maxObserved = Math.max(...ys);
  const avg = ys.reduce((sum, y) => sum + y, 0) / ys.length;

  let minutes = avg;
  let usedFit = false;
  // The same line that prices today, kept so each pool day can be
  // judged against it (residuals for the safe depart margin).
  let predict = () => avg;

  const xs = points.map((p) => p.x);
  const spread = Math.max(...xs) - Math.min(...xs);

  if (points.length >= 3 && spread >= 10) {
    const meanX = xs.reduce((sum, x) => sum + x, 0) / points.length;
    let num = 0;
    let den = 0;
    for (const p of points) {
      num += (p.x - meanX) * (p.y - avg);
      den += (p.x - meanX) * (p.x - meanX);
    }
    if (den > 0) {
      const ratePerPackage = num / den;
      if (ratePerPackage > 0) {
        const base = avg - ratePerPackage * meanX;
        predict = (x) => base + ratePerPackage * x;
        minutes = predict(packageCount);
        usedFit = true;
      }
    }
  }

  minutes = Math.min(minutes, maxObserved * 1.25);
  minutes = Math.max(minutes, minObserved);
  minutes = Math.max(1, minutes);

  // Actual - fitted load minutes for every pool entry (unclamped fit,
  // so a genuinely long load still shows up as risk). The safe depart
  // margin in utils/departPrediction combines these with office
  // residuals; December loads keep their December pool here, which is
  // exactly where the volatility is.
  const residuals = points.map((pt) => pt.y - predict(pt.x));

  return { minutes, usedFit, residuals };
}

export class SmartLoadMonitor {
  constructor() {
    this.loadingHistory = [];
  }

  async loadHistoryFromDatabase(userId) {
    try {
      const { data, error } = await supabase
        .from('loading_history')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        // Enough depth for the December pool to reach back across years.
        .limit(500);

      if (error) throw error;

      this.loadingHistory = data || [];

      return this.loadingHistory;
    } catch (error) {
      console.error('Error loading history from database:', error);
      return [];
    }
  }

  async saveLoadingEntry(userId, packageCount, loadingTime) {
    try {
      const { data, error } = await supabase
        .from('loading_history')
        .insert({
          user_id: userId,
          package_count: packageCount,
          loading_time: loadingTime,
        })
        .select()
        .maybeSingle();

      if (error) throw error;

      if (data) {
        this.loadingHistory.unshift(data);
      }

      return data;
    } catch (error) {
      console.error('Error saving loading entry:', error);
      return null;
    }
  }

  // Remove every loading_history row this user saved today (local
  // date). Build .69 (Dana, Dec 28, 2026): when a carrier loads a
  // second hamper the same day, endLoadTruck deletes today's earlier
  // rows and then saves ONE merged row (latest total count, combined
  // minutes), so the load-time fit learns the day once and never sees
  // a partial session paired with the full day's count. The in-memory
  // history is pruned to match.
  async deleteTodaysLoadingEntries(userId) {
    try {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);

      const { error } = await supabase
        .from('loading_history')
        .delete()
        .eq('user_id', userId)
        .gte('created_at', start.toISOString())
        .lt('created_at', end.toISOString());

      if (error) throw error;

      const startMs = start.getTime();
      const endMs = end.getTime();
      this.loadingHistory = (this.loadingHistory || []).filter((e) => {
        const t = new Date(e.created_at).getTime();
        return !(t >= startMs && t < endMs);
      });

      return true;
    } catch (error) {
      console.error('Error deleting today\'s loading entries:', error);
      return false;
    }
  }

  // Which pool an expected-load estimate draws on (Dana, Dec 14, 2026):
  // on a December day with at least MIN_DECEMBER_LOAD_ENTRIES December
  // entries (any year — December pools across years, like December
  // street time), December entries only; otherwise all loading history.
  selectLoadPool() {
    const history = this.loadingHistory || [];
    const decemberEntries = history.filter((e) => isDecemberTimestamp(e.created_at));
    const todayIsDecember = new Date().getMonth() === 11;
    if (todayIsDecember && decemberEntries.length >= MIN_DECEMBER_LOAD_ENTRIES) {
      return { entries: decemberEntries, pool: 'December', decemberCount: decemberEntries.length };
    }
    return { entries: history, pool: 'all', decemberCount: decemberEntries.length };
  }

  // Expected load time for a package count, in minutes, calculated from
  // the selected pool: a linear fit on package count when the pool
  // supports one, otherwise the pool's average. Returns null when
  // there is no usable loading history.
  estimateLoadTime(packageCount) {
    const { entries, pool, decemberCount } = this.selectLoadPool();
    const fit = fitLoadMinutes(entries, packageCount);
    if (!fit) return null;
    return {
      minutes: fit.minutes,
      usedFit: fit.usedFit,
      pool,
      decemberCount,
      poolSize: entries.length,
      residuals: fit.residuals || [],
    };
  }

  async getAverageLoadTime(packageCount) {
    const estimate = this.estimateLoadTime(packageCount);

    if (!estimate) {
      return null;
    }

    return estimate.minutes * 60000;
  }

  getExpectedLoadTime(packageCount, averageLoadTime = null) {
    if (averageLoadTime !== null) {
      return Math.round(averageLoadTime / 1000);
    }

    const baseTime = 300;
    const timePerPackage = 6;
    return baseTime + (packageCount * timePerPackage);
  }
}

export const smartLoadMonitor = new SmartLoadMonitor();
