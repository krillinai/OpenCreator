package subtitlecore

import (
	"fmt"
	"regexp"
	"strconv"
)

var SrtTimelinePattern = regexp.MustCompile(`^(\d{2}):(\d{2}):(\d{2}),(\d{3})\s+-->\s+(\d{2}):(\d{2}):(\d{2}),(\d{3})$`)

func ParseSRTTimeline(value string) (int64, int64, error) {
	match := SrtTimelinePattern.FindStringSubmatch(value)
	if match == nil {
		return 0, 0, fmt.Errorf("invalid SRT timestamp %q", value)
	}
	values := make([]int64, 8)
	for index := range values {
		parsed, err := strconv.ParseInt(match[index+1], 10, 64)
		if err != nil {
			return 0, 0, fmt.Errorf("invalid SRT timestamp %q: %w", value, err)
		}
		values[index] = parsed
	}
	if values[1] >= 60 || values[2] >= 60 || values[5] >= 60 || values[6] >= 60 {
		return 0, 0, fmt.Errorf("invalid SRT timestamp range %q", value)
	}
	start := ((values[0]*60+values[1])*60+values[2])*1000 + values[3]
	end := ((values[4]*60+values[5])*60+values[6])*1000 + values[7]
	return start, end, nil
}

func FormatSRTTimeline(start, end int64) string {
	return fmt.Sprintf("%s --> %s", formatSRTTime(start), formatSRTTime(end))
}

func formatSRTTime(value int64) string {
	hours := value / 3_600_000
	value %= 3_600_000
	minutes := value / 60_000
	value %= 60_000
	seconds := value / 1_000
	millis := value % 1_000
	return fmt.Sprintf("%02d:%02d:%02d,%03d", hours, minutes, seconds, millis)
}
