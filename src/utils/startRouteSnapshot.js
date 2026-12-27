/**
 * startRouteSnapshot: the two times the Start Route pop-up shows
 * (Dana's proposal, team review Dec 27, 2026; Dana's rulings the
 * same day, What's New 2026.12.61).
 *
 * When the carrier taps Start Route, the pop-up closes the loop
 * on the morning estimate in one glance: "Projected leave" beside
 * "Actual leave", nothing else. Two rules keep it honest:
 *
 *  - Projected leave is the load-included SAFE depart time
 *    (prediction.projectedDepartTime), the pull-out moment the
 *    Leave Office card prints, never the middle estimate.
 *  - The values are frozen at the tap. The live prediction keeps
 *    recomputing all morning, so the pop-up reads only this
 *    snapshot; if it read the live prediction, its times could
 *    disagree with the morning card and the feature would lose
 *    trust on day one.
 *
 * No prediction that morning means projectedLeave is null and
 * the pop-up shows Actual leave on its own, so the flow is the
 * same every day. There is deliberately no difference line and
 * no ahead or behind wording: the carrier can see where they
 * stand, and the app never pushes pace.
 */
export function buildStartRouteSnapshot(prediction, actualLeaveTime) {
  if (!actualLeaveTime) return null;
  return {
    projectedLeave: prediction?.projectedDepartTime || null,
    actualLeave: actualLeaveTime,
  };
}
