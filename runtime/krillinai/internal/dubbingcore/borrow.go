package dubbingcore

import "math"

const (
	minSafeGapSec     = 0.120
	maxBorrowTotalSec = 0.250
	maxLeadBorrowSec  = 0.120
)

func estimatedPostFitDuration(item PlanItem) float64 {
	slot := math.Max(timelineComparisonEpsilon, item.OriginalEnd-item.OriginalStart)
	if item.ActualDuration <= 0 {
		return slot
	}
	ratio := item.ActualDuration / slot
	if ratio >= HardSpeedMinDefault-timelineComparisonEpsilon {
		if item.ActualDuration >= slot-timelineComparisonEpsilon {
			return item.ActualDuration
		}
		targetDur := math.Max(item.ActualDuration, slot-naturalBreathTailSec)
		desired := math.Max(HardSpeedMinDefault, math.Min(1.0, item.ActualDuration/targetDur))
		if desired >= 0.985 || (slot-item.ActualDuration) <= naturalBreathTailSec {
			return item.ActualDuration
		}
		return RoundMillis(item.ActualDuration / RoundSpeed4(desired))
	}
	return RoundMillis(item.ActualDuration / 0.908)
}

func itemOnsetOffset(slot, estFitted float64) float64 {
	slack := math.Max(0, slot-estFitted)
	return math.Min(0.080, slack*0.25)
}

// AllocateSafeBorrowing performs a global deduplicated 2-pass silence borrow allocation.
// Protected pause seams strictly forbid borrowing (borrow = 0). When adjacent cues have
// narrow gaps (< 120ms), unprotected measured internal neighbor slack may also be lent
// without double-spending or overlapping any neighbor's fitted placement window.
func AllocateSafeBorrowing(plan []PlanItem, tailLimit float64) []PlanItem {
	n := len(plan)
	out := append([]PlanItem(nil), plan...)
	if n == 0 {
		return out
	}

	usableGap := make([]float64, MaxInt(0, n-1))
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
	leftShiftUsed := make([]float64, n)

	rightNeighborLeadSlack := func(idx int) float64 {
		item := out[idx]
		slot := item.OriginalEnd - item.OriginalStart
		if item.ActualDuration <= 0 || item.ActualDuration >= slot-timelineComparisonEpsilon {
			return 0
		}
		origGap := item.OriginalStart - out[idx-1].OriginalEnd
		gapReserve := math.Max(0, minSafeGapSec-origGap)
		est := estimatedPostFitDuration(item)
		return math.Max(0, slot-est-gapReserve-0.005)
	}

	leftNeighborTailSlack := func(idx int) float64 {
		item := out[idx]
		slot := item.OriginalEnd - item.OriginalStart
		if item.ActualDuration <= 0 || item.ActualDuration >= slot-timelineComparisonEpsilon {
			return 0
		}
		origGap := out[idx+1].OriginalStart - item.OriginalEnd
		gapReserve := math.Max(0, minSafeGapSec-origGap)
		est := estimatedPostFitDuration(item)
		usedStart := math.Max(itemOnsetOffset(slot, est), leftShiftUsed[idx])
		return math.Max(0, slot-est-usedStart-gapReserve-0.005)
	}

	// Pass 1: trailing borrow first
	for i := 0; i < n; i++ {
		availRight := usableAfterLast
		if i < n-1 {
			availRight = remGap[i]
		}
		t := math.Min(needs[i], math.Min(maxBorrowTotalSec, math.Max(0, availRight)))
		if i < n-1 {
			remGap[i] = math.Max(0, remGap[i]-t)
			remNeed := needs[i] - t
			if remNeed > timelineComparisonEpsilon && t < maxBorrowTotalSec && !out[i].ProtectedAfter && !out[i+1].ProtectedBefore {
				origGap := out[i+1].OriginalStart - out[i].OriginalEnd
				maxIntoRight := rightNeighborLeadSlack(i + 1)
				if origGap > 0 && t > 0 {
					// Already accounted for gapReserve in rightNeighborLeadSlack relative to origGap;
					// avoid double-counting origGap if some was consumed from remGap[i].
					if origGap >= minSafeGapSec {
						maxIntoRight = math.Max(0, maxIntoRight-(out[i+1].OriginalStart-out[i].OriginalEnd-minSafeGapSec-remGap[i]))
					}
				}
				extra := math.Min(remNeed, math.Min(maxBorrowTotalSec-t, maxIntoRight))
				if extra > timelineComparisonEpsilon {
					t += extra
					leftShiftUsed[i+1] += extra
				}
			}
		}
		trail[i] = t
	}

	// Pass 2: leading borrow strictly from unspent left gap or remaining left-neighbor tail slack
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
		if i > 0 {
			remGap[i-1] = math.Max(0, remGap[i-1]-l)
			stillNeed := remNeed - l
			maxLeadCap := math.Min(maxLeadBorrowSec-l, math.Max(0, maxBorrowTotalSec-trail[i]-l))
			if stillNeed > timelineComparisonEpsilon && maxLeadCap > timelineComparisonEpsilon && !out[i-1].ProtectedAfter && !out[i].ProtectedBefore {
				extra := math.Min(stillNeed, math.Min(maxLeadCap, leftNeighborTailSlack(i-1)))
				if extra > timelineComparisonEpsilon {
					l += extra
				}
			}
		}
		lead[i] = l
	}

	for i := range out {
		out[i].LeadBorrow = lead[i]
		out[i].TrailBorrow = trail[i]
		out[i].NewStart = out[i].OriginalStart - lead[i]
		out[i].NewEnd = out[i].OriginalEnd + trail[i]
	}
	return out
}

func BorrowedWindowDuration(item PlanItem) float64 {
	slot := math.Max(timelineComparisonEpsilon, item.OriginalEnd-item.OriginalStart)
	if item.LeadBorrow > 0 || item.TrailBorrow > 0 {
		return math.Max(slot, slot+item.LeadBorrow+item.TrailBorrow)
	}
	return slot
}
