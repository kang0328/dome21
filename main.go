package main

import (
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"

	_ "github.com/mattn/go-sqlite3"
)

type Group struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Emoji     string `json:"emoji"`
	CreatedAt string `json:"created_at"`
}

type Link struct {
	ID          int64  `json:"id"`
	GroupID     int64  `json:"group_id"`
	Name        string `json:"name"`
	URL         string `json:"url"`
	Description string `json:"description"`
	ClickCount  int    `json:"click_count"`
	CreatedAt   string `json:"created_at"`
}

type GroupWithLinks struct {
	Group
	Links []Link `json:"links"`
}

type PopularLink struct {
	Link
	GroupName string `json:"group_name"`
	GroupEmoji string `json:"group_emoji"`
}

var db *sql.DB

func main() {
	var err error
	db, err = sql.Open("sqlite3", "./anydoor.db?_foreign_keys=on&_journal_mode=WAL")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	if err := initDB(); err != nil {
		log.Fatal(err)
	}

	http.HandleFunc("/api/groups", handleGroups)
	http.HandleFunc("/api/groups/", handleGroupByID)
	http.HandleFunc("/api/links", handleLinks)
	http.HandleFunc("/api/links/", handleLinkByID)
	http.HandleFunc("/api/links/popular", handlePopularLinks)

	fs := http.FileServer(http.Dir("./static"))
	http.Handle("/", fs)

	log.Println("Server starting on :8080")
	log.Fatal(http.ListenAndServe(":8080", nil))
}

func initDB() error {
	statements := []string{
		`CREATE TABLE IF NOT EXISTS groups (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			emoji TEXT NOT NULL DEFAULT '📁',
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS links (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			group_id INTEGER NOT NULL,
			name TEXT NOT NULL,
			url TEXT NOT NULL,
			description TEXT DEFAULT '',
			click_count INTEGER DEFAULT 0,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
		)`,
	}
	for _, stmt := range statements {
		if _, err := db.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}

func writeJSON(w http.ResponseWriter, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, msg string, code int) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func handleGroups(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		getGroups(w, r)
	case http.MethodPost:
		createGroup(w, r)
	default:
		writeError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func handleGroupByID(w http.ResponseWriter, r *http.Request) {
	idStr := strings.TrimPrefix(r.URL.Path, "/api/groups/")
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		writeError(w, "invalid group id", http.StatusBadRequest)
		return
	}
	if r.Method != http.MethodDelete {
		writeError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	deleteGroup(w, r, id)
}

func handleLinks(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	createLink(w, r)
}

func handleLinkByID(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/api/links/")
	parts := strings.Split(path, "/")

	if len(parts) == 2 && parts[1] == "click" {
		id, err := strconv.ParseInt(parts[0], 10, 64)
		if err != nil {
			writeError(w, "invalid link id", http.StatusBadRequest)
			return
		}
		if r.Method != http.MethodPost {
			writeError(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		incrementClick(w, r, id)
		return
	}

	id, err := strconv.ParseInt(path, 10, 64)
	if err != nil {
		writeError(w, "invalid link id", http.StatusBadRequest)
		return
	}

	switch r.Method {
	case http.MethodPut:
		updateLink(w, r, id)
	case http.MethodDelete:
		deleteLink(w, r, id)
	default:
		writeError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func getGroups(w http.ResponseWriter, r *http.Request) {
	rows, err := db.Query(`SELECT id, name, emoji, created_at FROM groups ORDER BY created_at ASC`)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var groups []GroupWithLinks
	for rows.Next() {
		var g GroupWithLinks
		if err := rows.Scan(&g.ID, &g.Name, &g.Emoji, &g.CreatedAt); err != nil {
			writeError(w, err.Error(), http.StatusInternalServerError)
			return
		}
		linkRows, err := db.Query(`SELECT id, group_id, name, url, description, click_count, created_at FROM links WHERE group_id = ? ORDER BY created_at ASC`, g.ID)
		if err != nil {
			writeError(w, err.Error(), http.StatusInternalServerError)
			return
		}
		for linkRows.Next() {
			var l Link
			if err := linkRows.Scan(&l.ID, &l.GroupID, &l.Name, &l.URL, &l.Description, &l.ClickCount, &l.CreatedAt); err != nil {
				linkRows.Close()
				writeError(w, err.Error(), http.StatusInternalServerError)
				return
			}
			g.Links = append(g.Links, l)
		}
		linkRows.Close()
		groups = append(groups, g)
	}

	if groups == nil {
		groups = []GroupWithLinks{}
	}
	writeJSON(w, groups)
}

func createGroup(w http.ResponseWriter, r *http.Request) {
	var g Group
	if err := json.NewDecoder(r.Body).Decode(&g); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(g.Name) == "" {
		writeError(w, "group name is required", http.StatusBadRequest)
		return
	}
	if g.Emoji == "" {
		g.Emoji = "📁"
	}

	result, err := db.Exec(`INSERT INTO groups (name, emoji) VALUES (?, ?)`, g.Name, g.Emoji)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}
	id, _ := result.LastInsertId()

	var created Group
	db.QueryRow(`SELECT id, name, emoji, created_at FROM groups WHERE id = ?`, id).Scan(&created.ID, &created.Name, &created.Emoji, &created.CreatedAt)
	writeJSON(w, created)
}

func deleteGroup(w http.ResponseWriter, r *http.Request, id int64) {
	_, err := db.Exec(`DELETE FROM groups WHERE id = ?`, id)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]string{"status": "ok"})
}

func createLink(w http.ResponseWriter, r *http.Request) {
	var l Link
	if err := json.NewDecoder(r.Body).Decode(&l); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if l.GroupID == 0 || strings.TrimSpace(l.Name) == "" || strings.TrimSpace(l.URL) == "" {
		writeError(w, "group_id, name and url are required", http.StatusBadRequest)
		return
	}

	l.URL = normalizeURL(l.URL)

	result, err := db.Exec(`INSERT INTO links (group_id, name, url, description) VALUES (?, ?, ?, ?)`, l.GroupID, l.Name, l.URL, l.Description)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}
	id, _ := result.LastInsertId()

	var created Link
	db.QueryRow(`SELECT id, group_id, name, url, description, click_count, created_at FROM links WHERE id = ?`, id).Scan(&created.ID, &created.GroupID, &created.Name, &created.URL, &created.Description, &created.ClickCount, &created.CreatedAt)
	writeJSON(w, created)
}

func updateLink(w http.ResponseWriter, r *http.Request, id int64) {
	var l Link
	if err := json.NewDecoder(r.Body).Decode(&l); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}

	l.URL = normalizeURL(l.URL)

	_, err := db.Exec(`UPDATE links SET group_id = ?, name = ?, url = ?, description = ? WHERE id = ?`, l.GroupID, l.Name, l.URL, l.Description, id)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}

	var updated Link
	db.QueryRow(`SELECT id, group_id, name, url, description, click_count, created_at FROM links WHERE id = ?`, id).Scan(&updated.ID, &updated.GroupID, &updated.Name, &updated.URL, &updated.Description, &updated.ClickCount, &updated.CreatedAt)
	writeJSON(w, updated)
}

func normalizeURL(url string) string {
	url = strings.TrimSpace(url)
	if url == "" {
		return url
	}
	if !strings.Contains(url, "://") {
		return "https://" + url
	}
	return url
}

func deleteLink(w http.ResponseWriter, r *http.Request, id int64) {
	_, err := db.Exec(`DELETE FROM links WHERE id = ?`, id)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]string{"status": "ok"})
}

func incrementClick(w http.ResponseWriter, r *http.Request, id int64) {
	_, err := db.Exec(`UPDATE links SET click_count = click_count + 1 WHERE id = ?`, id)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}

	var updated Link
	db.QueryRow(`SELECT id, group_id, name, url, description, click_count, created_at FROM links WHERE id = ?`, id).Scan(&updated.ID, &updated.GroupID, &updated.Name, &updated.URL, &updated.Description, &updated.ClickCount, &updated.CreatedAt)
	writeJSON(w, updated)
}

func handlePopularLinks(w http.ResponseWriter, r *http.Request) {
	rows, err := db.Query(`
		SELECT l.id, l.group_id, l.name, l.url, l.description, l.click_count, l.created_at, g.name, g.emoji
		FROM links l
		JOIN groups g ON l.group_id = g.id
		WHERE l.click_count > 0
		ORDER BY l.click_count DESC
		LIMIT 20
	`)
	if err != nil {
		writeError(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var popular []PopularLink
	for rows.Next() {
		var p PopularLink
		if err := rows.Scan(&p.ID, &p.GroupID, &p.Name, &p.URL, &p.Description, &p.ClickCount, &p.CreatedAt, &p.GroupName, &p.GroupEmoji); err != nil {
			writeError(w, err.Error(), http.StatusInternalServerError)
			return
		}
		popular = append(popular, p)
	}
	if popular == nil {
		popular = []PopularLink{}
	}
	writeJSON(w, popular)
}