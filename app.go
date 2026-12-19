package main

import (
	"net/http"
	"strconv"
)

// sendText writes a plain-text response with an explicit Content-Length.
// For HEAD requests net/http sends the headers and discards the body.
func sendText(w http.ResponseWriter, status int, body string) {
	h := w.Header()
	h.Set("Content-Type", "text/plain; charset=utf-8")
	h.Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(status)
	_, _ = w.Write([]byte(body))
}

// newApp returns the application handler: GET or HEAD on exactly "/" answers
// "Hello, World!"; every other path or method answers 404 "Not Found".
//
// It is meant to be used directly as the server's Handler. Routing through
// http.ServeMux would change the contract (405 for other methods, redirects
// for paths such as "//").
func newApp() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		isRead := r.Method == http.MethodGet || r.Method == http.MethodHead

		if isRead && r.URL.Path == "/" {
			sendText(w, http.StatusOK, "Hello, World!")
		} else {
			sendText(w, http.StatusNotFound, "Not Found")
		}
	})
}
