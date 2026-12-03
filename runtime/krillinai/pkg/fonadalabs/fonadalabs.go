package fonadalabs

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"math"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const maxUploadBytes = 25_000_000

var languages = map[string]bool{
	"en": true, "hi": true, "bn": true, "gu": true, "kn": true,
	"ml": true, "mr": true, "or": true, "pa": true, "ta": true, "te": true,
}

type Client struct {
	baseURL, apiKey string
	httpClient      *http.Client
}

type response struct {
	Text             string `json:"text"`
	TranscriptChunks []struct {
		Text  string  `json:"text"`
		Start float64 `json:"start_s"`
		End   float64 `json:"end_s"`
	} `json:"transcript_chunks"`
}

func NewClient(baseURL, apiKey string, timeoutMs int, proxy string) *Client {
	if timeoutMs <= 0 {
		timeoutMs = 120000
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	if proxy != "" && config.Conf.App.ParsedProxy != nil {
		transport.Proxy = http.ProxyURL(config.Conf.App.ParsedProxy)
	}
	return &Client{strings.TrimRight(baseURL, "/"), apiKey, &http.Client{Transport: transport, Timeout: time.Duration(timeoutMs) * time.Millisecond}}
}

func (c *Client) Transcription(audioFile, language, _ string) (*types.TranscriptionData, error) {
	language = string(types.NormalizeLanguage(language))
	if !languages[language] {
		return nil, fmt.Errorf("FonadaLabs does not support language %q", language)
	}
	if c.apiKey == "" {
		return nil, fmt.Errorf("FonadaLabs API key is required")
	}
	info, err := os.Stat(audioFile)
	if err != nil {
		return nil, err
	}
	if info.Size() == 0 || info.Size() > maxUploadBytes {
		return nil, fmt.Errorf("FonadaLabs upload must be between 1 and %d bytes", maxUploadBytes)
	}
	endpoint, err := url.Parse(c.baseURL + "/v3/asr/transcribe")
	if err != nil || (endpoint.Scheme != "https" && endpoint.Scheme != "http") || endpoint.Host == "" {
		return nil, fmt.Errorf("invalid FonadaLabs Base URL")
	}
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	file, err := os.Open(audioFile)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	part, err := writer.CreateFormFile("file", filepath.Base(audioFile))
	if err != nil {
		return nil, err
	}
	if _, err = io.Copy(part, file); err != nil {
		return nil, err
	}
	if err = writer.WriteField("language_id", language); err != nil {
		return nil, err
	}
	if err = writer.Close(); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(context.Background(), http.MethodPost, endpoint.String(), &body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Accept", "application/json")
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return nil, fmt.Errorf("FonadaLabs returned HTTP %d", resp.StatusCode)
	}
	var answer response
	if err = json.NewDecoder(io.LimitReader(resp.Body, 16<<20)).Decode(&answer); err != nil {
		return nil, fmt.Errorf("invalid FonadaLabs response: %w", err)
	}
	if answer.TranscriptChunks == nil || len(answer.TranscriptChunks) == 0 {
		return nil, fmt.Errorf("FonadaLabs returned no timed transcript chunks")
	}
	result := &types.TranscriptionData{Text: strings.TrimSpace(answer.Text), Language: language, SegmentTimestamps: true}
	for i, chunk := range answer.TranscriptChunks {
		if strings.TrimSpace(chunk.Text) == "" || math.IsNaN(chunk.Start) || math.IsNaN(chunk.End) || math.IsInf(chunk.Start, 0) || math.IsInf(chunk.End, 0) || chunk.Start < 0 || chunk.End <= chunk.Start {
			return nil, fmt.Errorf("FonadaLabs returned an invalid timed transcript chunk")
		}
		if i > 0 && chunk.Start < result.Words[i-1].End {
			return nil, fmt.Errorf("FonadaLabs returned overlapping transcript chunks")
		}
		result.Words = append(result.Words, types.Word{Num: i, Text: strings.TrimSpace(chunk.Text), Start: chunk.Start, End: chunk.End})
	}
	if result.Text == "" {
		parts := make([]string, 0, len(result.Words))
		for _, word := range result.Words {
			parts = append(parts, word.Text)
		}
		result.Text = strings.Join(parts, " ")
	}
	return result, nil
}
