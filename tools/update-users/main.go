package main

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"
)

const (
	minRequestDelay = 1300 * time.Millisecond
	maxRequestDelay = 2800 * time.Millisecond
	maxAttempts     = 4
	retryDelayStep  = 4 * time.Second
	defaultMaxPages = 100
	maxHTMLBytes    = 5 << 20
	maxJSONBytes    = 1 << 20
	maxCookieBytes  = 16 << 10
)

var steamIDPattern = regexp.MustCompile(`^[0-9]{17}$`)

type siteConfig struct {
	SteamGifts struct {
		GroupURL string `json:"groupUrl"`
	} `json:"steamGifts"`
}

type person struct {
	Username string
	SteamID  string
}

type steamGiftsUser struct {
	Success bool `json:"success"`
	User    struct {
		Username string `json:"username"`
		SteamID  string `json:"steam_id"`
	} `json:"user"`
}

type requestPacer struct {
	minDelay time.Duration
	maxDelay time.Duration
	last     time.Time
}

type cookieTransport struct {
	base   http.RoundTripper
	cookie string
}

func main() {
	configPath := flag.String("config", "site.config.json", "path to the site configuration")
	outputPath := flag.String("out", "content/users.csv", "path to the generated users CSV")
	maxPages := flag.Int("max-pages", defaultMaxPages, "maximum number of group member pages to read")
	flag.Parse()

	if *maxPages <= 0 {
		fatalf("max-pages must be greater than zero")
	}

	cfg, err := readConfig(*configPath)
	if err != nil {
		fatalf("read configuration: %v", err)
	}
	groupURL, err := parseGroupURL(cfg.SteamGifts.GroupURL)
	if err != nil {
		fatalf("invalid steamGifts.groupUrl: %v", err)
	}
	browserCookie, err := validateBrowserCookie(os.Getenv("STEAMGIFTS_COOKIE"))
	if err != nil {
		fatalf("invalid STEAMGIFTS_COOKIE: %v", err)
	}

	client := &http.Client{
		Timeout:   25 * time.Second,
		Transport: &cookieTransport{base: http.DefaultTransport, cookie: browserCookie},
		CheckRedirect: func(req *http.Request, _ []*http.Request) error {
			if req.URL.Scheme != "https" || !strings.EqualFold(req.URL.Hostname(), "www.steamgifts.com") {
				return errors.New("refusing redirect outside www.steamgifts.com")
			}
			return nil
		},
	}
	count, err := updateUsers(context.Background(), client, groupURL, minRequestDelay, maxRequestDelay, *maxPages, *outputPath)
	if err != nil {
		fatalf("update users: %v", err)
	}
	fmt.Printf("Updated %s with %d SteamGifts group members.\n", *outputPath, count)
}

func validateBrowserCookie(raw string) (string, error) {
	cookie := strings.TrimSpace(raw)
	if cookie == "" {
		return "", nil
	}
	if len(cookie) > maxCookieBytes {
		return "", fmt.Errorf("value exceeds %d bytes", maxCookieBytes)
	}
	if strings.ContainsAny(cookie, "\r\n") {
		return "", errors.New("value cannot contain line breaks")
	}
	return cookie, nil
}

func (transport *cookieTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	base := transport.base
	if base == nil {
		base = http.DefaultTransport
	}
	if transport.cookie == "" || req.URL.Scheme != "https" || !strings.EqualFold(req.URL.Hostname(), "www.steamgifts.com") {
		return base.RoundTrip(req)
	}

	requestWithCookie := req.Clone(req.Context())
	requestWithCookie.Header = req.Header.Clone()
	requestWithCookie.Header.Set("Cookie", transport.cookie)
	return base.RoundTrip(requestWithCookie)
}

func fatalf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "Error: "+format+"\n", args...)
	os.Exit(1)
}

func readConfig(path string) (siteConfig, error) {
	var cfg siteConfig
	data, err := os.ReadFile(path)
	if err != nil {
		return cfg, err
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return cfg, err
	}
	return cfg, nil
}

func parseGroupURL(raw string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, err
	}
	if parsed.Scheme != "https" || !strings.EqualFold(parsed.Hostname(), "www.steamgifts.com") || parsed.Port() != "" {
		return nil, errors.New("use an https://www.steamgifts.com group URL")
	}
	if parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return nil, errors.New("the group URL cannot contain credentials, a query, or a fragment")
	}
	parts := strings.Split(strings.Trim(parsed.EscapedPath(), "/"), "/")
	if len(parts) != 3 || parts[0] != "group" {
		return nil, errors.New("expected https://www.steamgifts.com/group/GROUP_ID/GROUP_NAME")
	}
	if matched, _ := regexp.MatchString(`^[A-Za-z0-9]{5}$`, parts[1]); !matched {
		return nil, errors.New("the group ID must contain exactly five letters or numbers")
	}
	if matched, _ := regexp.MatchString(`^[A-Za-z0-9_-]+$`, parts[2]); !matched {
		return nil, errors.New("the group name contains unsupported characters")
	}
	parsed.Path = "/" + strings.Join(parts, "/")
	parsed.RawPath = ""
	return parsed, nil
}

func updateUsers(ctx context.Context, client *http.Client, groupURL *url.URL, minDelay, maxDelay time.Duration, maxPages int, outputPath string) (int, error) {
	users, err := collectUsers(ctx, client, groupURL, minDelay, maxDelay, maxPages)
	if err != nil {
		return 0, err
	}
	if err := writeUsersCSV(outputPath, users); err != nil {
		return 0, fmt.Errorf("write %s: %w", outputPath, err)
	}
	return len(users), nil
}

func collectUsers(ctx context.Context, client *http.Client, groupURL *url.URL, minDelay, maxDelay time.Duration, maxPages int) ([]person, error) {
	pacer := &requestPacer{minDelay: minDelay, maxDelay: maxDelay}
	usernames, err := collectUsernames(ctx, client, groupURL, pacer, maxPages)
	if err != nil {
		return nil, err
	}

	users := make([]person, 0, len(usernames))
	steamIDs := make(map[string]string, len(usernames))
	var profileErrors []error
	for index, username := range usernames {
		fmt.Printf("Fetching user %d/%d: %s\n", index+1, len(usernames), username)
		user, err := fetchUser(ctx, client, groupURL, username, pacer)
		if err != nil {
			fmt.Printf("Warning: could not resolve Steam ID for %s: %v; writing null\n", username, err)
			users = append(users, person{Username: username, SteamID: "null"})
			continue
		}
		if previous, exists := steamIDs[user.SteamID]; exists {
			profileErrors = append(profileErrors, fmt.Errorf("%s and %s have the same Steam ID %s", previous, user.Username, user.SteamID))
			continue
		}
		steamIDs[user.SteamID] = user.Username
		users = append(users, user)
	}
	if len(profileErrors) > 0 {
		return nil, fmt.Errorf("could not resolve every member (the CSV was not changed): %w", errors.Join(profileErrors...))
	}
	sort.Slice(users, func(i, j int) bool {
		left, right := strings.ToLower(users[i].Username), strings.ToLower(users[j].Username)
		if left == right {
			return users[i].Username < users[j].Username
		}
		return left < right
	})
	return users, nil
}

func collectUsernames(ctx context.Context, client *http.Client, groupURL *url.URL, pacer *requestPacer, maxPages int) ([]string, error) {
	var usernames []string
	seen := make(map[string]struct{})
	for page := 1; page <= maxPages; page++ {
		fmt.Printf("Fetching group member page %d\n", page)
		pageURL := *groupURL
		pageURL.Path = strings.TrimRight(groupURL.Path, "/") + "/users/search"
		query := pageURL.Query()
		query.Set("page", strconv.Itoa(page))
		pageURL.RawQuery = query.Encode()

		body, err := fetchBytes(ctx, client, pageURL.String(), maxHTMLBytes, pacer)
		if err != nil {
			return nil, fmt.Errorf("read member page %d: %w", page, err)
		}
		document, err := goquery.NewDocumentFromReader(bytes.NewReader(body))
		if err != nil {
			return nil, fmt.Errorf("parse member page %d: %w", page, err)
		}
		newOnPage := 0
		document.Find("a.table__column__heading").Each(func(_ int, selection *goquery.Selection) {
			href, ok := selection.Attr("href")
			if !ok {
				return
			}
			username, ok := usernameFromPath(href)
			if !ok {
				return
			}
			key := strings.ToLower(username)
			if _, exists := seen[key]; exists {
				return
			}
			seen[key] = struct{}{}
			usernames = append(usernames, username)
			newOnPage++
		})
		if page == 1 && newOnPage == 0 {
			return nil, errors.New("no members were found; check that the group URL is public and correct")
		}
		if newOnPage == 0 {
			return nil, fmt.Errorf("member page %d repeated existing data; stopping to avoid an endless pagination loop", page)
		}

		hasLast := false
		document.Find("span").EachWithBreak(func(_ int, selection *goquery.Selection) bool {
			if strings.EqualFold(strings.TrimSpace(selection.Text()), "Last") {
				hasLast = true
				return false
			}
			return true
		})
		if !hasLast {
			return usernames, nil
		}
	}
	return nil, fmt.Errorf("the group has more than %d member pages; increase -max-pages", maxPages)
}

func usernameFromPath(raw string) (string, bool) {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.IsAbs() || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", false
	}
	parts := strings.Split(strings.Trim(parsed.EscapedPath(), "/"), "/")
	if len(parts) != 2 || parts[0] != "user" {
		return "", false
	}
	username, err := url.PathUnescape(parts[1])
	if err != nil || strings.TrimSpace(username) == "" || strings.ContainsAny(username, "/\\") {
		return "", false
	}
	return username, true
}

func fetchUser(ctx context.Context, client *http.Client, groupURL *url.URL, username string, pacer *requestPacer) (person, error) {
	profileURL := &url.URL{
		Scheme:   groupURL.Scheme,
		Host:     groupURL.Host,
		Path:     "/user/" + username,
		RawPath:  "/user/" + url.PathEscape(username),
		RawQuery: "format=json",
	}
	body, err := fetchBytes(ctx, client, profileURL.String(), maxJSONBytes, pacer)
	if err != nil {
		return person{}, err
	}
	var response steamGiftsUser
	if err := json.Unmarshal(body, &response); err != nil {
		return person{}, fmt.Errorf("decode profile response: %w", err)
	}
	if !response.Success {
		return person{}, errors.New("SteamGifts returned success=false")
	}
	if !steamIDPattern.MatchString(response.User.SteamID) {
		return person{}, fmt.Errorf("SteamGifts returned invalid Steam ID %q", response.User.SteamID)
	}
	if strings.TrimSpace(response.User.Username) == "" {
		response.User.Username = username
	}
	return person{Username: response.User.Username, SteamID: response.User.SteamID}, nil
}

func fetchBytes(ctx context.Context, client *http.Client, address string, limit int64, pacer *requestPacer) ([]byte, error) {
	var lastErr error
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if err := pacer.wait(ctx); err != nil {
			return nil, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", "steamgifts-group-template/1.0")
		response, err := client.Do(req)
		if err != nil {
			lastErr = err
		} else {
			body, readErr := io.ReadAll(io.LimitReader(response.Body, limit+1))
			closeErr := response.Body.Close()
			if int64(len(body)) > limit {
				return nil, fmt.Errorf("response exceeded %d bytes", limit)
			}
			if readErr != nil {
				lastErr = readErr
			} else if closeErr != nil {
				lastErr = closeErr
			} else if response.StatusCode >= 200 && response.StatusCode < 300 {
				return body, nil
			} else {
				lastErr = fmt.Errorf("HTTP %s", response.Status)
				if !isRetryableStatus(response.StatusCode) {
					return nil, lastErr
				}
			}
		}
		if attempt < maxAttempts {
			delay := time.Duration(attempt) * retryDelayStep
			fmt.Printf("Request failed: %v; retrying in %s (attempt %d/%d)\n", lastErr, delay, attempt+1, maxAttempts)
			timer := time.NewTimer(delay)
			select {
			case <-ctx.Done():
				timer.Stop()
				return nil, ctx.Err()
			case <-timer.C:
			}
		}
	}
	return nil, lastErr
}

func isRetryableStatus(statusCode int) bool {
	return statusCode == http.StatusForbidden || statusCode == http.StatusTooManyRequests || statusCode >= 500
}

func (p *requestPacer) wait(ctx context.Context) error {
	if p.minDelay <= 0 || p.maxDelay < p.minDelay {
		return nil
	}
	if !p.last.IsZero() {
		delay := p.minDelay
		if spread := p.maxDelay - p.minDelay; spread > 0 {
			delay += time.Duration(rand.Int64N(int64(spread) + 1))
		}
		remaining := delay - time.Since(p.last)
		if remaining > 0 {
			timer := time.NewTimer(remaining)
			select {
			case <-ctx.Done():
				timer.Stop()
				return ctx.Err()
			case <-timer.C:
			}
		}
	}
	p.last = time.Now()
	return nil
}

func writeUsersCSV(path string, users []person) error {
	var output bytes.Buffer
	writer := csv.NewWriter(&output)
	if err := writer.Write([]string{"username", "steam_id"}); err != nil {
		return err
	}
	for _, user := range users {
		if err := writer.Write([]string{user.Username, user.SteamID}); err != nil {
			return err
		}
	}
	writer.Flush()
	if err := writer.Error(); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, output.Bytes(), 0o644)
}
