package dubbing

import "math"

const (
	minSafeGapSec     = 0.120
	maxBorrowTotalSec = 0.250
	maxLeadBorrowSec  = 0.120
)

// AllocateSafeBorrowing performs a global deduplicated 2-pass silence borrow allocation.
// Gaps narrower than 120ms and protected pause seams strictly forbid borrowing (borrow = 0).
func AllocateSafeBorrowing(plan []PlanItem, tailLimit float64) []PlanItem {
	n := len(plan)
	out := append([]PlanItem(nil), plan...)
	if n == 0 {
		return out
	}

	usableGap := make([]float64, maxInt(0, n-1))
	for k := 0; k < n-1; k++ {
		origGap := out[k+1].OriginalStart - out[k].OriginalEnd
		if out[k].ProtectedAfter || out[k+1].ProtectedBefore || origGap+timelineComparisonEpsilon < minSafeGapSec {
			usableGap[k] = 0
		} else {
			usableGap[k] = math.Max(0, origGap-minSafeGapSec)
		}
	}

	usableBefore0 := 0.0
	if out[0].OriginalStart >= 0.050 {
		usableBefore0 = math.Min(maxLeadBorrowSec, out[0].OriginalStart-0.050)
	}
	usableAfterLast := 0.0
	if tailLimit > out[n-1].OriginalEnd {
		usableAfterLast = math.Min(maxBorrowTotalSec, tailLimit-out[n-1].OriginalEnd)
	}

	needs := make([]float64, n)
	for i, item := range out {
		slot := math.Max(0.050, item.OriginalEnd-item.OriginalStart)
		if item.ActualDuration > slot {
			needs[i] = item.ActualDuration - slot
		}
	}

	remGap := append([]float64(nil), usableGap...)
	trail := make([]float64, n)
	lead := make([]float64, n)

	// Pass 1: trailing borrow first
	for i := 0; i < n; i++ {
		availRight := usableAfterLast
		if i < n-1 {
			availRight = remGap[i]
		}
		t := math.Min(needs[i], math.Min(maxBorrowTotalSec, math.Max(0, availRight)))
		trail[i] = t
		if i < n-1 {
			remGap[i] = math.Max(0, remGap[i]-t)
		}
	}

	// Pass 2: leading borrow strictly from unspent left gap
	for i := 0; i < n; i++ {
		remNeed := needs[i] - trail[i]
		if remNeed <= timelineComparisonEpsilon {
			continue
		}
		availLeft := usableBefore0
		if i > 0 {
			availLeft = remGap[i-1]
		}
		l := math.Min(remNeed, math.Min(maxLeadBorrowSec, math.Min(math.Max(0, maxBorrowTotalSec-trail[i]), math.Max(0, availLeft))))
		lead[i] = l
		if i > 0 {
			remGap[i-1] = math.Max(0, remGap[i-1]-l)
		}
	}

	for i := range out {
		out[i].LeadBorrow = lead[i]
		out[i].TrailBorrow = trail[i]
		out[i].NewStart = out[i].OriginalStart - lead[i]
		out[i].NewEnd = out[i].OriginalEnd + trail[i]
	}
	return out
}

func borrowedWindowDuration(item PlanItem) float64 {
	slot := math.Max(timelineComparisonEpsilon, item.OriginalEnd-item.OriginalStart)
	if item.LeadBorrow > 0 || item.TrailBorrow > 0 {
		return math.Max(slot, slot+item.LeadBorrow+item.TrailBorrow)
	}
	return slot
}
