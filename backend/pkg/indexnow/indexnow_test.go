package indexnow

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const testKey = "0123456789abcdef0123456789abcdef"

func TestNewRejectsBadConfig(t *testing.T) {
	cases := []Config{
		{Key: "short", SiteURL: "https://stackhub.me"},
		{Key: "has spaces in it", SiteURL: "https://stackhub.me"},
		{Key: testKey, SiteURL: "http://stackhub.me"},
		{Key: testKey, SiteURL: "https://stackhub.me/blog"},
		{Key: testKey, SiteURL: ""},
	}
	for _, c := range cases {
		if _, err := New(c); err == nil {
			t.Errorf("New(%+v) succeeded, want an error", c)
		}
	}
}

func TestNilNotifierIsOff(t *testing.T) {
	var n *Notifier
	n.Notify("/a/b") // must not panic
	if err := n.Submit(context.Background(), []string{"https://stackhub.me/a"}); err != nil {
		t.Fatal(err)
	}
}

func TestRunBatchesAndDedupes(t *testing.T) {
	got := make(chan request, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body request
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		got <- body
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()

	n, err := New(Config{Key: testKey, SiteURL: "https://stackhub.me/", Endpoint: srv.URL, Delay: 50 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go n.Run(ctx)

	n.Notify("/max/a", "max/b", "/max/a")

	select {
	case body := <-got:
		if body.Host != "stackhub.me" || body.Key != testKey {
			t.Errorf("host/key = %q/%q", body.Host, body.Key)
		}
		if body.KeyLocation != "https://stackhub.me/"+testKey+".txt" {
			t.Errorf("keyLocation = %q", body.KeyLocation)
		}
		want := []string{"https://stackhub.me/max/a", "https://stackhub.me/max/b"}
		if len(body.URLList) != len(want) || body.URLList[0] != want[0] || body.URLList[1] != want[1] {
			t.Errorf("urlList = %v, want %v", body.URLList, want)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no request sent")
	}
}

func TestSubmitReportsErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer srv.Close()
	n, err := New(Config{Key: testKey, SiteURL: "https://stackhub.me", Endpoint: srv.URL})
	if err != nil {
		t.Fatal(err)
	}
	if err := n.Submit(context.Background(), []string{"https://stackhub.me/x"}); err == nil {
		t.Fatal("want an error on 403")
	}
}
