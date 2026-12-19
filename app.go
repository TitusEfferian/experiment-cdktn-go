package main

import (
	"net/http"
	"strconv"
)

func sendText(w http.ResponseWriter, status int, body string) {
	h := w.Header()
	h.Set("Content-Type", "text/plain; charset=utf-8")
	h.Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(status)
	_, _ = w.Write([]byte(body))
}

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
