package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (function roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return function(req)
}

func TestParseGroupURL(t *testing.T) {
	t.Parallel()

	valid := []string{
		"https://www.steamgifts.com/group/Ab123/example-group",
		" https://www.steamgifts.com/group/Ab123/example_group/ ",
	}
	for _, raw := range valid {
		parsed, err := parseGroupURL(raw)
		if err != nil {
			t.Fatalf("parseGroupURL(%q) returned %v", raw, err)
		}
		if strings.HasSuffix(parsed.Path, "/") {
			t.Fatalf("parseGroupURL(%q) did not remove the trailing slash", raw)
		}
	}

	invalid := []string{
		"http://www.steamgifts.com/group/Ab123/example",
		"https://steamgifts.com/group/Ab123/example",
		"https://www.steamgifts.com.evil.test/group/Ab123/example",
		"https://www.steamgifts.com/group/toolong/example",
		"https://www.steamgifts.com/group/Ab123/example?format=json",
		"https://www.steamgifts.com/user/someone",
	}
	for _, raw := range invalid {
		if _, err := parseGroupURL(raw); err == nil {
			t.Fatalf("parseGroupURL(%q) unexpectedly succeeded", raw)
		}
	}
}

func TestCookieTransportOnlyAuthenticatesSteamGifts(t *testing.T) {
	t.Parallel()

	var cookies []string
	base := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		cookies = append(cookies, req.Header.Get("Cookie"))
		return &http.Response{
			StatusCode: http.StatusOK,
			Body:       io.NopCloser(strings.NewReader("ok")),
			Header:     make(http.Header),
			Request:    req,
		}, nil
	})
	transport := &cookieTransport{base: base, cookie: "PHPSESSID=secret"}

	steamGiftsRequest, _ := http.NewRequest(http.MethodGet, "https://www.steamgifts.com/group/Ab123/example", nil)
	if _, err := transport.RoundTrip(steamGiftsRequest); err != nil {
		t.Fatal(err)
	}
	externalRequest, _ := http.NewRequest(http.MethodGet, "https://example.com/", nil)
	if _, err := transport.RoundTrip(externalRequest); err != nil {
		t.Fatal(err)
	}

	want := []string{"PHPSESSID=secret", ""}
	if !reflect.DeepEqual(cookies, want) {
		t.Fatalf("cookies = %#v, want %#v", cookies, want)
	}
}

func TestValidateBrowserCookie(t *testing.T) {
	t.Parallel()

	if got, err := validateBrowserCookie("  PHPSESSID=secret; theme=dark  "); err != nil || got != "PHPSESSID=secret; theme=dark" {
		t.Fatalf("validateBrowserCookie() = %q, %v", got, err)
	}
	if _, err := validateBrowserCookie("PHPSESSID=secret\r\nX-Test: bad"); err == nil {
		t.Fatal("validateBrowserCookie accepted a line break")
	}
}

func TestRetryableStatus(t *testing.T) {
	t.Parallel()

	tests := map[int]bool{
		http.StatusBadRequest:          false,
		http.StatusForbidden:           true,
		http.StatusNotFound:            false,
		http.StatusTooManyRequests:     true,
		http.StatusInternalServerError: true,
	}
	for statusCode, want := range tests {
		if got := isRetryableStatus(statusCode); got != want {
			t.Errorf("isRetryableStatus(%d) = %t, want %t", statusCode, got, want)
		}
	}
}

func TestUpdateUsersFromGroup(t *testing.T) {
	t.Parallel()

	var mu sync.Mutex
	var requests []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		requests = append(requests, r.URL.RequestURI())
		mu.Unlock()

		switch r.URL.RequestURI() {
		case "/group/Ab123/example/users/search?page=1":
			_, _ = w.Write([]byte(`<a class="table__column__heading" href="/user/bob">bob</a>
				<a class="table__column__heading" href="/user/Alice">Alice</a><span>Last</span>`))
		case "/group/Ab123/example/users/search?page=2":
			_, _ = w.Write([]byte(`<a class="table__column__heading" href="/user/Charlie">Charlie</a>`))
		case "/user/Alice?format=json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"success":true,"user":{"username":"Alice","steam_id":"76561198000000001"}}`))
		case "/user/bob?format=json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"success":true,"user":{"username":"bob","steam_id":"76561198000000002"}}`))
		case "/user/Charlie?format=json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"success":true,"user":{"username":"Charlie","steam_id":"76561198000000003"}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	groupURL, err := url.Parse(server.URL + "/group/Ab123/example")
	if err != nil {
		t.Fatal(err)
	}
	outputPath := filepath.Join(t.TempDir(), "users.csv")
	count, err := updateUsers(context.Background(), server.Client(), groupURL, 0, 0, 10, outputPath)
	if err != nil {
		t.Fatal(err)
	}
	if count != 3 {
		t.Fatalf("got %d users, want 3", count)
	}

	content, err := os.ReadFile(outputPath)
	if err != nil {
		t.Fatal(err)
	}
	wantCSV := "username,steam_id\nAlice,76561198000000001\nbob,76561198000000002\nCharlie,76561198000000003\n"
	if string(content) != wantCSV {
		t.Fatalf("unexpected CSV:\n%s\nwant:\n%s", content, wantCSV)
	}

	mu.Lock()
	gotRequests := append([]string(nil), requests...)
	mu.Unlock()
	wantRequests := []string{
		"/group/Ab123/example/users/search?page=1",
		"/group/Ab123/example/users/search?page=2",
		"/user/bob?format=json",
		"/user/Alice?format=json",
		"/user/Charlie?format=json",
	}
	if !reflect.DeepEqual(gotRequests, wantRequests) {
		t.Fatalf("requests = %#v, want %#v", gotRequests, wantRequests)
	}
}

func TestMissingSteamIDWritesNull(t *testing.T) {
	t.Parallel()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/group/Ab123/example/users/search":
			_, _ = w.Write([]byte(`<a class="table__column__heading" href="/user/Alice">Alice</a>`))
		case "/user/Alice":
			http.Error(w, "profile unavailable", http.StatusBadRequest)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	groupURL, err := url.Parse(server.URL + "/group/Ab123/example")
	if err != nil {
		t.Fatal(err)
	}
	outputPath := filepath.Join(t.TempDir(), "users.csv")
	count, err := updateUsers(context.Background(), server.Client(), groupURL, 0, 0, 10, outputPath)
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("got %d users, want 1", count)
	}
	content, err := os.ReadFile(outputPath)
	if err != nil {
		t.Fatal(err)
	}
	want := "username,steam_id\nAlice,null\n"
	if string(content) != want {
		t.Fatalf("CSV = %q, want %q", content, want)
	}
}
