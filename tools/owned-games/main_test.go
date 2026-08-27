package main

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestAggregateGamesFiltersDeduplicatesAndSorts(t *testing.T) {
	libraries := [][]game{
		{{AppID: 10, Name: "Alpha"}, {AppID: 20, Name: "Beta"}, {AppID: 20, Name: "Beta"}},
		{{AppID: 10, Name: "Alpha"}, {AppID: 30, Name: "Gamma"}},
		{{AppID: 20, Name: "Beta"}, {AppID: 10, Name: "Alpha"}},
	}

	got := aggregateGames(libraries, 2)
	want := []game{{AppID: 10, Name: "Alpha", Count: 3}, {AppID: 20, Name: "Beta", Count: 2}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("aggregateGames() = %#v, want %#v", got, want)
	}
}

func TestReadUsersAcceptsNullSteamID(t *testing.T) {
	path := filepath.Join(t.TempDir(), "users.csv")
	content := []byte("username,steam_id\nAlice,76561198000000001\ntrish005,null\nBob,NULL\n")
	if err := os.WriteFile(path, content, 0o644); err != nil {
		t.Fatal(err)
	}

	got, err := readUsers(path)
	if err != nil {
		t.Fatal(err)
	}
	want := []user{
		{Username: "Alice", SteamID: "76561198000000001"},
		{Username: "trish005", SteamID: "null"},
		{Username: "Bob", SteamID: "null"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("readUsers() = %#v, want %#v", got, want)
	}
}

func TestConfiguredOutputPathRejectsTraversal(t *testing.T) {
	_, err := configuredOutputPath(filepath.Join(t.TempDir(), "site.config.json"), "../outside.json")
	if err == nil {
		t.Fatal("configuredOutputPath() accepted a path outside public/")
	}
}
