package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

const ownedGamesURL = "https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/"

type siteConfig struct {
	Modules struct {
		OwnedGames struct {
			Enabled       bool   `json:"enabled"`
			MinimumOwners int    `json:"minimumOwners"`
			DataFile      string `json:"dataFile"`
		} `json:"ownedGames"`
	} `json:"modules"`
}

type user struct {
	Username string
	SteamID  string
}

type game struct {
	AppID int    `json:"appid"`
	Name  string `json:"name"`
	Count int    `json:"count,omitempty"`
}

type steamResponse struct {
	Response struct {
		Games []game `json:"games"`
	} `json:"response"`
}

type ownedGamesData struct {
	Users       int    `json:"users"`
	Total       int    `json:"total"`
	GeneratedAt string `json:"generatedAt"`
	List        []game `json:"list"`
}

func main() {
	configPath := flag.String("config", "site.config.json", "path to the site configuration")
	usersPath := flag.String("users", "content/users.csv", "path to the group member CSV")
	outputPath := flag.String("out", "", "output path (defaults to public/<configured dataFile>)")
	requestsPerSecond := flag.Float64("requests-per-second", 1, "maximum Steam API request rate")
	flag.Parse()

	if err := run(*configPath, *usersPath, *outputPath, *requestsPerSecond); err != nil {
		fmt.Fprintln(os.Stderr, "owned-games:", err)
		os.Exit(1)
	}
}

func run(configPath, usersPath, outputPath string, requestsPerSecond float64) error {
	if requestsPerSecond <= 0 {
		return errors.New("requests-per-second must be greater than zero")
	}

	config, err := readConfig(configPath)
	if err != nil {
		return err
	}
	module := config.Modules.OwnedGames
	if !module.Enabled {
		fmt.Println("Owned-games module is disabled; nothing to generate.")
		return nil
	}
	if module.MinimumOwners < 1 {
		return errors.New("minimumOwners must be at least 1")
	}

	if outputPath == "" {
		outputPath, err = configuredOutputPath(configPath, module.DataFile)
		if err != nil {
			return err
		}
	}

	users, err := readUsers(usersPath)
	if err != nil {
		return fmt.Errorf("read users: %w", err)
	}
	if len(users) == 0 {
		return fmt.Errorf("%s contains no group members", usersPath)
	}

	apiKey := strings.TrimSpace(os.Getenv("STEAM_API_KEY"))
	if apiKey == "" {
		return errors.New("STEAM_API_KEY is not set")
	}

	client := &http.Client{Timeout: 25 * time.Second}
	interval := time.Duration(float64(time.Second) / requestsPerSecond)
	var libraries [][]game
	sentRequest := false
	for index, member := range users {
		if member.SteamID == "null" {
			fmt.Fprintf(os.Stderr, "[%d/%d] %s: Steam ID unavailable; skipped\n", index+1, len(users), member.Username)
			continue
		}
		if sentRequest {
			time.Sleep(interval)
		}
		sentRequest = true

		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		games, fetchErr := fetchOwnedGames(ctx, client, apiKey, member.SteamID)
		cancel()
		if fetchErr != nil {
			fmt.Fprintf(os.Stderr, "[%d/%d] %s: %v\n", index+1, len(users), member.Username, fetchErr)
			continue
		}

		libraries = append(libraries, games)
		fmt.Printf("[%d/%d] %s: %d games\n", index+1, len(users), member.Username, len(games))
	}

	if len(libraries) == 0 {
		return errors.New("no Steam libraries could be read; the existing data file was not changed")
	}

	output := ownedGamesData{
		Users:       len(libraries),
		Total:       len(users),
		GeneratedAt: time.Now().UTC().Format(time.RFC3339),
		List:        aggregateGames(libraries, module.MinimumOwners),
	}
	if err := writeJSON(outputPath, output); err != nil {
		return err
	}

	fmt.Printf("Wrote %d games to %s\n", len(output.List), outputPath)
	return nil
}

func readConfig(path string) (siteConfig, error) {
	var config siteConfig
	file, err := os.Open(path)
	if err != nil {
		return config, fmt.Errorf("open config: %w", err)
	}
	defer file.Close()

	if err := json.NewDecoder(file).Decode(&config); err != nil {
		return config, fmt.Errorf("decode config: %w", err)
	}
	return config, nil
}

func configuredOutputPath(configPath, dataFile string) (string, error) {
	dataFile = filepath.FromSlash(strings.TrimSpace(dataFile))
	if dataFile == "" || filepath.IsAbs(dataFile) {
		return "", errors.New("configured dataFile must be a relative path")
	}

	cleaned := filepath.Clean(dataFile)
	if cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) {
		return "", errors.New("configured dataFile must stay inside public/")
	}

	configAbsolute, err := filepath.Abs(configPath)
	if err != nil {
		return "", fmt.Errorf("resolve config path: %w", err)
	}
	return filepath.Join(filepath.Dir(configAbsolute), "public", cleaned), nil
}

var steamIDPattern = regexp.MustCompile(`^[0-9]{17}$`)

func readUsers(path string) ([]user, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	reader := csv.NewReader(file)
	reader.TrimLeadingSpace = true
	rows, err := reader.ReadAll()
	if err != nil {
		return nil, err
	}

	start := 0
	if len(rows) > 0 && len(rows[0]) >= 2 && strings.EqualFold(strings.TrimSpace(rows[0][0]), "username") {
		start = 1
	}

	users := make([]user, 0, len(rows)-start)
	seen := make(map[string]bool)
	for rowIndex := start; rowIndex < len(rows); rowIndex++ {
		row := rows[rowIndex]
		if len(row) == 1 && strings.TrimSpace(row[0]) == "" {
			continue
		}
		if len(row) < 2 {
			return nil, fmt.Errorf("row %d must contain username and steam_id", rowIndex+1)
		}
		member := user{Username: strings.TrimSpace(row[0]), SteamID: strings.TrimSpace(row[1])}
		if member.Username == "" {
			return nil, fmt.Errorf("row %d has an empty username", rowIndex+1)
		}
		if strings.EqualFold(member.SteamID, "null") {
			member.SteamID = "null"
			users = append(users, member)
			continue
		}
		if !steamIDPattern.MatchString(member.SteamID) {
			return nil, fmt.Errorf("row %d has an invalid 17-digit SteamID64", rowIndex+1)
		}
		if seen[member.SteamID] {
			return nil, fmt.Errorf("row %d repeats SteamID64 %s", rowIndex+1, member.SteamID)
		}
		seen[member.SteamID] = true
		users = append(users, member)
	}
	return users, nil
}

func fetchOwnedGames(ctx context.Context, client *http.Client, apiKey, steamID string) ([]game, error) {
	query := url.Values{}
	query.Set("key", apiKey)
	query.Set("steamid", steamID)
	query.Set("include_appinfo", "1")
	query.Set("include_played_free_games", "1")
	query.Set("format", "json")

	backoff := 2 * time.Second
	for attempt := 0; attempt < 3; attempt++ {
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, ownedGamesURL+"?"+query.Encode(), nil)
		if err != nil {
			return nil, err
		}
		request.Header.Set("Accept", "application/json")
		request.Header.Set("User-Agent", "SteamGifts group template data generator")

		response, requestErr := client.Do(request)
		if requestErr == nil {
			body, readErr := io.ReadAll(response.Body)
			response.Body.Close()
			if readErr != nil {
				return nil, readErr
			}

			if response.StatusCode == http.StatusOK {
				var result steamResponse
				if err := json.Unmarshal(body, &result); err != nil {
					return nil, fmt.Errorf("decode Steam response: %w", err)
				}
				return result.Response.Games, nil
			}
			if response.StatusCode != http.StatusTooManyRequests && response.StatusCode < 500 {
				return nil, fmt.Errorf("Steam API returned status %d", response.StatusCode)
			}
		}

		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(backoff):
		}
		backoff *= 2
	}
	return nil, errors.New("Steam API request failed after three attempts")
}

func aggregateGames(libraries [][]game, minimumOwners int) []game {
	type aggregate struct {
		name  string
		count int
	}
	counts := make(map[int]*aggregate)
	for _, library := range libraries {
		seen := make(map[int]bool)
		for _, item := range library {
			if item.AppID <= 0 || seen[item.AppID] {
				continue
			}
			seen[item.AppID] = true
			entry := counts[item.AppID]
			if entry == nil {
				entry = &aggregate{name: item.Name}
				counts[item.AppID] = entry
			}
			if entry.name == "" && item.Name != "" {
				entry.name = item.Name
			}
			entry.count++
		}
	}

	result := make([]game, 0, len(counts))
	for appID, entry := range counts {
		if entry.count >= minimumOwners {
			result = append(result, game{AppID: appID, Name: entry.name, Count: entry.count})
		}
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].Count != result[j].Count {
			return result[i].Count > result[j].Count
		}
		if result[i].Name != result[j].Name {
			return strings.ToLower(result[i].Name) < strings.ToLower(result[j].Name)
		}
		return result[i].AppID < result[j].AppID
	})
	return result
}

func writeJSON(path string, value ownedGamesData) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("create output directory: %w", err)
	}
	encoded, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("encode output: %w", err)
	}
	encoded = append(encoded, '\n')
	if err := os.WriteFile(path, encoded, 0o644); err != nil {
		return fmt.Errorf("write output: %w", err)
	}
	return nil
}
