package subtitledata

type SrtBlock struct {
	Index                  int
	Timestamp              string
	TargetLanguageSentence string
	OriginLanguageSentence string
	SentenceKey            string
	TimingEstimated        bool
}
