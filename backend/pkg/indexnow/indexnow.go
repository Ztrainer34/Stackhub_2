// Package indexnow tells search engines (Bing, Yandex, Seznam, Naver, Yep)
// that public pages were added, changed or removed, through the IndexNow API
// (https://www.indexnow.org). Google does not use IndexNow.
//
// The key is not a secret: the same value is served publicly at
// <site>/<key>.txt (frontend/public), which is how the engines check that we
// own the site. A Notifier is optional: nil means off, and every method is
// safe on a nil Notifier.
package indexnow

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Endpoint is the shared IndexNow endpoint; it forwards to every participating engine.
const Endpoint = "https://api.indexnow.org/indexnow"

// maxURLsPerRequest is the API's limit for one POST.
const maxURLsPerRequest = 10000

var keyPattern = regexp.MustCompile(`^[a-zA-Z0-9-]{8,128}$`)

// Config is what a Notifier needs. SiteURL is the public origin, without a
// trailing slash (https://stackhub.me).
type Config struct {
	Key      string
	SiteURL  string
	Endpoint string        // defaults to Endpoint
	HTTP     *http.Client  // defaults to a client with a 15 s timeout
	Delay    time.Duration // how long to gather URLs before sending; defaults to 30 s
}

// Notifier queues page URLs and sends them in batches from one background
// goroutine, so a request handler never waits on, or fails because of, IndexNow.
type Notifier struct {
	cfg   Config
	host  string
	queue chan string
}

// New checks the config and builds a Notifier. Call Run in a goroutine to start sending.
func New(cfg Config) (*Notifier, error) {
	if !keyPattern.MatchString(cfg.Key) {
		return nil, errors.New("indexnow: key must be 8-128 characters of a-z, A-Z, 0-9 or -")
	}
	cfg.SiteURL = strings.TrimRight(cfg.SiteURL, "/")
	u, err := url.Parse(cfg.SiteURL)
	if err != nil || u.Scheme != "https" || u.Host == "" || (u.Path != "" && u.Path != "/") {
		return nil, errors.New("indexnow: site URL must be an https origin, like https://stackhub.me")
	}
	if cfg.Endpoint == "" {
		cfg.Endpoint = Endpoint
	}
	if cfg.HTTP == nil {
		cfg.HTTP = &http.Client{Timeout: 15 * time.Second}
	}
	if cfg.Delay <= 0 {
		cfg.Delay = 30 * time.Second
	}
	return &Notifier{cfg: cfg, host: u.Host, queue: make(chan string, 1000)}, nil
}

// PageURL turns a site path (/max/my-playbook) into a full URL on the site.
func (n *Notifier) PageURL(path string) string {
	if n == nil {
		return ""
	}
	return n.cfg.SiteURL + "/" + strings.TrimLeft(path, "/")
}

// Notify queues page paths (/max/my-playbook) to be sent. It never blocks:
// when the queue is full the path is dropped and logged (the sitemap still
// lists it).
func (n *Notifier) Notify(paths ...string) {
	if n == nil {
		return
	}
	for _, p := range paths {
		select {
		case n.queue <- n.PageURL(p):
		default:
			log.Println("indexnow: queue full, dropped", p)
		}
	}
}

// Run sends queued URLs until ctx is done. It waits Delay after the first URL
// of a batch so that a burst of edits (publish, then rename) goes in one
// request, with duplicates removed.
func (n *Notifier) Run(ctx context.Context) {
	for {
		var first string
		select {
		case <-ctx.Done():
			return
		case first = <-n.queue:
		}

		batch := []string{first}
		seen := map[string]bool{first: true}
		timer := time.NewTimer(n.cfg.Delay)
	gather:
		for len(batch) < maxURLsPerRequest {
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case u := <-n.queue:
				if !seen[u] {
					seen[u] = true
					batch = append(batch, u)
				}
			case <-timer.C:
				break gather
			}
		}
		timer.Stop()

		if err := n.Submit(ctx, batch); err != nil {
			log.Println(err)
		} else {
			log.Printf("indexnow: submitted %d URL(s)", len(batch))
		}
	}
}

type request struct {
	Host        string   `json:"host"`
	Key         string   `json:"key"`
	KeyLocation string   `json:"keyLocation"`
	URLList     []string `json:"urlList"`
}

// Submit sends full URLs on the site now, in one request (at most 10,000).
func (n *Notifier) Submit(ctx context.Context, urls []string) error {
	if n == nil || len(urls) == 0 {
		return nil
	}
	if len(urls) > maxURLsPerRequest {
		return fmt.Errorf("indexnow: %d URLs, the limit per request is %d", len(urls), maxURLsPerRequest)
	}
	body, err := json.Marshal(request{
		Host:        n.host,
		Key:         n.cfg.Key,
		KeyLocation: n.cfg.SiteURL + "/" + n.cfg.Key + ".txt",
		URLList:     urls,
	})
	if err != nil {
		return fmt.Errorf("indexnow: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, n.cfg.Endpoint, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("indexnow: %w", err)
	}
	req.Header.Set("Content-Type", "application/json; charset=utf-8")
	res, err := n.cfg.HTTP.Do(req)
	if err != nil {
		return fmt.Errorf("indexnow: %w", err)
	}
	defer res.Body.Close()
	// 200 = accepted, 202 = accepted while the key is still being checked.
	if res.StatusCode == http.StatusOK || res.StatusCode == http.StatusAccepted {
		return nil
	}
	return fmt.Errorf("indexnow: %s (%s)", res.Status, statusHint(res.StatusCode))
}

func statusHint(code int) string {
	switch code {
	case http.StatusBadRequest:
		return "bad request format"
	case http.StatusForbidden:
		return "key not found or does not match the key file"
	case http.StatusUnprocessableEntity:
		return "URLs not on the host, or key mismatch"
	case http.StatusTooManyRequests:
		return "too many requests"
	default:
		return "unexpected response"
	}
}
